/**
 * Voucher approval workflow (Settings > Accounting > Voucher Approval Workflow).
 *
 * Same settings and approver model as the leave workflow (lib/hr/leave-workflow.ts):
 *   steps[]  ordered levels; approver = LINE_MANAGER (the maker's manager) | EMPLOYEE | USER | ROLE
 *   notifyApplicant (= the maker), notifyApproversOnFinal, notifyEmployeeIds, notifyEmails
 *
 * When enabled, a manual voucher saved as POSTED is kept as DRAFT with approval_status PENDING
 * and only reaches the ledger (status POSTED) after the last level approves. Any level can reject
 * (approval_status REJECTED, entry stays DRAFT so the maker can fix and resubmit).
 * Decisions are audited in voucher_approvals; notifications go to benefit_notifications + email.
 */
import { randomUUID } from 'crypto';
import { rawDb, pgPool } from '@/lib/db';
import { escapeHtml, queueEmail, tx, nowIso } from '@/lib/benefits/loans';
import {
  LeaveWorkflowError, sanitizeSettings, stepRecipients, canAct, empName,
  type LeaveWorkflowSettings, type WorkflowStep, type LeaveActor, type EmpRow, type Recipient,
} from '@/lib/hr/leave-workflow';

export type VoucherWorkflowSettings = LeaveWorkflowSettings;
export { LeaveWorkflowError as VoucherWorkflowError };

const ADMIN_ROLES = new Set(['SUPERADMIN', 'TENANT_ADMIN']);
const db = () => rawDb;

/** Off by default so existing posting keeps working until an admin switches it on. */
export const DEFAULT_VOUCHER_SETTINGS: VoucherWorkflowSettings = {
  enabled: false,
  steps: [
    { label: 'Accounts Manager', approverType: 'LINE_MANAGER' },
    { label: 'Finance Head', approverType: 'ROLE', role: 'TENANT_ADMIN' },
  ],
  notifyApplicant: true,
  notifyApproversOnFinal: true,
  notifyEmployeeIds: [],
  notifyEmails: [],
};

let ready: Promise<void> | null = null;
export function ensureVoucherWorkflowSchema() {
  if (!ready) {
    ready = pgPool.query(`
      CREATE TABLE IF NOT EXISTS voucher_workflow_settings (
        tenant_id TEXT PRIMARY KEY, config TEXT NOT NULL, updated_at TEXT NOT NULL, updated_by TEXT
      );
      CREATE TABLE IF NOT EXISTS voucher_approvals (
        id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, entry_id TEXT NOT NULL,
        step_index INTEGER NOT NULL, step_label TEXT NOT NULL, decision TEXT NOT NULL,
        comment TEXT, decided_by TEXT, decided_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_voucher_approvals ON voucher_approvals (tenant_id, entry_id);
      ALTER TABLE journal_entries ADD COLUMN IF NOT EXISTS created_by TEXT;
      ALTER TABLE journal_entries ADD COLUMN IF NOT EXISTS approval_status TEXT;
    `).then(() => undefined).catch(e => { ready = null; throw e; });
  }
  return ready;
}

export async function getVoucherSettings(tenantId: string): Promise<VoucherWorkflowSettings> {
  await ensureVoucherWorkflowSchema();
  const row = (await db().prepare('SELECT config FROM voucher_workflow_settings WHERE tenant_id = ?').get(tenantId)) as { config: string } | undefined;
  if (!row) return structuredClone(DEFAULT_VOUCHER_SETTINGS);
  try { return { ...structuredClone(DEFAULT_VOUCHER_SETTINGS), ...JSON.parse(row.config) }; } catch { return structuredClone(DEFAULT_VOUCHER_SETTINGS); }
}

