/**
 * Loan approval workflow (Settings > HR > Loan Approval Workflow).
 *
 * Same model as the leave workflow: ordered levels, each approved by the applicant's
 * line manager, a specific employee, a specific user or any user with a role, plus
 * notification settings. When enabled it replaces the per-loan-type approval_path;
 * when disabled each loan type's own path (LINE_MANAGER/HR/FINANCE...) is used as before.
 *
 * Each level of a loan is a row in benefit_loan_approvals; step_config holds the
 * step definition so later settings changes do not affect loans already in progress.
 */
import { randomUUID } from 'crypto';
import { rawDb } from '@/lib/db';
import { escapeHtml, queueEmail, nowIso, LoanError, type LoanRow } from '@/lib/benefits/loans';
import {
  ensureSchemaOnce, sanitizeSettings, LeaveWorkflowError, canAct, stepRecipients, getEmp, empName,
  type LeaveWorkflowSettings, type WorkflowStep, type LeaveActor, type Recipient,
} from './leave-workflow';

export type LoanWorkflowSettings = LeaveWorkflowSettings;
const ADMIN_ROLES = new Set(['SUPERADMIN', 'TENANT_ADMIN']);
const db = () => rawDb;

export const DEFAULT_LOAN_SETTINGS: LoanWorkflowSettings = {
  enabled: false, // off = each loan type's own approval path (existing behaviour)
  steps: [
    { label: 'Line Manager', approverType: 'LINE_MANAGER' },
    { label: 'HR', approverType: 'ROLE', role: 'TENANT_ADMIN' },
    { label: 'Finance', approverType: 'ROLE', role: 'TENANT_ADMIN' },
  ],
  notifyApplicant: true,
  notifyApproversOnFinal: true,
  notifyEmployeeIds: [],
  notifyEmails: [],
};

export async function getLoanSettings(tenantId: string): Promise<LoanWorkflowSettings> {
  await ensureSchemaOnce();
  const row = (await db().prepare('SELECT config FROM loan_workflow_settings WHERE tenant_id = ?').get(tenantId)) as { config: string } | undefined;
  if (!row) return structuredClone(DEFAULT_LOAN_SETTINGS);
  try {
    return { ...structuredClone(DEFAULT_LOAN_SETTINGS), ...JSON.parse(row.config) };
  } catch {
    return structuredClone(DEFAULT_LOAN_SETTINGS);
  }
}

export async function saveLoanSettings(actor: LeaveActor, input: unknown): Promise<LoanWorkflowSettings> {
  if (!ADMIN_ROLES.has(String(actor.role || ''))) throw new LeaveWorkflowError('Only an administrator can change the loan workflow.', 403);
  await ensureSchemaOnce();
  const s = sanitizeSettings(input);
  if (s.enabled && s.steps.length === 0) throw new LeaveWorkflowError('Add at least one approval level, or turn the workflow off.');
  await db().prepare(`INSERT INTO loan_workflow_settings (tenant_id, config, updated_at, updated_by) VALUES (?,?,?,?)
    ON CONFLICT (tenant_id) DO UPDATE SET config = excluded.config, updated_at = excluded.updated_at, updated_by = excluded.updated_by`)
    .run(actor.tenantId, JSON.stringify(s), nowIso(), actor.email ?? actor.userId ?? null);
  return s;
}

/** Steps to use for a new loan, or null to fall back to the loan type's approval_path. */
export async function workflowStepsForNewLoan(tenantId: string): Promise<WorkflowStep[] | null> {
  const s = await getLoanSettings(tenantId);
  return s.enabled && s.steps.length ? s.steps : null;
}

export function parseStep(stepConfig: string | null | undefined): WorkflowStep | null {
  if (!stepConfig) return null;
  try { return JSON.parse(stepConfig) as WorkflowStep; } catch { return null; }
}

/**
 * Can this actor act on a workflow-defined loan level? Admins may override (audited by caller),
 * but never on their own loan.
 */
