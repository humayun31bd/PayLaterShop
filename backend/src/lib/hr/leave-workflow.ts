/**
 * Leave approval workflow.
 *
 * Settings (per tenant, Settings > HR > Leave Approval Workflow):
 *   steps[]            ordered approval levels. Each step's approver is one of
 *                        LINE_MANAGER  the applicant's manager (employees.manager_id)
 *                        EMPLOYEE      a specific employee (acts via their linked login)
 *                        USER          a specific login user
 *                        ROLE          any user with that session role
 *   notifyEmployeeIds  extra people told about the final decision (e.g. HR, payroll, team lead)
 *   notifyEmails       extra email addresses told about the final decision
 *   notifyApplicant    applicant is told about each decision
 *   notifyApproversOnFinal  everyone who approved earlier steps is told the final result
 *
 * Status of leave_requests: PENDING (step 1) -> MANAGER_APPROVED (some steps done) -> APPROVED | REJECTED.
 * Every decision is stored in leave_approvals (audit trail). Notifications are written to
 * benefit_notifications (shown in the Notifications page) and emailed via tenant SMTP after commit.
 */
import { randomUUID } from 'crypto';
import { rawDb, pgPool } from '@/lib/db';
import { ensureLeaveWorkflowSchema } from './leave-schema';
import { escapeHtml, queueEmail, tx, nowIso } from '@/lib/benefits/loans';

export type ApproverType = 'LINE_MANAGER' | 'EMPLOYEE' | 'USER' | 'ROLE';

export interface WorkflowStep {
  label: string;
  approverType: ApproverType;
  approverId?: string | null; // employee id or user id
  role?: string | null;
}

export interface LeaveWorkflowSettings {
  enabled: boolean;
  steps: WorkflowStep[];
  notifyApplicant: boolean;
  notifyApproversOnFinal: boolean;
  notifyEmployeeIds: string[];
  notifyEmails: string[];
}

export class LeaveWorkflowError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

export interface LeaveActor {
  tenantId: string;
  userId?: string | null;
  email?: string | null;
  role?: string | null;
}

const ADMIN_ROLES = new Set(['SUPERADMIN', 'TENANT_ADMIN']);
const db = () => rawDb;

export const DEFAULT_SETTINGS: LeaveWorkflowSettings = {
  enabled: true,
  steps: [
    { label: 'Line Manager', approverType: 'LINE_MANAGER' },
    { label: 'HR', approverType: 'ROLE', role: 'TENANT_ADMIN' },
  ],
  notifyApplicant: true,
  notifyApproversOnFinal: true,
  notifyEmployeeIds: [],
  notifyEmails: [],
};

/* ------------------------------------------------------------------ schema */

let schemaReady: Promise<void> | null = null;
export function ensureSchemaOnce() {
  if (!schemaReady) schemaReady = ensureLeaveWorkflowSchema(pgPool).catch(e => { schemaReady = null; throw e; });
  return schemaReady;
}

/* ---------------------------------------------------------------- settings */

const APPROVER_TYPES: ApproverType[] = ['LINE_MANAGER', 'EMPLOYEE', 'USER', 'ROLE'];