export async function saveVoucherSettings(actor: LeaveActor, input: unknown): Promise<VoucherWorkflowSettings> {
  if (!ADMIN_ROLES.has(String(actor.role || ''))) throw new LeaveWorkflowError('Only an administrator can change the voucher workflow.', 403);
  await ensureVoucherWorkflowSchema();
  const s = sanitizeSettings(input);
  if (s.enabled && !s.steps.length) throw new LeaveWorkflowError('Add at least one approval level, or turn the workflow off.');
  await db().prepare(`INSERT INTO voucher_workflow_settings (tenant_id, config, updated_at, updated_by) VALUES (?,?,?,?)
    ON CONFLICT (tenant_id) DO UPDATE SET config = excluded.config, updated_at = excluded.updated_at, updated_by = excluded.updated_by`)
    .run(actor.tenantId, JSON.stringify(s), nowIso(), actor.email ?? actor.userId ?? null);
  return s;
}

/* ----------------------------------------------------------------- helpers */

interface EntryRow {
  id: string; tenant_id: string; entry_number: string; description: string | null; status: string;
  reference_type: string | null; created_by: string | null; approval_status: string | null; entry_date: unknown;
}

async function getEntry(tenantId: string, id: string) {
  const e = (await db().prepare(`SELECT id, tenant_id, entry_number, description, status, reference_type, created_by, approval_status, entry_date
    FROM journal_entries WHERE tenant_id = ? AND id = ?`).get(tenantId, id)) as EntryRow | undefined;
  if (!e) throw new LeaveWorkflowError('Voucher not found.', 404);
  return e;
}

/** The maker as an employee (for LINE_MANAGER levels and notifications). */
async function makerEmp(tenantId: string, userId: string | null): Promise<EmpRow | undefined> {
  if (!userId) return undefined;
  return (await db().prepare('SELECT id, first_name, last_name, email, user_id, manager_id FROM employees WHERE tenant_id = ? AND user_id = ?').get(tenantId, userId)) as EmpRow | undefined;
}

async function makerRecipient(tenantId: string, e: EntryRow): Promise<Recipient[]> {
  const emp = await makerEmp(tenantId, e.created_by);
  if (emp) return [{ employeeId: emp.id, email: emp.email, name: empName(emp) }];
  if (!e.created_by) return [];
  const u = (await db().prepare('SELECT email FROM users WHERE tenant_id = ? AND id = ?').get(tenantId, e.created_by)) as { email: string } | undefined;
  return u ? [{ employeeId: null, email: u.email, name: u.email }] : [];
}

async function amountOf(entryId: string) {
  const r = (await db().prepare('SELECT COALESCE(SUM(debit),0) AS d FROM journal_entry_lines WHERE journal_entry_id = ?').get(entryId)) as { d: number };
  return Number(r?.d) || 0;
}

async function describe(e: EntryRow) {
  const amt = (await amountOf(e.id)).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `Voucher ${e.entry_number} (${amt})${e.description ? `: ${e.description}` : ''}`;
}

async function notify(tenantId: string, e: EntryRow, recipients: Recipient[], type: string, title: string, message: string) {
  const seen = new Set<string>();
  for (const r of recipients) {
    const key = r.employeeId || r.email || '';
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const id = randomUUID();
    await db().prepare(`INSERT INTO benefit_notifications (id, tenant_id, employee_id, loan_id, type, title, message, channel, email_status, is_read, created_at)
      VALUES (?,?,?,?,?,?,?,?,?,0,?)`).run(id, tenantId, r.employeeId, e.id, type, title, message, r.email ? 'EMAIL' : 'IN_APP', r.email ? 'QUEUED' : null, nowIso());
    if (r.email) queueEmail(tenantId, r.email, title, `<p>Dear ${escapeHtml(r.name)},</p><p>${escapeHtml(message)}</p>`, id);
  }
}

async function approvalsFor(tenantId: string, entryId: string) {
  return (await db().prepare('SELECT * FROM voucher_approvals WHERE tenant_id = ? AND entry_id = ? ORDER BY decided_at ASC').all(tenantId, entryId)) as Array<{
    id: string; step_index: number; step_label: string; decision: string; comment: string | null; decided_by: string | null; decided_at: string;
  }>;
}