export async function checkLoanStepActor(actor: LeaveActor, loan: LoanRow, step: WorkflowStep): Promise<{ allowed: boolean; override: boolean }> {
  const applicant = await getEmp(actor.tenantId, loan.employee_id);
  const own = !!applicant?.user_id && applicant.user_id === actor.userId;
  if (await canAct(actor, step, applicant)) {
    if (own) throw new LoanError('You cannot approve your own loan.', 403, 'FORBIDDEN');
    return { allowed: true, override: false };
  }
  if (ADMIN_ROLES.has(String(actor.role || ''))) {
    if (own) throw new LoanError('You cannot approve your own loan.', 403, 'FORBIDDEN');
    return { allowed: true, override: true };
  }
  return { allowed: false, override: false };
}

async function notifyPeople(tenantId: string, loan: LoanRow, recipients: Recipient[], type: string, title: string, message: string) {
  const seen = new Set<string>();
  for (const r of recipients) {
    const key = r.employeeId || r.email || '';
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const id = randomUUID();
    await db().prepare(`INSERT INTO benefit_notifications (id, tenant_id, employee_id, loan_id, type, title, message, channel, email_status, is_read, created_at)
      VALUES (?,?,?,?,?,?,?,?,?,0,?)`).run(id, tenantId, r.employeeId, loan.id, type, title, message, r.email ? 'EMAIL' : 'IN_APP', r.email ? 'QUEUED' : null, nowIso());
    if (r.email) queueEmail(tenantId, r.email, title, `<p>Dear ${escapeHtml(r.name)},</p><p>${escapeHtml(message)}</p><p>Loan: <b>${escapeHtml(loan.loan_no)}</b></p>`, id);
  }
}

const loanInfo = async (tenantId: string, loan: LoanRow) => {
  const applicant = await getEmp(tenantId, loan.employee_id);
  return { applicant, info: `${empName(applicant)}: loan ${loan.loan_no} for ${loan.principal} (${loan.installments} installments of ${loan.emi})` };
};

/** Tell the approvers of a level that a loan is waiting for them. */
export async function notifyLevelApprovers(tenantId: string, loan: LoanRow, step: WorkflowStep, note = '') {
  const { applicant, info } = await loanInfo(tenantId, loan);
  const people = (await stepRecipients(tenantId, step, applicant)).filter(r => !applicant || r.employeeId !== applicant.id);
  await notifyPeople(tenantId, loan, people, 'LOAN_APPROVAL_REQUIRED', `Loan approval required: ${loan.loan_no}`,
    `${info}.${note ? ' ' + note : ''} Awaiting your approval (${step.label}).`);
}

/** Final decision: tell earlier approvers, line manager and configured extra people / emails. */
export async function notifyLoanFinal(tenantId: string, loan: LoanRow, decision: 'APPROVED' | 'REJECTED', by: string, priorSteps: WorkflowStep[], reason?: string | null) {
  const s = await getLoanSettings(tenantId);
  const { applicant, info } = await loanInfo(tenantId, loan);
  const others: Recipient[] = [];
  if (s.notifyApproversOnFinal) {
    for (const st of priorSteps) others.push(...(await stepRecipients(tenantId, st, applicant)));
    if (applicant?.manager_id) {
      const m = await getEmp(tenantId, applicant.manager_id);
      if (m) others.push({ employeeId: m.id, email: m.email, name: empName(m) });
    }
  }
  for (const id of s.notifyEmployeeIds) {
    const e = await getEmp(tenantId, id);
    if (e) others.push({ employeeId: e.id, email: e.email, name: empName(e) });
  }
  for (const email of s.notifyEmails) others.push({ employeeId: null, email, name: email });
  const verb = decision === 'APPROVED' ? 'approved' : 'rejected';
  await notifyPeople(tenantId, loan, others.filter(o => !applicant || o.employeeId !== applicant.id),
    decision === 'APPROVED' ? 'LOAN_APPROVED' : 'LOAN_REJECTED', `Loan ${verb}: ${empName(applicant)} (${loan.loan_no})`,
    `${info} has been ${verb} by ${by}.${reason ? ' Reason: ' + reason : ''}`);
}

/** Whether the applicant should get per-step progress notifications. */
export async function notifyApplicantEnabled(tenantId: string) {
  return (await getLoanSettings(tenantId)).notifyApplicant;
}