export function sanitizeSettings(input: unknown): LeaveWorkflowSettings {
  const b = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const rawSteps = Array.isArray(b.steps) ? b.steps : [];
  const steps: WorkflowStep[] = [];
  rawSteps.forEach((s, i) => {
    const o = (s && typeof s === 'object' ? s : {}) as Record<string, unknown>;
    const type = String(o.approverType || '').toUpperCase() as ApproverType;
    if (!APPROVER_TYPES.includes(type)) throw new LeaveWorkflowError(`Step ${i + 1}: choose who approves.`);
    const step: WorkflowStep = { label: String(o.label || '').trim().slice(0, 60) || `Level ${i + 1}`, approverType: type };
    if (type === 'EMPLOYEE' || type === 'USER') {
      if (!o.approverId) throw new LeaveWorkflowError(`Step ${i + 1}: select the approver.`);
      step.approverId = String(o.approverId);
    }
    if (type === 'ROLE') {
      if (!o.role) throw new LeaveWorkflowError(`Step ${i + 1}: select the role.`);
      step.role = String(o.role).toUpperCase();
    }
    steps.push(step);
  });
  if (steps.length > 6) throw new LeaveWorkflowError('A maximum of 6 approval levels is allowed.');
  const emails = (Array.isArray(b.notifyEmails) ? b.notifyEmails : [])
    .map(e => String(e).trim())
    .filter(Boolean);
  for (const e of emails) if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) throw new LeaveWorkflowError(`Invalid email: ${e}`);
  return {
    enabled: b.enabled !== false,
    steps,
    notifyApplicant: b.notifyApplicant !== false,
    notifyApproversOnFinal: b.notifyApproversOnFinal !== false,
    notifyEmployeeIds: (Array.isArray(b.notifyEmployeeIds) ? b.notifyEmployeeIds : []).map(String).filter(Boolean),
    notifyEmails: emails,
  };
}

export async function getSettings(tenantId: string): Promise<LeaveWorkflowSettings> {
  await ensureSchemaOnce();
  const row = (await db().prepare('SELECT config FROM leave_workflow_settings WHERE tenant_id = ?').get(tenantId)) as { config: string } | undefined;
  if (!row) return structuredClone(DEFAULT_SETTINGS);
  try {
    return { ...structuredClone(DEFAULT_SETTINGS), ...JSON.parse(row.config) };
  } catch {
    return structuredClone(DEFAULT_SETTINGS);
  }
}

export async function saveSettings(actor: LeaveActor, input: unknown): Promise<LeaveWorkflowSettings> {
  if (!ADMIN_ROLES.has(String(actor.role || ''))) throw new LeaveWorkflowError('Only an administrator can change the leave workflow.', 403);
  await ensureSchemaOnce();
  const s = sanitizeSettings(input);
  await db().prepare(`INSERT INTO leave_workflow_settings (tenant_id, config, updated_at, updated_by) VALUES (?,?,?,?)
    ON CONFLICT (tenant_id) DO UPDATE SET config = excluded.config, updated_at = excluded.updated_at, updated_by = excluded.updated_by`)
    .run(actor.tenantId, JSON.stringify(s), nowIso(), actor.email ?? actor.userId ?? null);
  return s;
}

/* --------------------------------------------------------------- helpers */

interface LeaveRow {
  id: string; tenant_id: string; employee_id: string; leave_type: string;
  start_date: unknown; end_date: unknown; duration_days: number; status: string; reason: string | null;
}
export interface EmpRow { id: string; first_name: string; last_name: string; email: string | null; user_id: string | null; manager_id: string | null }
export interface Recipient { employeeId: string | null; email: string | null; name: string }

const fmtDate = (v: unknown) => {
  if (v == null || v === '') return '';
  const n = typeof v === 'number' ? v * 1000 : Date.parse(String(v));
  const d = new Date(n);
  return isNaN(d.getTime()) ? String(v) : d.toISOString().slice(0, 10);
};

async function getLeave(tenantId: string, id: string) {
  const l = (await db().prepare('SELECT * FROM leave_requests WHERE tenant_id = ? AND id = ?').get(tenantId, id)) as LeaveRow | undefined;
  if (!l) throw new LeaveWorkflowError('Leave request not found.', 404);
  return l;
}

export async function getEmp(tenantId: string, id: string | null | undefined) {
  if (!id) return undefined;
  return (await db().prepare('SELECT id, first_name, last_name, email, user_id, manager_id FROM employees WHERE tenant_id = ? AND id = ?').get(tenantId, id)) as EmpRow | undefined;
}