/** Levels approved in the current round: approvals after the latest SUBMITTED marker (resubmission restarts at level 1). */
async function currentIndex(tenantId: string, e: Pick<EntryRow, 'id'>) {
  const rows = await approvalsFor(tenantId, e.id);
  let last = -1;
  rows.forEach((r, i) => { if (r.decision === 'SUBMITTED') last = i; });
  return rows.slice(last + 1).filter(r => r.decision === 'APPROVED').length;
}

/** Manual vouchers go through the workflow; system postings (invoices, payroll, closing...) do not. */
export const isManualVoucher = (referenceType: string | null | undefined) => !referenceType || ['MANUAL', 'VOUCHER', 'JOURNAL'].includes(String(referenceType).toUpperCase());

/* ---------------------------------------------------------------- workflow */

/** Decide the status a newly created voucher should be stored with. */
export async function intakeStatus(tenantId: string, requested: string | undefined, referenceType: string | null | undefined) {
  const s = await getVoucherSettings(tenantId);
  const wantsPost = ['POSTED', 'APPROVED'].includes(String(requested || '').toUpperCase());
  if (s.enabled && s.steps.length && wantsPost && isManualVoucher(referenceType)) return { status: 'DRAFT', approvalStatus: 'PENDING', routed: true };
  return { status: wantsPost ? 'POSTED' : (requested || 'DRAFT'), approvalStatus: null as string | null, routed: false };
}

/** Called after a voucher is saved: record the maker and, if routed, notify level 1. */
export async function onVoucherCreated(actor: LeaveActor, entryId: string, routed: boolean) {
  await ensureVoucherWorkflowSchema();
  await db().prepare('UPDATE journal_entries SET created_by = COALESCE(created_by, ?) WHERE tenant_id = ? AND id = ?').run(actor.userId ?? null, actor.tenantId, entryId);
  if (routed) await submitForApproval(actor, entryId, true);
}

/** Send a draft (or rejected) voucher into the approval workflow. */
export async function submitForApproval(actor: LeaveActor, entryId: string, fromCreate = false) {
  await ensureVoucherWorkflowSchema();
  const s = await getVoucherSettings(actor.tenantId);
  if (!s.enabled || !s.steps.length) throw new LeaveWorkflowError('The voucher approval workflow is turned off. Post the voucher directly.');
  return tx(async () => {
    const e = await getEntry(actor.tenantId, entryId);
    if (e.status === 'POSTED') throw new LeaveWorkflowError('This voucher is already posted.', 409);
    if (!fromCreate && (e.approval_status === 'PENDING' || e.approval_status === 'IN_PROGRESS')) throw new LeaveWorkflowError('This voucher is already awaiting approval.', 409);
    await db().prepare(`INSERT INTO voucher_approvals (id, tenant_id, entry_id, step_index, step_label, decision, comment, decided_by, decided_at) VALUES (?,?,?,?,?,?,?,?,?)`)
      .run(randomUUID(), actor.tenantId, entryId, -1, 'Submitted', 'SUBMITTED', null, actor.email ?? actor.userId ?? 'system', nowIso());
    await db().prepare(`UPDATE journal_entries SET approval_status = 'PENDING', status = 'DRAFT', updated_at = NOW() WHERE tenant_id = ? AND id = ?`).run(actor.tenantId, entryId);
    const maker = await makerEmp(actor.tenantId, e.created_by ?? actor.userId ?? null);
    const first = s.steps[0];
    const info = await describe(e);
    await notify(actor.tenantId, e, await stepRecipients(actor.tenantId, first, maker), 'VOUCHER_APPROVAL_REQUIRED', 'Voucher approval required', `${info}. Awaiting your approval (${first.label}).`);
    if (s.notifyApplicant) await notify(actor.tenantId, e, await makerRecipient(actor.tenantId, { ...e, created_by: e.created_by ?? actor.userId ?? null }), 'VOUCHER_SUBMITTED', 'Voucher submitted for approval', `${info} was submitted and is awaiting ${first.label} approval.`);
    return { approvalStatus: 'PENDING' };
  });
}

export async function getVoucherWorkflowState(tenantId: string, entryId: string, actor?: LeaveActor) {
  await ensureVoucherWorkflowSchema();
  const s = await getVoucherSettings(tenantId);
  const e = await getEntry(tenantId, entryId);
  const approvals = await approvalsFor(tenantId, entryId);
  const idx = await currentIndex(tenantId, e);
  const pending = e.approval_status === 'PENDING' || e.approval_status === 'IN_PROGRESS';
  const step = pending ? s.steps[idx] : undefined;
  const maker = await makerEmp(tenantId, e.created_by);
  const isAdmin = ADMIN_ROLES.has(String(actor?.role || ''));
  const own = !!actor?.userId && actor.userId === e.created_by;
  const allowed = !!step && !!actor && (await canAct(actor, step, maker));
  return {
    status: e.status,
    approvalStatus: e.approval_status,
    steps: s.steps.map((x, i) => ({ ...x, index: i, state: !pending && e.approval_status === 'APPROVED' ? 'APPROVED' : i < idx ? 'APPROVED' : e.approval_status === 'REJECTED' && i === idx ? 'REJECTED' : pending && i === idx ? 'CURRENT' : 'WAITING' })),
    currentStep: step ? { index: idx, label: step.label } : null,
    approvals,
    canDecide: pending && !own && (allowed || isAdmin),
    isAdminOverride: pending && !own && !allowed && isAdmin,
    isMaker: own,
  };
}