export const empName = (e?: EmpRow) => (e ? `${e.first_name} ${e.last_name}`.trim() : 'Employee');

async function approvalsFor(tenantId: string, leaveId: string) {
  return (await db().prepare('SELECT * FROM leave_approvals WHERE tenant_id = ? AND leave_id = ? ORDER BY decided_at ASC').all(tenantId, leaveId)) as Array<{
    id: string; step_index: number; step_label: string; decision: string; comment: string | null; decided_by: string | null; decided_at: string;
  }>;
}

/** Index of the step currently awaiting a decision (= number of approved steps). */
async function currentStepIndex(tenantId: string, leaveId: string) {
  const rows = await approvalsFor(tenantId, leaveId);
  return rows.filter(r => r.decision === 'APPROVED').length;
}

/** People who can act on a step (used for notifications). */
export async function stepRecipients(tenantId: string, step: WorkflowStep, applicant: EmpRow | undefined): Promise<Recipient[]> {
  if (step.approverType === 'LINE_MANAGER') {
    const m = await getEmp(tenantId, applicant?.manager_id);
    return m ? [{ employeeId: m.id, email: m.email, name: empName(m) }] : [];
  }
  if (step.approverType === 'EMPLOYEE') {
    const e = await getEmp(tenantId, step.approverId);
    return e ? [{ employeeId: e.id, email: e.email, name: empName(e) }] : [];
  }
  if (step.approverType === 'USER') {
    const u = (await db().prepare('SELECT id, email FROM users WHERE id = ? AND tenant_id = ?').get(step.approverId, tenantId)) as { id: string; email: string } | undefined;
    if (!u) return [];
    const e = (await db().prepare('SELECT id FROM employees WHERE tenant_id = ? AND user_id = ?').get(tenantId, u.id)) as { id: string } | undefined;
    return [{ employeeId: e?.id ?? null, email: u.email, name: u.email }];
  }
  const users = (await db().prepare('SELECT id, email FROM users WHERE tenant_id = ? AND role = ?').all(tenantId, step.role)) as Array<{ id: string; email: string }>;
  return users.map(u => ({ employeeId: null, email: u.email, name: u.email }));
}

/** May this session act on the given step? Admins may always act (override). */
export async function canAct(actor: LeaveActor, step: WorkflowStep, applicant: EmpRow | undefined): Promise<boolean> {
  if (step.approverType === 'ROLE') return String(actor.role || '').toUpperCase() === step.role;
  if (step.approverType === 'USER') return !!actor.userId && actor.userId === step.approverId;
  if (!actor.userId) return false;
  const me = (await db().prepare('SELECT id FROM employees WHERE tenant_id = ? AND user_id = ?').get(actor.tenantId, actor.userId)) as { id: string } | undefined;
  if (!me) return false;
  if (step.approverType === 'LINE_MANAGER') return !!applicant?.manager_id && applicant.manager_id === me.id;
  return step.approverId === me.id;
}

async function notify(tenantId: string, leave: LeaveRow, recipients: Recipient[], type: string, title: string, message: string) {
  const seen = new Set<string>();
  for (const r of recipients) {
    const key = r.employeeId || r.email || '';
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const id = randomUUID();
    await db().prepare(`INSERT INTO benefit_notifications (id, tenant_id, employee_id, loan_id, type, title, message, channel, email_status, is_read, created_at)
      VALUES (?,?,?,?,?,?,?,?,?,0,?)`).run(id, tenantId, r.employeeId, leave.id, type, title, message, r.email ? 'EMAIL' : 'IN_APP', r.email ? 'QUEUED' : null, nowIso());
    if (r.email) {
      queueEmail(tenantId, r.email, title, `<p>Dear ${escapeHtml(r.name)},</p><p>${escapeHtml(message)}</p>`, id);
    }
  }
}