/** Approve or reject the current level. Final approval posts the voucher to the ledger. */
export async function decideVoucher(actor: LeaveActor, entryId: string, action: 'APPROVE' | 'REJECT', comment?: string | null) {
  await ensureVoucherWorkflowSchema();
  const s = await getVoucherSettings(actor.tenantId);
  return tx(async () => {
    const e = await getEntry(actor.tenantId, entryId);
    if (e.status === 'POSTED') throw new LeaveWorkflowError('This voucher is already posted.', 409);
    if (e.approval_status !== 'PENDING' && e.approval_status !== 'IN_PROGRESS') throw new LeaveWorkflowError('This voucher is not awaiting approval. Submit it first.', 409);
    if (action === 'REJECT' && !String(comment || '').trim()) throw new LeaveWorkflowError('Please give a reason for rejecting.');
    if (actor.userId && actor.userId === e.created_by) throw new LeaveWorkflowError('Segregation of duties: you cannot approve or reject a voucher you created.', 403);
    const steps = s.steps.length ? s.steps : [{ label: 'Administrator', approverType: 'ROLE', role: 'TENANT_ADMIN' } as WorkflowStep];
    const idx = await currentIndex(actor.tenantId, e);
    const step = steps[Math.min(idx, steps.length - 1)];
    const maker = await makerEmp(actor.tenantId, e.created_by);
    const isAdmin = ADMIN_ROLES.has(String(actor.role || ''));
    const allowed = await canAct(actor, step, maker);
    if (!allowed && !isAdmin) throw new LeaveWorkflowError(`You are not the approver for "${step.label}".`, 403);

    const decision = action === 'APPROVE' ? 'APPROVED' : 'REJECTED';
    await db().prepare(`INSERT INTO voucher_approvals (id, tenant_id, entry_id, step_index, step_label, decision, comment, decided_by, decided_at) VALUES (?,?,?,?,?,?,?,?,?)`)
      .run(randomUUID(), actor.tenantId, entryId, idx, step.label + (!allowed ? ' (admin override)' : ''), decision, comment ? String(comment).slice(0, 1000) : null, actor.email ?? actor.userId ?? 'system', nowIso());

    const isFinal = action === 'REJECT' || idx + 1 >= steps.length;
    const approvalStatus = action === 'REJECT' ? 'REJECTED' : isFinal ? 'APPROVED' : 'IN_PROGRESS';
    const status = approvalStatus === 'APPROVED' ? 'POSTED' : 'DRAFT';
    await db().prepare('UPDATE journal_entries SET approval_status = ?, status = ?, updated_at = NOW() WHERE tenant_id = ? AND id = ?').run(approvalStatus, status, actor.tenantId, entryId);

    const info = await describe(e);
    const by = actor.email || 'approver';
    const makerR = await makerRecipient(actor.tenantId, e);
    if (!isFinal) {
      const next = steps[idx + 1];
      await notify(actor.tenantId, e, await stepRecipients(actor.tenantId, next, maker), 'VOUCHER_APPROVAL_REQUIRED', 'Voucher approval required',
        `${info}. Approved by ${step.label} (${by}); now awaiting your approval (${next.label}).`);
      if (s.notifyApplicant) await notify(actor.tenantId, e, makerR, 'VOUCHER_STEP_APPROVED', 'Voucher progressing', `${info} was approved by ${step.label} and is awaiting ${next.label} approval.`);
    } else {
      const verb = approvalStatus === 'APPROVED' ? 'approved and posted' : 'rejected';
      const reason = comment ? ` Comment: ${comment}` : '';
      if (s.notifyApplicant) await notify(actor.tenantId, e, makerR, approvalStatus === 'APPROVED' ? 'VOUCHER_APPROVED' : 'VOUCHER_REJECTED', `Voucher ${verb}`, `${info} has been ${verb} by ${by}.${reason}`);
      const others: Recipient[] = [];
      if (s.notifyApproversOnFinal) for (let i = 0; i < idx; i++) others.push(...(await stepRecipients(actor.tenantId, steps[i], maker)));
      for (const id of s.notifyEmployeeIds) {
        const emp = (await db().prepare('SELECT id, first_name, last_name, email, user_id, manager_id FROM employees WHERE tenant_id = ? AND id = ?').get(actor.tenantId, id)) as EmpRow | undefined;
        if (emp) others.push({ employeeId: emp.id, email: emp.email, name: empName(emp) });
      }
      for (const email of s.notifyEmails) others.push({ employeeId: null, email, name: email });
      const makerKeys = new Set(makerR.map(r => r.employeeId || r.email));
      await notify(actor.tenantId, e, others.filter(o => !makerKeys.has(o.employeeId || o.email)), approvalStatus === 'APPROVED' ? 'VOUCHER_APPROVED' : 'VOUCHER_REJECTED',
        `Voucher ${verb}: ${e.entry_number}`, `${info} has been ${verb} by ${by}.${reason}`);
    }
    return { status, approvalStatus };
  });
}

/** Approval info for list screens: entryId -> { approvalStatus, currentStep, createdBy }. */
export async function approvalSummaries(tenantId: string) {
  await ensureVoucherWorkflowSchema();
  const s = await getVoucherSettings(tenantId);
  const rows = (await db().prepare(`SELECT id, created_by, approval_status FROM journal_entries WHERE tenant_id = ? AND approval_status IS NOT NULL`).all(tenantId)) as Array<{ id: string; created_by: string | null; approval_status: string }>;
  const out: Record<string, { approvalStatus: string; currentStep: string | null; createdBy: string | null }> = {};
  for (const r of rows) {
    let label: string | null = null;
    if (r.approval_status === 'PENDING' || r.approval_status === 'IN_PROGRESS') {
      const idx = await currentIndex(tenantId, { id: r.id });
      label = s.steps[idx]?.label ?? null;
    }
    out[r.id] = { approvalStatus: r.approval_status, currentStep: label, createdBy: r.created_by };
  }
  return { enabled: s.enabled && s.steps.length > 0, entries: out };
}