function describe(leave: LeaveRow, applicant?: EmpRow) {
  return `${empName(applicant)}: ${leave.leave_type} leave, ${fmtDate(leave.start_date)} to ${fmtDate(leave.end_date)} (${leave.duration_days} day${Number(leave.duration_days) === 1 ? '' : 's'})`;
}

/* ------------------------------------------------------------- workflow */

/** Called after a leave request is created: notify the applicant and the first-level approvers. */
export async function onLeaveSubmitted(tenantId: string, leaveId: string) {
  await ensureSchemaOnce();
  const settings = await getSettings(tenantId);
  await tx(async () => {
    const leave = await getLeave(tenantId, leaveId);
    const applicant = await getEmp(tenantId, leave.employee_id);
    const info = describe(leave, applicant);
    if (!settings.enabled || settings.steps.length === 0) return;
    const first = settings.steps[0];
    await notify(tenantId, leave, await stepRecipients(tenantId, first, applicant), 'LEAVE_APPROVAL_REQUIRED',
      'Leave approval required', `${info}. Awaiting your approval (${first.label}).`);
    if (settings.notifyApplicant && applicant) {
      await notify(tenantId, leave, [{ employeeId: applicant.id, email: applicant.email, name: empName(applicant) }], 'LEAVE_SUBMITTED',
        'Leave request submitted', `Your ${leave.leave_type} leave request (${fmtDate(leave.start_date)} to ${fmtDate(leave.end_date)}) was submitted and is awaiting ${first.label} approval.`);
    }
  });
}

export async function getWorkflowState(tenantId: string, leaveId: string, actor?: LeaveActor) {
  await ensureSchemaOnce();
  const settings = await getSettings(tenantId);
  const leave = await getLeave(tenantId, leaveId);
  const applicant = await getEmp(tenantId, leave.employee_id);
  const approvals = await approvalsFor(tenantId, leaveId);
  const current = approvals.filter(a => a.decision === 'APPROVED').length;
  const finalised = leave.status === 'APPROVED' || leave.status === 'REJECTED';
  const step = !finalised ? settings.steps[current] : undefined;
  const isAdmin = ADMIN_ROLES.has(String(actor?.role || ''));
  const canDecide = !finalised && !!actor && (isAdmin || (!!step && (await canAct(actor, step, applicant))));
  return {
    status: leave.status,
    steps: settings.steps.map((s, i) => ({ ...s, index: i, state: i < current ? 'APPROVED' : finalised && leave.status === 'REJECTED' && i === current ? 'REJECTED' : i === current && !finalised ? 'CURRENT' : 'WAITING' })),
    currentStep: step ? { index: current, label: step.label } : null,
    approvals,
    canDecide,
    isAdminOverride: canDecide && isAdmin && !(step && actor && (await canAct(actor, step, applicant))),
  };
}

/** Approve or reject the current step. Final step approval (or any rejection) completes the request. */
export async function decide(actor: LeaveActor, leaveId: string, action: 'APPROVE' | 'REJECT', comment?: string | null) {
  await ensureSchemaOnce();
  const settings = await getSettings(actor.tenantId);
  return tx(async () => {
    const leave = await getLeave(actor.tenantId, leaveId);
    if (leave.status === 'APPROVED' || leave.status === 'REJECTED') throw new LeaveWorkflowError(`This request is already ${leave.status.toLowerCase()}.`, 409);
    if (action === 'REJECT' && !String(comment || '').trim()) throw new LeaveWorkflowError('Please give a reason for rejecting.');
    const applicant = await getEmp(actor.tenantId, leave.employee_id);
    const steps = settings.enabled ? settings.steps : [];
    const idx = await currentStepIndex(actor.tenantId, leaveId);
    const step: WorkflowStep = steps[idx] ?? { label: 'Administrator', approverType: 'ROLE', role: 'TENANT_ADMIN' };
    const isAdmin = ADMIN_ROLES.has(String(actor.role || ''));
    const allowed = await canAct(actor, step, applicant);
    if (!allowed && !isAdmin) throw new LeaveWorkflowError(`You are not the approver for "${step.label}".`, 403);
    if (!allowed && isAdmin && applicant?.user_id && applicant.user_id === actor.userId) {
      throw new LeaveWorkflowError('You cannot approve your own leave request.', 403);
    }

    const decision = action === 'APPROVE' ? 'APPROVED' : 'REJECTED';
    await db().prepare(`INSERT INTO leave_approvals (id, tenant_id, leave_id, step_index, step_label, decision, comment, decided_by, decided_at)
      VALUES (?,?,?,?,?,?,?,?,?)`).run(randomUUID(), actor.tenantId, leaveId, idx, step.label + (!allowed ? ' (admin override)' : ''), decision,
      comment ? String(comment).slice(0, 1000) : null, actor.email ?? actor.userId ?? 'system', nowIso());

    const isFinal = action === 'REJECT' || idx + 1 >= steps.length;
    const newStatus = action === 'REJECT' ? 'REJECTED' : isFinal ? 'APPROVED' : 'MANAGER_APPROVED';
    await db().prepare('UPDATE leave_requests SET status = ?, updated_at = NOW() WHERE tenant_id = ? AND id = ?').run(newStatus, actor.tenantId, leaveId);
    leave.status = newStatus;

    const info = describe(leave, applicant);
    const by = actor.email || 'approver';
    const applicantR: Recipient[] = applicant ? [{ employeeId: applicant.id, email: applicant.email, name: empName(applicant) }] : [];

    if (!isFinal) {
      const next = steps[idx + 1];
      await notify(actor.tenantId, leave, await stepRecipients(actor.tenantId, next, applicant), 'LEAVE_APPROVAL_REQUIRED',
        'Leave approval required', `${info}. Approved by ${step.label} (${by}); now awaiting your approval (${next.label}).`);
      if (settings.notifyApplicant) {
        await notify(actor.tenantId, leave, applicantR, 'LEAVE_STEP_APPROVED', 'Leave request progressing',
          `Your ${leave.leave_type} leave was approved by ${step.label} and is now awaiting ${next.label} approval.`);
      }
    } else {
      const verb = newStatus === 'APPROVED' ? 'approved' : 'rejected';
      const reason = comment ? ` Comment: ${comment}` : '';
      if (settings.notifyApplicant) {
        await notify(actor.tenantId, leave, applicantR, newStatus === 'APPROVED' ? 'LEAVE_APPROVED' : 'LEAVE_REJECTED',
          `Leave request ${verb}`, `Your ${leave.leave_type} leave (${fmtDate(leave.start_date)} to ${fmtDate(leave.end_date)}) has been ${verb} by ${by}.${reason}`);
      }
      const others: Recipient[] = [];
      if (settings.notifyApproversOnFinal) {
        for (let i = 0; i < idx; i++) others.push(...(await stepRecipients(actor.tenantId, steps[i], applicant)));
        // The line manager should always know when a team member's leave is final.
        if (applicant?.manager_id) {
          const m = await getEmp(actor.tenantId, applicant.manager_id);
          if (m) others.push({ employeeId: m.id, email: m.email, name: empName(m) });
        }
      }
      for (const id of settings.notifyEmployeeIds) {
        const e = await getEmp(actor.tenantId, id);
        if (e) others.push({ employeeId: e.id, email: e.email, name: empName(e) });
      }
      for (const email of settings.notifyEmails) others.push({ employeeId: null, email, name: email });
      const filtered = others.filter(o => !applicant || o.employeeId !== applicant.id);
      await notify(actor.tenantId, leave, filtered, newStatus === 'APPROVED' ? 'LEAVE_APPROVED' : 'LEAVE_REJECTED',
        `Leave ${verb}: ${empName(applicant)}`, `${info} has been ${verb} by ${by}.${reason}`);
    }
    return { status: newStatus };
  });
}
