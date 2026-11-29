import { forEachSeq, reduceSeq } from '@/lib/db/async-array';
/**
 * Staff Benefit Management: Employee Loan service.
 * All mutating operations run inside a single SQLite transaction (better-sqlite3 is synchronous),
 * so a loan, its schedule, payments, PF entries, events and notifications always stay consistent.
 *
 * Requirement map (see docs/staff-benefits-loans.md):
 *  1 apply()                 policy-checked online application
 *  2 approval path           buildApprovalPath()/approve()/reject()
 *  3 calculateLoan()         calc.ts, persisted schedule
 *  4 applyPayment()          auto-settles when outstanding reaches zero
 *  5 reschedule()/repay()    restructure remaining balance; manual/early repayment
 *  6 upload()                CSV/JSON bulk upload categorised by loan type (dry-run + commit)
 *  7 modifySchedule()        skip / change individual installments
 *  8 notify()                in-app + email (tenant SMTP) on approve/calculate/cancel and more
 *  9 cancel()                cancellation with reason, reverses PF loan withdrawal if needed
 * 10 bulkApprove()           approve many loans at their current level in one call
 * 11 assertNoOpenLoanOfType  blocks a new loan of a type while one of that type is open
 */
import { randomUUID } from 'crypto';
import { rawDb } from '@/lib/db';
import { calculateLoan, defaultFirstDueDate, round2, addMonths, type InterestMethod } from './calc';

export class LoanError extends Error {
  constructor(message: string, public status = 400, public code = 'LOAN_ERROR') {
    super(message);
  }
}

export interface Actor {
  tenantId: string;
  userId?: string | null;
  email?: string | null;
  role?: string | null;
}

/** Statuses that count as an "existing loan" for rule 11. */
export const OPEN_STATUSES = ['PENDING', 'APPROVED', 'DISBURSED'] as const;
const ADMIN_ROLES = new Set(['SUPERADMIN', 'TENANT_ADMIN']);

/** Approval levels and which session roles may act on them. Tenant admins may act on any level. */
export const APPROVAL_ROLES: Record<string, string[]> = {
  LINE_MANAGER: ['MANAGER', 'LINE_MANAGER', 'HR_MANAGER'],
  HR: ['HR', 'HR_MANAGER', 'HR_ADMIN'],
  FINANCE: ['FINANCE', 'ACCOUNTANT', 'CFO', 'APPROVER'],
  MANAGEMENT: ['CEO', 'DIRECTOR', 'MANAGEMENT', 'APPROVER'],
  PF_TRUSTEE: ['PF_TRUSTEE', 'TRUSTEE'],
};

export const nowIso = () => new Date().toISOString();
const pendingEmails: Array<{ tenantId: string; to: string; subject: string; html: string; notificationId: string }> = [];
export const today = () => new Date().toISOString().slice(0, 10);
const db = () => rawDb;
/** Run in a DB transaction; emails queued inside it are discarded if it rolls back. */
export const tx = async <T>(fn: () => T): Promise<T> => {
  const mark = pendingEmails.length;
  try {
    return (await db().transaction(fn)());
  } catch (e) {
    pendingEmails.length = Math.min(pendingEmails.length, mark);
    throw e;
  }
};

/* ------------------------------------------------------------------ types */

export interface LoanType {
  id: string; tenant_id: string; code: string; name: string; description: string | null;
  interest_method: InterestMethod; interest_rate: number; min_amount: number; max_amount: number;
  max_salary_multiple: number; max_installments: number; min_service_months: number;
  max_emi_percent_of_basic: number; approval_path: string; auto_approve_below: number;
  is_pf_loan: number; pf_max_percent: number; is_active: number; created_at: string; updated_at: string;
}

export interface LoanRow {
  id: string; tenant_id: string; loan_no: string; employee_id: string; loan_type_id: string;
  principal: number; interest_method: InterestMethod; interest_rate: number; installments: number;
  emi: number; total_interest: number; total_payable: number; paid_amount: number; outstanding: number;
  first_due_date: string; purpose: string | null; status: string; current_level: number; source: string;
  applied_by: string | null; applied_at: string; approved_at: string | null; disbursed_at: string | null;
  disbursement_mode: string | null; disbursement_ref: string | null; settled_at: string | null;
  cancelled_at: string | null; cancel_reason: string | null; reject_reason: string | null;
  reschedule_count: number; created_at: string; updated_at: string;
}

export interface EmployeeRow {
  id: string; first_name: string; last_name: string; email: string | null; basic_salary: number | null;
  joining_date: number | null; status: string; department_name: string | null; designation_name: string | null;
}

/* ------------------------------------------------------------ loan types */

const DEFAULT_TYPES: Array<Partial<LoanType> & { code: string; name: string }> = [
  { code: 'SAL_ADV', name: 'Salary Advance', description: 'Short-term advance against salary, interest free.', interest_method: 'NONE', interest_rate: 0, min_amount: 1000, max_salary_multiple: 1, max_installments: 3, min_service_months: 3, max_emi_percent_of_basic: 50, approval_path: '["LINE_MANAGER","HR"]' },
  { code: 'PERSONAL', name: 'Personal Loan', description: 'General purpose staff loan.', interest_method: 'FLAT', interest_rate: 5, min_amount: 5000, max_salary_multiple: 6, max_installments: 24, min_service_months: 12, max_emi_percent_of_basic: 40, approval_path: '["LINE_MANAGER","HR","FINANCE"]' },
  { code: 'HOUSE', name: 'House Building Loan', description: 'Long-term housing loan, reducing balance.', interest_method: 'REDUCING', interest_rate: 6, min_amount: 50000, max_salary_multiple: 36, max_installments: 120, min_service_months: 36, max_emi_percent_of_basic: 50, approval_path: '["LINE_MANAGER","HR","FINANCE","MANAGEMENT"]' },
  { code: 'VEHICLE', name: 'Vehicle Loan', description: 'Car / motorcycle purchase loan.', interest_method: 'REDUCING', interest_rate: 7, min_amount: 20000, max_salary_multiple: 18, max_installments: 60, min_service_months: 24, max_emi_percent_of_basic: 40, approval_path: '["LINE_MANAGER","HR","FINANCE"]' },
  { code: 'PF_LOAN', name: 'Provident Fund Loan', description: 'Loan against own PF balance.', interest_method: 'FLAT', interest_rate: 3, min_amount: 1000, max_installments: 36, min_service_months: 24, approval_path: '["HR","PF_TRUSTEE"]', is_pf_loan: 1, pf_max_percent: 80 },
];

export async function ensureDefaultLoanTypes(tenantId: string) {
  const count = ((await db().prepare('SELECT COUNT(*) c FROM benefit_loan_types WHERE tenant_id = ?').get(tenantId)) as { c: number }).c;
  if (count > 0) return;
  const ins = db().prepare(`INSERT INTO benefit_loan_types
    (id, tenant_id, code, name, description, interest_method, interest_rate, min_amount, max_amount, max_salary_multiple,
     max_installments, min_service_months, max_emi_percent_of_basic, approval_path, auto_approve_below, is_pf_loan, pf_max_percent, is_active, created_at, updated_at)
    VALUES (@id,@tenant_id,@code,@name,@description,@interest_method,@interest_rate,@min_amount,@max_amount,@max_salary_multiple,
     @max_installments,@min_service_months,@max_emi_percent_of_basic,@approval_path,@auto_approve_below,@is_pf_loan,@pf_max_percent,1,@now,@now)`);
  (await tx(async () => {
    for (const t of DEFAULT_TYPES) {
      (await ins.run({
        id: randomUUID(), tenant_id: tenantId, code: t.code, name: t.name, description: t.description ?? null,
        interest_method: t.interest_method ?? 'NONE', interest_rate: t.interest_rate ?? 0, min_amount: t.min_amount ?? 0,
        max_amount: t.max_amount ?? 0, max_salary_multiple: t.max_salary_multiple ?? 0, max_installments: t.max_installments ?? 12,
        min_service_months: t.min_service_months ?? 0, max_emi_percent_of_basic: t.max_emi_percent_of_basic ?? 0,
        approval_path: t.approval_path ?? '["HR"]', auto_approve_below: t.auto_approve_below ?? 0,
        is_pf_loan: t.is_pf_loan ?? 0, pf_max_percent: t.pf_max_percent ?? 80, now: nowIso(),
      }));
    }
  }));
}

export async function listLoanTypes(tenantId: string, includeInactive = true): Promise<LoanType[]> {
  (await ensureDefaultLoanTypes(tenantId));
  return (await db().prepare(`SELECT * FROM benefit_loan_types WHERE tenant_id = ? ${includeInactive ? '' : 'AND is_active = 1'} ORDER BY name`).all(tenantId)) as LoanType[];
}

export async function getLoanType(tenantId: string, idOrCode: string): Promise<LoanType> {
  (await ensureDefaultLoanTypes(tenantId));
  const t = (await db().prepare('SELECT * FROM benefit_loan_types WHERE tenant_id = ? AND (id = ? OR upper(code) = upper(?))').get(tenantId, idOrCode, idOrCode)) as LoanType | undefined;
  if (!t) throw new LoanError(`Loan type '${idOrCode}' not found.`, 404, 'LOAN_TYPE_NOT_FOUND');
  return t;
}

const VALID_LEVELS = Object.keys(APPROVAL_ROLES);

export async function saveLoanType(actor: Actor, input: Record<string, unknown>, id?: string): Promise<LoanType> {
  requireAdmin(actor);
  const num = (k: string, d = 0) => {
    const v = input[k];
    if (v === undefined || v === null || v === '') return d;
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0) throw new LoanError(`'${k}' must be a non-negative number.`);
    return n;
  };
  const code = String(input.code ?? '').trim().toUpperCase();
  const name = String(input.name ?? '').trim();
  if (!/^[A-Z0-9_]{2,20}$/.test(code)) throw new LoanError('Code must be 2-20 letters, digits or underscore.');
  if (!name) throw new LoanError('Name is required.');
  const method = String(input.interest_method ?? 'NONE').toUpperCase();
  if (!['NONE', 'FLAT', 'REDUCING'].includes(method)) throw new LoanError('interest_method must be NONE, FLAT or REDUCING.');
  let path: string[];
  try {
    path = Array.isArray(input.approval_path) ? (input.approval_path as string[]) : JSON.parse(String(input.approval_path ?? '["HR"]'));
  } catch { throw new LoanError('approval_path must be a JSON array of levels.'); }
  path = path.map(p => String(p).toUpperCase());
  if (!path.length || path.some(p => !VALID_LEVELS.includes(p))) throw new LoanError(`approval_path levels must be from: ${VALID_LEVELS.join(', ')}.`);
  const maxInst = Math.floor(num('max_installments', 12));
  if (maxInst < 1) throw new LoanError('max_installments must be at least 1.');
  const minAmount = num('min_amount');
  const maxAmount = num('max_amount');
  if (maxAmount && maxAmount < minAmount) throw new LoanError('max_amount must be greater than min_amount.');

  const row = {
    tenant_id: actor.tenantId, code, name, description: input.description ? String(input.description) : null,
    interest_method: method, interest_rate: num('interest_rate'), min_amount: minAmount, max_amount: maxAmount,
    max_salary_multiple: num('max_salary_multiple'), max_installments: maxInst, min_service_months: Math.floor(num('min_service_months')),
    max_emi_percent_of_basic: num('max_emi_percent_of_basic'), approval_path: JSON.stringify(path),
    auto_approve_below: num('auto_approve_below'), is_pf_loan: input.is_pf_loan ? 1 : 0,
    pf_max_percent: Math.min(100, num('pf_max_percent', 80)), is_active: input.is_active === false || input.is_active === 0 ? 0 : 1,
    now: nowIso(),
  };
  const dup = (await db().prepare('SELECT id FROM benefit_loan_types WHERE tenant_id = ? AND code = ? AND id <> ?').get(actor.tenantId, code, id ?? '')) as { id: string } | undefined;
  if (dup) throw new LoanError(`Loan type code '${code}' already exists.`, 409);

  if (id) {
    const res = (await db().prepare(`UPDATE benefit_loan_types SET code=@code, name=@name, description=@description, interest_method=@interest_method,
      interest_rate=@interest_rate, min_amount=@min_amount, max_amount=@max_amount, max_salary_multiple=@max_salary_multiple,
      max_installments=@max_installments, min_service_months=@min_service_months, max_emi_percent_of_basic=@max_emi_percent_of_basic,
      approval_path=@approval_path, auto_approve_below=@auto_approve_below, is_pf_loan=@is_pf_loan, pf_max_percent=@pf_max_percent,
      is_active=@is_active, updated_at=@now WHERE id=@id AND tenant_id=@tenant_id`).run({ ...row, id }));
    if (!res.changes) throw new LoanError('Loan type not found.', 404);
    return (await getLoanType(actor.tenantId, id));
  }
  const newId = randomUUID();
  (await db().prepare(`INSERT INTO benefit_loan_types (id, tenant_id, code, name, description, interest_method, interest_rate, min_amount, max_amount,
    max_salary_multiple, max_installments, min_service_months, max_emi_percent_of_basic, approval_path, auto_approve_below, is_pf_loan,
    pf_max_percent, is_active, created_at, updated_at) VALUES (@id,@tenant_id,@code,@name,@description,@interest_method,@interest_rate,
    @min_amount,@max_amount,@max_salary_multiple,@max_installments,@min_service_months,@max_emi_percent_of_basic,@approval_path,
    @auto_approve_below,@is_pf_loan,@pf_max_percent,@is_active,@now,@now)`).run({ ...row, id: newId }));
  return (await getLoanType(actor.tenantId, newId));
}

/* -------------------------------------------------------------- helpers */

export function requireAdmin(actor: Actor) {
  if (!ADMIN_ROLES.has(String(actor.role))) throw new LoanError('Only a tenant administrator can do this.', 403, 'FORBIDDEN');
}

export async function getEmployee(tenantId: string, employeeId: string): Promise<EmployeeRow> {
  const e = (await db().prepare(`SELECT id, first_name, last_name, email, basic_salary, joining_date, status, department_name, designation_name
    FROM employees WHERE tenant_id = ? AND id = ?`).get(tenantId, employeeId)) as EmployeeRow | undefined;
  if (!e) throw new LoanError('Employee not found.', 404, 'EMPLOYEE_NOT_FOUND');
  return e;
}

/** Employee joining_date is stored as unix seconds (drizzle timestamp mode). */
export function serviceMonths(e: EmployeeRow, asOf = new Date()): number {
  if (!e.joining_date) return 0;
  const ms = e.joining_date > 1e12 ? e.joining_date : e.joining_date * 1000;
  const j = new Date(ms);
  return (asOf.getUTCFullYear() - j.getUTCFullYear()) * 12 + (asOf.getUTCMonth() - j.getUTCMonth()) - (asOf.getUTCDate() < j.getUTCDate() ? 1 : 0);
}

export async function getLoan(tenantId: string, loanId: string): Promise<LoanRow> {
  const l = (await db().prepare('SELECT * FROM benefit_loans WHERE tenant_id = ? AND (id = ? OR loan_no = ?)').get(tenantId, loanId, loanId)) as LoanRow | undefined;
  if (!l) throw new LoanError('Loan not found.', 404, 'LOAN_NOT_FOUND');
  return l;
}

async function nextLoanNo(tenantId: string): Promise<string> {
  const year = new Date().getUTCFullYear();
  const prefix = `LN-${year}-`;
  const row = (await db().prepare(`SELECT loan_no FROM benefit_loans WHERE tenant_id = ? AND loan_no LIKE ? ORDER BY loan_no DESC LIMIT 1`).get(tenantId, `${prefix}%`)) as { loan_no: string } | undefined;
  const seq = row ? parseInt(row.loan_no.slice(prefix.length), 10) + 1 : 1;
  return `${prefix}${String(seq).padStart(5, '0')}`;
}

async function logEvent(tenantId: string, loanId: string, event: string, actor: Actor | null, details?: unknown) {
  (await db().prepare('INSERT INTO benefit_loan_events (id, tenant_id, loan_id, event, actor, details, created_at) VALUES (?,?,?,?,?,?,?)')
    .run(randomUUID(), tenantId, loanId, event, actor?.email ?? actor?.userId ?? 'system', details === undefined ? null : JSON.stringify(details), nowIso()));
}

/* ------------------------------------------------- notifications (req 8) */

async function notify(tenantId: string, loan: LoanRow, type: string, title: string, message: string) {
  const emp = (await db().prepare('SELECT email FROM employees WHERE tenant_id = ? AND id = ?').get(tenantId, loan.employee_id)) as { email: string | null } | undefined;
  const id = randomUUID();
  (await db().prepare(`INSERT INTO benefit_notifications (id, tenant_id, employee_id, loan_id, type, title, message, channel, email_status, is_read, created_at)
    VALUES (?,?,?,?,?,?,?,?,?,0,?)`).run(id, tenantId, loan.employee_id, loan.id, type, title, message, emp?.email ? 'EMAIL' : 'IN_APP', emp?.email ? 'QUEUED' : null, nowIso()));
  if (emp?.email) {
    pendingEmails.push({ tenantId, to: emp.email, subject: title, notificationId: id, html: `<p>${escapeHtml(message)}</p><p>Loan: <b>${escapeHtml(loan.loan_no)}</b></p>` });
  }
}

export function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}

/** Queue an email to be sent after the current transaction commits (discarded on rollback). */
export function queueEmail(tenantId: string, to: string, subject: string, html: string, notificationId: string) {
  pendingEmails.push({ tenantId, to, subject, html, notificationId });
}

/** Send queued emails after the DB transaction commits (never inside it). Uses tenant SMTP if enabled. */
export async function flushNotificationEmails() {
  const batch = pendingEmails.splice(0, pendingEmails.length);
  if (!batch.length) return;
  const { sendTenantEmail } = await import('@/lib/email/smtp-service');
  for (const m of batch) {
    let status = 'SKIPPED';
    try {
      const res = await sendTenantEmail(m.tenantId, { to: m.to, subject: m.subject, html: m.html });
      status = res ? 'SENT' : 'SKIPPED';
    } catch (e) {
      console.warn('[benefits] email failed', (e as Error).message);
      status = 'FAILED';
    }
    (await db().prepare('UPDATE benefit_notifications SET email_status = ? WHERE id = ?').run(status, m.notificationId));
  }
}

/* ----------------------------------------------------- PF balance helpers */

const PF_CREDIT = ['OPENING', 'EMPLOYEE_CONTRIBUTION', 'EMPLOYER_CONTRIBUTION', 'INTEREST', 'LOAN_REPAID', 'PROFIT', 'ADJUSTMENT_CREDIT'];
const PF_DEBIT = ['WITHDRAWAL', 'LOAN_DISBURSED', 'ADJUSTMENT_DEBIT', 'FORFEITURE'];

export async function pfBalance(tenantId: string, employeeId: string): Promise<number> {
  const rows = (await db().prepare('SELECT type, SUM(amount) s FROM benefit_pf_transactions WHERE tenant_id = ? AND employee_id = ? GROUP BY type').all(tenantId, employeeId)) as { type: string; s: number }[];
  let bal = 0;
  for (const r of rows) {
    if (PF_CREDIT.includes(r.type)) bal += r.s;
    else if (PF_DEBIT.includes(r.type)) bal -= r.s;
  }
  return round2(bal);
}

async function pfTxn(tenantId: string, employeeId: string, type: string, amount: number, loanId: string | null, reference: string | null, period: string | null = null) {
  (await db().prepare(`INSERT INTO benefit_pf_transactions (id, tenant_id, employee_id, txn_date, period, type, amount, loan_id, reference, created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?)`).run(randomUUID(), tenantId, employeeId, today(), period, type, round2(amount), loanId, reference, nowIso()));
}

/* --------------------------------------------------------- policy (req 1, 11) */

export interface ApplyInput {
  employeeId: string;
  loanType: string;
  amount: number;
  installments: number;
  firstDueDate?: string;
  purpose?: string;
}

/** Rule 11: no new loan of the same type while one of that type is still open (pending, approved or disbursed). */
export async function assertNoOpenLoanOfType(tenantId: string, employeeId: string, loanTypeId: string, excludeLoanId?: string) {
  const open = (await db().prepare(`SELECT loan_no, status, outstanding FROM benefit_loans WHERE tenant_id = ? AND employee_id = ? AND loan_type_id = ?
    AND status IN ('PENDING','APPROVED','DISBURSED') AND id <> ? LIMIT 1`).get(tenantId, employeeId, loanTypeId, excludeLoanId ?? '')) as { loan_no: string; status: string; outstanding: number } | undefined;
  if (open) {
    throw new LoanError(
      `This employee already has an open loan of this type (${open.loan_no}, ${open.status}${open.status === 'DISBURSED' ? `, outstanding ${open.outstanding}` : ''}). It must be settled before applying for a new one of the same type.`,
      409, 'EXISTING_LOAN_NOT_SETTLED'
    );
  }
}

/** Validates an application against the loan-type policy and returns the calculation. Used by preview and apply. */
export async function evaluateApplication(tenantId: string, input: ApplyInput) {
  const type = (await getLoanType(tenantId, input.loanType));
  if (!type.is_active) throw new LoanError(`Loan type '${type.name}' is not currently offered.`);
  const emp = (await getEmployee(tenantId, input.employeeId));
  if (emp.status !== 'ACTIVE') throw new LoanError('Only active employees can apply for a loan.');

  const amount = round2(Number(input.amount));
  const installments = Number(input.installments);
  if (!(amount > 0)) throw new LoanError('Loan amount must be greater than zero.');
  if (!Number.isInteger(installments) || installments < 1) throw new LoanError('Number of installments must be a whole number of at least 1.');

  const violations: string[] = [];
  const basic = Number(emp.basic_salary) || 0;
  const svc = serviceMonths(emp);
  if (type.min_service_months && svc < type.min_service_months) violations.push(`Requires at least ${type.min_service_months} months of service (employee has ${svc}).`);
  if (type.min_amount && amount < type.min_amount) violations.push(`Minimum amount for ${type.name} is ${type.min_amount}.`);
  if (type.max_amount && amount > type.max_amount) violations.push(`Maximum amount for ${type.name} is ${type.max_amount}.`);
  if (type.max_salary_multiple) {
    const cap = round2(basic * type.max_salary_multiple);
    if (amount > cap) violations.push(`Amount cannot exceed ${type.max_salary_multiple} x basic salary (${cap}).`);
  }
  if (installments > type.max_installments) violations.push(`Maximum ${type.max_installments} installments for ${type.name}.`);
  let pfAvailable: number | null = null;
  if (type.is_pf_loan) {
    const bal = (await pfBalance(tenantId, emp.id));
    // The CPF rule's fund-wide PF loan limit (if a rule exists) caps the loan type's own percentage.
    const rule = (await db().prepare(`SELECT loan_max_percent FROM benefit_pf_rules WHERE tenant_id = ? AND effective_from <= ? ORDER BY effective_from DESC, created_at DESC LIMIT 1`)
      .get(tenantId, today())) as { loan_max_percent: number } | undefined;
    const pct = rule && rule.loan_max_percent > 0 ? Math.min(type.pf_max_percent, rule.loan_max_percent) : type.pf_max_percent;
    pfAvailable = round2(bal * (pct / 100));
    if (amount > pfAvailable) violations.push(`PF loan cannot exceed ${pct}% of PF balance (${pfAvailable} available of ${bal}).`);
  }

  const firstDue = input.firstDueDate && /^\d{4}-\d{2}-\d{2}$/.test(input.firstDueDate) ? input.firstDueDate : defaultFirstDueDate();
  const calc = calculateLoan(amount, type.interest_method, type.interest_rate, installments, firstDue);
  if (type.max_emi_percent_of_basic && basic > 0) {
    const capEmi = round2(basic * type.max_emi_percent_of_basic / 100);
    if (calc.emi > capEmi) violations.push(`Monthly installment ${calc.emi} exceeds ${type.max_emi_percent_of_basic}% of basic salary (${capEmi}). Choose more installments or a lower amount.`);
  }

  let openLoan: string | null = null;
  try { (await assertNoOpenLoanOfType(tenantId, emp.id, type.id)); } catch (e) { openLoan = (e as Error).message; }
  if (openLoan) violations.push(openLoan);

  return { type, employee: emp, calc, violations, serviceMonths: svc, basicSalary: basic, pfAvailable, eligible: violations.length === 0, openLoanBlocked: !!openLoan };
}

/* ------------------------------------------------------ approval (req 2) */

async function buildApprovalPath(tenantId: string, loan: LoanRow, type: LoanType) {
  const wf = await import('@/lib/hr/loan-workflow');
  const wfSteps = await wf.workflowStepsForNewLoan(tenantId);
  let path: string[] = [];
  if (!wfSteps) { try { path = JSON.parse(type.approval_path); } catch { path = ['HR']; } }
  const auto = type.auto_approve_below > 0 && loan.principal < type.auto_approve_below;
  const ins = db().prepare('INSERT INTO benefit_loan_approvals (id, tenant_id, loan_id, level, role, status, acted_by, acted_at, comment, step_config) VALUES (?,?,?,?,?,?,?,?,?,?)');
  const levels: Array<{ role: string; config: string | null }> = wfSteps
    ? wfSteps.map(s => ({ role: s.label, config: JSON.stringify(s) }))
    : path.map(role => ({ role, config: null }));
  (await forEachSeq(levels, async (lv, i) => {
    const level = i + 1;
    const status = auto ? 'SKIPPED' : level === 1 ? 'PENDING' : 'WAITING';
    (await ins.run(randomUUID(), tenantId, loan.id, level, lv.role, status, auto ? 'system' : null, auto ? nowIso() : null, auto ? `Auto-approved: amount below ${type.auto_approve_below}` : null, lv.config));
  }));
  if (!auto && wfSteps) await wf.notifyLevelApprovers(tenantId, loan, wfSteps[0]);
  return { auto, levels: levels.length };
}

type ApprovalStepRow = { id: string; level: number; role: string; step_config: string | null };

/** Checks the actor may act on a level. Workflow levels use the configured approver; legacy levels use role groups. */
async function assertCanAct(actor: Actor, loan: LoanRow, step: ApprovalStepRow): Promise<{ override: boolean }> {
  const wf = await import('@/lib/hr/loan-workflow');
  const cfg = wf.parseStep(step.step_config);
  if (cfg) {
    const r = await wf.checkLoanStepActor(actor, loan, cfg);
    if (!r.allowed) throw new LoanError(`You are not the approver for "${cfg.label}".`, 403, 'FORBIDDEN');
    return { override: r.override };
  }
  if (!canActOnLevel(actor, step.role)) throw new LoanError(`Your role cannot act on the ${step.role} level.`, 403, 'FORBIDDEN');
  return { override: false };
}

async function workflowStepsUpTo(tenantId: string, loanId: string, level: number) {
  const wf = await import('@/lib/hr/loan-workflow');
  const rows = (await db().prepare(`SELECT step_config FROM benefit_loan_approvals WHERE tenant_id = ? AND loan_id = ? AND level < ? ORDER BY level`).all(tenantId, loanId, level)) as Array<{ step_config: string | null }>;
  return rows.map(r => wf.parseStep(r.step_config)).filter((s): s is NonNullable<typeof s> => !!s);
}

function canActOnLevel(actor: Actor, role: string) {
  if (ADMIN_ROLES.has(String(actor.role))) return true;
  return (APPROVAL_ROLES[role] ?? []).includes(String(actor.role).toUpperCase());
}

async function markApproved(tenantId: string, loan: LoanRow, actor: Actor | null, note: string) {
  (await db().prepare(`UPDATE benefit_loans SET status='APPROVED', approved_at=?, current_level=0, updated_at=? WHERE id=?`).run(nowIso(), nowIso(), loan.id));
  (await logEvent(tenantId, loan.id, 'APPROVED', actor, { note }));
  const fresh = (await getLoan(tenantId, loan.id));
  (await notify(tenantId, fresh, 'LOAN_APPROVED', `Loan ${fresh.loan_no} approved`,
    `Your ${(await loanTypeName(tenantId, fresh.loan_type_id))} of ${fresh.principal} has been approved. Monthly installment ${fresh.emi} x ${fresh.installments}, first due ${fresh.first_due_date}. Total payable ${fresh.total_payable}.`));
}

async function loanTypeName(tenantId: string, typeId: string) {
  return ((await db().prepare('SELECT name FROM benefit_loan_types WHERE tenant_id = ? AND id = ?').get(tenantId, typeId)) as { name: string } | undefined)?.name ?? 'loan';
}

/* ----------------------------------------------------- schedule persistence */

async function writeSchedule(tenantId: string, loanId: string, lines: ReturnType<typeof calculateLoan>['schedule'], version: number, startNo = 1) {
  const ins = db().prepare(`INSERT INTO benefit_loan_schedule (id, tenant_id, loan_id, installment_no, due_date, opening_balance, principal, interest, amount, paid_amount, status, version)
    VALUES (?,?,?,?,?,?,?,?,?,0,'DUE',?)`);
  (await forEachSeq(lines, async (l, i) => (await ins.run(randomUUID(), tenantId, loanId, startNo + i, l.dueDate, l.openingBalance, l.principal, l.interest, l.amount, version))));
}

export async function getSchedule(tenantId: string, loanId: string) {
  return (await db().prepare(`SELECT * FROM benefit_loan_schedule WHERE tenant_id = ? AND loan_id = ? AND status <> 'CANCELLED' ORDER BY installment_no`).all(tenantId, loanId)) as Array<{
    id: string; installment_no: number; due_date: string; opening_balance: number; principal: number; interest: number; amount: number;
    paid_amount: number; status: string; paid_at: string | null; payroll_id: string | null; version: number; note: string | null;
  }>;
}

/* ------------------------------------------------------------- apply (req 1) */

export async function apply(actor: Actor, input: ApplyInput, source: 'ONLINE' | 'UPLOAD' = 'ONLINE') {
  const result = (await tx(async () => {
    const ev = (await evaluateApplication(actor.tenantId, input));
    if (!ev.eligible) {
      throw new LoanError(ev.violations.join(' '), ev.openLoanBlocked ? 409 : 422, ev.openLoanBlocked ? 'EXISTING_LOAN_NOT_SETTLED' : 'POLICY_VIOLATION');
    }
    const id = randomUUID();
    const now = nowIso();
    const c = ev.calc;
    (await db().prepare(`INSERT INTO benefit_loans (id, tenant_id, loan_no, employee_id, loan_type_id, principal, interest_method, interest_rate, installments,
      emi, total_interest, total_payable, paid_amount, outstanding, first_due_date, purpose, status, current_level, source, applied_by, applied_at,
      reschedule_count, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,0,?,?,?,'PENDING',1,?,?,?,0,?,?)`).run(
      id, actor.tenantId, (await nextLoanNo(actor.tenantId)), ev.employee.id, ev.type.id, c.principal, c.method, c.annualRate, c.installments,
      c.emi, c.totalInterest, c.totalPayable, c.totalPayable, c.schedule[0].dueDate, input.purpose ?? null, source,
      actor.email ?? actor.userId ?? null, now, now, now
    ));
    (await writeSchedule(actor.tenantId, id, c.schedule, 1));
    const loan = (await getLoan(actor.tenantId, id));
    (await logEvent(actor.tenantId, id, 'APPLIED', actor, { amount: c.principal, installments: c.installments, emi: c.emi, source }));
    (await notify(actor.tenantId, loan, 'LOAN_SUBMITTED', `Loan application ${loan.loan_no} submitted`,
      `Your ${ev.type.name} application for ${c.principal} has been received.`));
    (await notify(actor.tenantId, loan, 'LOAN_CALCULATED', `Loan ${loan.loan_no} calculation`,
      `${ev.type.name}: ${c.principal} at ${c.annualRate}% (${c.method}) over ${c.installments} months. Installment ${c.emi}, total interest ${c.totalInterest}, total payable ${c.totalPayable}.`));

    const { auto } = (await buildApprovalPath(actor.tenantId, loan, ev.type));
    if (auto) (await markApproved(actor.tenantId, loan, null, 'Auto-approved by policy'));
    else (await logEvent(actor.tenantId, id, 'AWAITING_APPROVAL', null, { level: 1 }));
    return (await getLoan(actor.tenantId, id));
  }));
  return result;
}

/* ---------------------------------------------------- approve/reject (req 2, 10) */

export async function approve(actor: Actor, loanId: string, comment?: string) {
  return (await tx(async () => (await approveInner(actor, loanId, comment))));
}

async function approveInner(actor: Actor, loanId: string, comment?: string) {
  const loan = (await getLoan(actor.tenantId, loanId));
  if (loan.status !== 'PENDING') throw new LoanError(`Loan ${loan.loan_no} is ${loan.status}, not awaiting approval.`, 409, 'INVALID_STATE');
  const step = (await db().prepare(`SELECT * FROM benefit_loan_approvals WHERE tenant_id = ? AND loan_id = ? AND status = 'PENDING' ORDER BY level LIMIT 1`).get(actor.tenantId, loan.id)) as ApprovalStepRow | undefined;
  if (!step) throw new LoanError('No pending approval step for this loan.', 409, 'INVALID_STATE');
  const { override } = await assertCanAct(actor, loan, step);
  const note = override ? `[admin override] ${comment ?? ''}`.trim() : comment ?? null;
  (await db().prepare(`UPDATE benefit_loan_approvals SET status='APPROVED', acted_by=?, acted_at=?, comment=? WHERE id=?`).run(actor.email ?? actor.userId ?? 'user', nowIso(), note, step.id));
  (await logEvent(actor.tenantId, loan.id, 'LEVEL_APPROVED', actor, { level: step.level, role: step.role, comment, override }));
  const next = (await db().prepare(`SELECT * FROM benefit_loan_approvals WHERE tenant_id = ? AND loan_id = ? AND status = 'WAITING' ORDER BY level LIMIT 1`).get(actor.tenantId, loan.id)) as ApprovalStepRow | undefined;
  const wf = await import('@/lib/hr/loan-workflow');
  if (next) {
    (await db().prepare(`UPDATE benefit_loan_approvals SET status='PENDING' WHERE id=?`).run(next.id));
    (await db().prepare(`UPDATE benefit_loans SET current_level=?, updated_at=? WHERE id=?`).run(next.level, nowIso(), loan.id));
    (await logEvent(actor.tenantId, loan.id, 'AWAITING_APPROVAL', null, { level: next.level, role: next.role }));
    const nextCfg = wf.parseStep(next.step_config);
    if (nextCfg) {
      await wf.notifyLevelApprovers(actor.tenantId, loan, nextCfg, `Approved by ${step.role} (${actor.email ?? 'approver'}).`);
      if (await wf.notifyApplicantEnabled(actor.tenantId)) {
        (await notify(actor.tenantId, loan, 'LOAN_STEP_APPROVED', `Loan ${loan.loan_no} progressing`,
          `Your loan was approved by ${step.role} and is now awaiting ${nextCfg.label} approval.`));
      }
    }
  } else {
    (await markApproved(actor.tenantId, loan, actor, comment ?? 'Final approval'));
    if (step.step_config) {
      const prior = await workflowStepsUpTo(actor.tenantId, loan.id, step.level);
      await wf.notifyLoanFinal(actor.tenantId, loan, 'APPROVED', actor.email ?? 'approver', prior, comment);
    }
  }
  return (await getLoan(actor.tenantId, loan.id));
}

export async function reject(actor: Actor, loanId: string, reason: string) {
  if (!reason?.trim()) throw new LoanError('A rejection reason is required.');
  return (await tx(async () => {
    const loan = (await getLoan(actor.tenantId, loanId));
    if (loan.status !== 'PENDING') throw new LoanError(`Loan ${loan.loan_no} is ${loan.status}, not awaiting approval.`, 409, 'INVALID_STATE');
    const step = (await db().prepare(`SELECT * FROM benefit_loan_approvals WHERE tenant_id = ? AND loan_id = ? AND status = 'PENDING' ORDER BY level LIMIT 1`).get(actor.tenantId, loan.id)) as ApprovalStepRow | undefined;
    const override = step ? (await assertCanAct(actor, loan, step)).override : false;
    if (step) (await db().prepare(`UPDATE benefit_loan_approvals SET status='REJECTED', acted_by=?, acted_at=?, comment=? WHERE id=?`).run(actor.email ?? 'user', nowIso(), override ? `[admin override] ${reason}` : reason, step.id));
    (await db().prepare(`UPDATE benefit_loans SET status='REJECTED', reject_reason=?, current_level=0, updated_at=? WHERE id=?`).run(reason, nowIso(), loan.id));
    (await db().prepare(`UPDATE benefit_loan_schedule SET status='CANCELLED' WHERE tenant_id=? AND loan_id=?`).run(actor.tenantId, loan.id));
    (await logEvent(actor.tenantId, loan.id, 'REJECTED', actor, { reason, override }));
    (await notify(actor.tenantId, loan, 'LOAN_REJECTED', `Loan ${loan.loan_no} rejected`, `Your loan application was rejected. Reason: ${reason}`));
    if (step?.step_config) {
      const wf = await import('@/lib/hr/loan-workflow');
      await wf.notifyLoanFinal(actor.tenantId, loan, 'REJECTED', actor.email ?? 'approver', await workflowStepsUpTo(actor.tenantId, loan.id, step.level), reason);
    }
    return (await getLoan(actor.tenantId, loan.id));
  }));
}

/** Req 10: approve many loans at once. Each is processed independently; failures are reported per loan. */
export async function bulkApprove(actor: Actor, loanIds: string[], comment?: string) {
  if (!Array.isArray(loanIds) || !loanIds.length) throw new LoanError('Select at least one loan.');
  if (loanIds.length > 500) throw new LoanError('At most 500 loans per bulk approval.');
  const results: Array<{ loanId: string; loanNo?: string; ok: boolean; status?: string; error?: string }> = [];
  for (const id of loanIds) {
    try {
      const l = (await tx(async () => (await approveInner(actor, id, comment ?? 'Bulk approval'))));
      results.push({ loanId: id, loanNo: l.loan_no, ok: true, status: l.status });
    } catch (e) {
      results.push({ loanId: id, ok: false, error: (e as Error).message });
    }
  }
  return { approved: results.filter(r => r.ok).length, failed: results.filter(r => !r.ok).length, results };
}

/* ----------------------------------------------------------- disbursement */

export async function disburse(actor: Actor, loanId: string, mode: string, reference?: string, disbursedOn?: string) {
  const m = String(mode || 'BANK').toUpperCase();
  if (!['BANK', 'CASH', 'CHEQUE', 'PAYROLL'].includes(m)) throw new LoanError('Disbursement mode must be BANK, CASH, CHEQUE or PAYROLL.');
  return (await tx(async () => {
    const loan = (await getLoan(actor.tenantId, loanId));
    if (loan.status !== 'APPROVED') throw new LoanError(`Loan ${loan.loan_no} must be APPROVED before disbursement (currently ${loan.status}).`, 409, 'INVALID_STATE');
    const type = (await getLoanType(actor.tenantId, loan.loan_type_id));
    if (type.is_pf_loan) {
      const bal = (await pfBalance(actor.tenantId, loan.employee_id));
      if (loan.principal > bal) throw new LoanError(`PF balance (${bal}) is lower than the loan amount.`, 409, 'PF_INSUFFICIENT');
      (await pfTxn(actor.tenantId, loan.employee_id, 'LOAN_DISBURSED', loan.principal, loan.id, loan.loan_no));
    }
    const when = disbursedOn && /^\d{4}-\d{2}-\d{2}$/.test(disbursedOn) ? disbursedOn : today();
    (await db().prepare(`UPDATE benefit_loans SET status='DISBURSED', disbursed_at=?, disbursement_mode=?, disbursement_ref=?, updated_at=? WHERE id=?`)
      .run(when, m, reference ?? null, nowIso(), loan.id));
    (await logEvent(actor.tenantId, loan.id, 'DISBURSED', actor, { mode: m, reference, date: when }));
    const fresh = (await getLoan(actor.tenantId, loan.id));
    (await notify(actor.tenantId, fresh, 'LOAN_DISBURSED', `Loan ${fresh.loan_no} disbursed`, `${fresh.principal} has been disbursed by ${m}${reference ? ` (ref ${reference})` : ''}. Repayment starts ${fresh.first_due_date}.`));
    return fresh;
  }));
}

/* ------------------------------------------- repayment + auto settlement (req 4, 5) */

/**
 * Applies a payment to the oldest open installments first. When the outstanding balance reaches
 * zero the loan is settled automatically (req 4). Returns the amount actually applied.
 */
async function applyPayment(actor: Actor | null, loan: LoanRow, amount: number, method: string, reference: string | null, payrollId: string | null): Promise<number> {
  let remaining = round2(Math.min(amount, loan.outstanding));
  if (!(remaining > 0)) return 0;
  const applied = remaining;
  const open = (await db().prepare(`SELECT * FROM benefit_loan_schedule WHERE tenant_id = ? AND loan_id = ? AND status IN ('DUE','PARTIAL') ORDER BY installment_no`).all(loan.tenant_id, loan.id)) as Array<{ id: string; amount: number; paid_amount: number }>;
  const upd = db().prepare(`UPDATE benefit_loan_schedule SET paid_amount=?, status=?, paid_at=?, payroll_id=COALESCE(?, payroll_id) WHERE id=?`);
  for (const inst of open) {
    if (remaining <= 0) break;
    const due = round2(inst.amount - inst.paid_amount);
    const pay = round2(Math.min(due, remaining));
    const paid = round2(inst.paid_amount + pay);
    (await upd.run(paid, paid >= inst.amount - 0.005 ? 'PAID' : 'PARTIAL', nowIso(), payrollId, inst.id));
    remaining = round2(remaining - pay);
  }
  (await db().prepare(`INSERT INTO benefit_loan_payments (id, tenant_id, loan_id, amount, method, reference, payroll_id, paid_on, created_by, created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?)`).run(randomUUID(), loan.tenant_id, loan.id, applied, method, reference, payrollId, today(), actor?.email ?? 'system', nowIso()));
  const newPaid = round2(loan.paid_amount + applied);
  const newOutstanding = round2(Math.max(0, loan.outstanding - applied));
  (await db().prepare(`UPDATE benefit_loans SET paid_amount=?, outstanding=?, updated_at=? WHERE id=?`).run(newPaid, newOutstanding, nowIso(), loan.id));
  (await logEvent(loan.tenant_id, loan.id, 'REPAYMENT', actor, { amount: applied, method, reference, payrollId, outstanding: newOutstanding }));

  const type = (await getLoanType(loan.tenant_id, loan.loan_type_id));
  if (type.is_pf_loan) (await pfTxn(loan.tenant_id, loan.employee_id, 'LOAN_REPAID', applied, loan.id, reference ?? loan.loan_no));

  if (newOutstanding <= 0.004) {
    (await db().prepare(`UPDATE benefit_loans SET status='SETTLED', outstanding=0, settled_at=?, updated_at=? WHERE id=?`).run(today(), nowIso(), loan.id));
    (await db().prepare(`UPDATE benefit_loan_schedule SET status='CANCELLED', note='Not required: loan settled' WHERE tenant_id=? AND loan_id=? AND status='DUE'`).run(loan.tenant_id, loan.id));
    (await logEvent(loan.tenant_id, loan.id, 'SETTLED', actor, { automatic: true }));
    const fresh = (await getLoan(loan.tenant_id, loan.id));
    (await notify(loan.tenant_id, fresh, 'LOAN_SETTLED', `Loan ${fresh.loan_no} fully settled`, `Your loan is fully repaid (total paid ${fresh.paid_amount}). You may now apply for a new loan of this type.`));
  }
  return applied;
}

/** Req 5: manual / early repayment (cash, bank). Overpayment is capped at the outstanding balance. */
export async function repay(actor: Actor, loanId: string, amount: number, method = 'CASH', reference?: string) {
  const amt = round2(Number(amount));
  if (!(amt > 0)) throw new LoanError('Repayment amount must be greater than zero.');
  const m = String(method).toUpperCase();
  if (!['CASH', 'BANK', 'PF_ADJUST', 'PAYROLL'].includes(m)) throw new LoanError('Method must be CASH, BANK, PF_ADJUST or PAYROLL.');
  return (await tx(async () => {
    const loan = (await getLoan(actor.tenantId, loanId));
    if (loan.status !== 'DISBURSED') throw new LoanError(`Only disbursed loans can be repaid (loan is ${loan.status}).`, 409, 'INVALID_STATE');
    const applied = (await applyPayment(actor, loan, amt, m, reference ?? null, null));
    return { loan: (await getLoan(actor.tenantId, loan.id)), applied, refundDue: round2(amt - applied) };
  }));
}

/** Full early settlement: pays the entire outstanding balance in one go. */
export async function settle(actor: Actor, loanId: string, method = 'CASH', reference?: string) {
  return (await tx(async () => {
    const loan = (await getLoan(actor.tenantId, loanId));
    if (loan.status !== 'DISBURSED') throw new LoanError(`Only disbursed loans can be settled (loan is ${loan.status}).`, 409, 'INVALID_STATE');
    (await applyPayment(actor, loan, loan.outstanding, String(method).toUpperCase() === 'BANK' ? 'BANK' : 'SETTLEMENT', reference ?? null, null));
    return (await getLoan(actor.tenantId, loan.id));
  }));
}

/* ---------------------------------------------------------- reschedule (req 5) */

/**
 * Re-spreads the remaining PRINCIPAL over a new number of installments from a new start date.
 * Paid installments are kept; unpaid ones are cancelled and replaced (schedule version + 1).
 */
export async function reschedule(actor: Actor, loanId: string, newInstallments: number, newFirstDueDate?: string, reason?: string) {
  const n = Number(newInstallments);
  if (!Number.isInteger(n) || n < 1) throw new LoanError('New number of installments must be a whole number of at least 1.');
  return (await tx(async () => {
    const loan = (await getLoan(actor.tenantId, loanId));
    if (!['APPROVED', 'DISBURSED'].includes(loan.status)) throw new LoanError(`Only approved or disbursed loans can be rescheduled (loan is ${loan.status}).`, 409, 'INVALID_STATE');
    const type = (await getLoanType(actor.tenantId, loan.loan_type_id));
    const sched = (await getSchedule(actor.tenantId, loan.id));
    const paidCount = sched.filter(s => s.status === 'PAID').length;
    if (paidCount + n > type.max_installments * 2) throw new LoanError(`Rescheduling to ${n} more installments exceeds the policy limit.`);

    // principal still owed = principal - principal already covered by payments (interest paid first within each paid line)
    const partialLines = sched.filter(s => s.status === 'PARTIAL');
    const principalPaid = round2(sched.filter(s => s.status === 'PAID').reduce((a, s) => a + s.principal, 0)
      + partialLines.reduce((a, s) => a + Math.max(0, s.paid_amount - s.interest), 0));
    const remainingPrincipal = round2(Math.max(0, loan.principal - principalPaid));
    if (remainingPrincipal <= 0) throw new LoanError('Nothing left to reschedule.', 409);

    const version = Math.max(1, ...sched.map(s => s.version)) + 1;
    const lastPaid = sched.filter(s => s.status === 'PAID').pop();
    const start = newFirstDueDate && /^\d{4}-\d{2}-\d{2}$/.test(newFirstDueDate) ? newFirstDueDate : (lastPaid ? addMonths(lastPaid.due_date, 1) : loan.first_due_date);
    const calc = calculateLoan(remainingPrincipal, loan.interest_method, loan.interest_rate, n, start);

    // Partial lines: keep what was paid, close them as PAID with their paid amount (the remainder is in the new schedule).
    (await db().prepare(`UPDATE benefit_loan_schedule SET status='PAID', amount=paid_amount, note='Closed by reschedule' WHERE tenant_id=? AND loan_id=? AND status='PARTIAL'`).run(actor.tenantId, loan.id));
    (await db().prepare(`UPDATE benefit_loan_schedule SET status='CANCELLED', note='Replaced by reschedule v${version}' WHERE tenant_id=? AND loan_id=? AND status IN ('DUE','SKIPPED')`).run(actor.tenantId, loan.id));
    const nextNo = ((await db().prepare(`SELECT COALESCE(MAX(installment_no),0) m FROM benefit_loan_schedule WHERE tenant_id=? AND loan_id=?`).get(actor.tenantId, loan.id)) as { m: number }).m + 1;
    (await writeSchedule(actor.tenantId, loan.id, calc.schedule, version, nextNo));

    const totalPayable = round2(loan.paid_amount + calc.totalPayable);
    (await db().prepare(`UPDATE benefit_loans SET installments=?, emi=?, total_interest=?, total_payable=?, outstanding=?, reschedule_count=reschedule_count+1, updated_at=? WHERE id=?`)
      .run(paidCount + n, calc.emi, round2(totalPayable - loan.principal), totalPayable, calc.totalPayable, nowIso(), loan.id));
    (await logEvent(actor.tenantId, loan.id, 'RESCHEDULED', actor, { remainingPrincipal, installments: n, start, emi: calc.emi, reason, version }));
    const fresh = (await getLoan(actor.tenantId, loan.id));
    (await notify(actor.tenantId, fresh, 'LOAN_RESCHEDULED', `Loan ${fresh.loan_no} rescheduled`,
      `Remaining principal ${remainingPrincipal} is now repaid in ${n} installments of ${calc.emi} starting ${start}.${reason ? ` Reason: ${reason}` : ''}`));
    return fresh;
  }));
}

/* -------------------------------------------------------- schedule modify (req 7) */

export interface ScheduleChange {
  installmentNo: number;
  action: 'SKIP' | 'CHANGE_DATE' | 'CHANGE_AMOUNT';
  dueDate?: string;
  amount?: number;
}

/**
 * Modify individual installments:
 *  - SKIP: the installment is skipped (payroll holiday); its amount is moved to a new installment at the end.
 *  - CHANGE_DATE: move a due date.
 *  - CHANGE_AMOUNT: change an installment amount; the difference is balanced into the LAST unpaid installment
 *    so the total payable never changes.
 */
export async function modifySchedule(actor: Actor, loanId: string, changes: ScheduleChange[], reason?: string) {
  if (!Array.isArray(changes) || !changes.length) throw new LoanError('No schedule changes supplied.');
  return (await tx(async () => {
    const loan = (await getLoan(actor.tenantId, loanId));
    if (!['APPROVED', 'DISBURSED'].includes(loan.status)) throw new LoanError(`Schedule can only be modified for approved or disbursed loans (loan is ${loan.status}).`, 409, 'INVALID_STATE');
    for (const ch of changes) {
      const sched = (await getSchedule(actor.tenantId, loan.id));
      const line = sched.find(s => s.installment_no === Number(ch.installmentNo));
      if (!line) throw new LoanError(`Installment #${ch.installmentNo} not found.`, 404);
      if (line.status !== 'DUE') throw new LoanError(`Installment #${ch.installmentNo} is ${line.status} and cannot be modified.`, 409);
      if (ch.action === 'SKIP') {
        const last = sched[sched.length - 1];
        (await db().prepare(`UPDATE benefit_loan_schedule SET status='SKIPPED', note=? WHERE id=?`).run(reason ?? 'Skipped', line.id));
        (await writeSchedule(actor.tenantId, loan.id, [{ installmentNo: 0, dueDate: addMonths(last.due_date, 1), openingBalance: 0, principal: line.principal, interest: line.interest, amount: line.amount }], line.version, last.installment_no + 1));
      } else if (ch.action === 'CHANGE_DATE') {
        if (!ch.dueDate || !/^\d{4}-\d{2}-\d{2}$/.test(ch.dueDate)) throw new LoanError('dueDate must be YYYY-MM-DD.');
        (await db().prepare(`UPDATE benefit_loan_schedule SET due_date=?, note=? WHERE id=?`).run(ch.dueDate, reason ?? 'Date changed', line.id));
      } else if (ch.action === 'CHANGE_AMOUNT') {
        const amt = round2(Number(ch.amount));
        if (!(amt > 0)) throw new LoanError('New installment amount must be greater than zero.');
        const unpaid = sched.filter(s => s.status === 'DUE' && s.id !== line.id);
        const balancer = unpaid[unpaid.length - 1];
        if (!balancer) throw new LoanError('Cannot change the amount of the last remaining installment; use reschedule instead.', 409);
        const diff = round2(line.amount - amt);
        const newBal = round2(balancer.amount + diff);
        if (newBal <= 0) throw new LoanError('New amount is larger than the remaining balance allows.', 409);
        (await db().prepare(`UPDATE benefit_loan_schedule SET amount=?, principal=ROUND(principal + ?, 2), note=? WHERE id=?`).run(amt, -diff, reason ?? 'Amount changed', line.id));
        (await db().prepare(`UPDATE benefit_loan_schedule SET amount=?, principal=ROUND(principal + ?, 2), note=? WHERE id=?`).run(newBal, diff, 'Balancing installment', balancer.id));
      } else {
        throw new LoanError(`Unknown schedule action '${(ch as ScheduleChange).action}'.`);
      }
    }
    (await logEvent(actor.tenantId, loan.id, 'SCHEDULE_MODIFIED', actor, { changes, reason }));
    (await notify(actor.tenantId, loan, 'SCHEDULE_MODIFIED', `Loan ${loan.loan_no} schedule updated`, `Your repayment schedule was modified.${reason ? ` Reason: ${reason}` : ''}`));
    return { loan: (await getLoan(actor.tenantId, loan.id)), schedule: (await getSchedule(actor.tenantId, loan.id)) };
  }));
}

/* ------------------------------------------------------------- cancel (req 9) */

/**
 * Cancellation process:
 *  - PENDING / APPROVED: cancel freely (applicant withdraws or admin cancels). Schedule cancelled.
 *  - DISBURSED with no repayments: admin can cancel if funds are returned; PF loans credit the PF back.
 *  - DISBURSED with repayments, SETTLED, REJECTED, CANCELLED: cannot cancel (use settle instead).
 */
export async function cancel(actor: Actor, loanId: string, reason: string) {
  if (!reason?.trim()) throw new LoanError('A cancellation reason is required.');
  return (await tx(async () => {
    const loan = (await getLoan(actor.tenantId, loanId));
    if (['SETTLED', 'REJECTED', 'CANCELLED'].includes(loan.status)) throw new LoanError(`Loan ${loan.loan_no} is already ${loan.status}.`, 409, 'INVALID_STATE');
    if (loan.status === 'DISBURSED') {
      requireAdmin(actor);
      if (loan.paid_amount > 0) throw new LoanError('Repayments have already been made; settle the loan instead of cancelling it.', 409, 'INVALID_STATE');
      const type = (await getLoanType(actor.tenantId, loan.loan_type_id));
      if (type.is_pf_loan) (await pfTxn(actor.tenantId, loan.employee_id, 'LOAN_REPAID', loan.principal, loan.id, `Reversal: ${loan.loan_no} cancelled`));
    }
    (await db().prepare(`UPDATE benefit_loans SET status='CANCELLED', cancelled_at=?, cancel_reason=?, outstanding=0, current_level=0, updated_at=? WHERE id=?`).run(nowIso(), reason, nowIso(), loan.id));
    (await db().prepare(`UPDATE benefit_loan_schedule SET status='CANCELLED', note='Loan cancelled' WHERE tenant_id=? AND loan_id=? AND status IN ('DUE','SKIPPED','PARTIAL')`).run(actor.tenantId, loan.id));
    (await db().prepare(`UPDATE benefit_loan_approvals SET status='SKIPPED', comment='Loan cancelled' WHERE tenant_id=? AND loan_id=? AND status IN ('PENDING','WAITING')`).run(actor.tenantId, loan.id));
    (await logEvent(actor.tenantId, loan.id, 'CANCELLED', actor, { reason, previousStatus: loan.status }));
    (await notify(actor.tenantId, loan, 'LOAN_CANCELLED', `Loan ${loan.loan_no} cancelled`, `Loan ${loan.loan_no} has been cancelled. Reason: ${reason}`));
    return (await getLoan(actor.tenantId, loan.id));
  }));
}

/* ------------------------------------------------------------- upload (req 6) */

export interface UploadRow {
  employeeId?: string;
  employeeEmail?: string;
  employeeCode?: string;
  loanType: string;
  amount: number | string;
  installments: number | string;
  firstDueDate?: string;
  purpose?: string;
  /** For migrating existing loans: how much has already been repaid (marks earliest installments paid). */
  alreadyPaid?: number | string;
  /** APPLY = go through approval path, APPROVED = pre-approved, DISBURSED = already running loan. */
  status?: string;
}

/**
 * Staff-based loan upload, categorised by loan type.
 * dryRun=true validates every row and returns the per-type summary without writing anything.
 */
export async function upload(actor: Actor, rows: UploadRow[], dryRun: boolean) {
  requireAdmin(actor);
  if (!Array.isArray(rows) || !rows.length) throw new LoanError('The upload file has no rows.');
  if (rows.length > 2000) throw new LoanError('At most 2000 rows per upload.');

  const resolveEmployee = async (r: UploadRow) => {
    if (r.employeeId) return r.employeeId;
    if (r.employeeEmail) {
      const e = (await db().prepare('SELECT id FROM employees WHERE tenant_id = ? AND lower(email) = lower(?)').get(actor.tenantId, r.employeeEmail)) as { id: string } | undefined;
      return e?.id;
    }
    if (r.employeeCode) {
      const e = (await db().prepare('SELECT id FROM employees WHERE tenant_id = ? AND (id = ? OR national_id = ?)').get(actor.tenantId, r.employeeCode, r.employeeCode)) as { id: string } | undefined;
      return e?.id;
    }
    return undefined;
  };

  const results: Array<{ row: number; ok: boolean; loanType?: string; employeeId?: string; loanNo?: string; emi?: number; error?: string }> = [];
  const seen = new Set<string>();

  const run = async () => {
    (await forEachSeq(rows, async (r, i) => {
      const rowNo = i + 1;
      try {
        const employeeId = (await resolveEmployee(r));
        if (!employeeId) throw new LoanError('Employee not found (give employeeId, employeeEmail or employeeCode).');
        const type = (await getLoanType(actor.tenantId, String(r.loanType ?? '')));
        const key = `${employeeId}|${type.id}`;
        if (seen.has(key)) throw new LoanError(`Duplicate row: employee already has a ${type.name} earlier in this file.`);
        seen.add(key);
        const status = String(r.status ?? 'APPLY').toUpperCase();
        if (!['APPLY', 'APPROVED', 'DISBURSED'].includes(status)) throw new LoanError('status must be APPLY, APPROVED or DISBURSED.');
        const input: ApplyInput = { employeeId, loanType: type.id, amount: Number(r.amount), installments: Number(r.installments), firstDueDate: r.firstDueDate, purpose: r.purpose ?? 'Bulk upload' };

        if (dryRun) {
          const ev = (await evaluateApplication(actor.tenantId, input));
          if (!ev.eligible) throw new LoanError(ev.violations.join(' '));
          results.push({ row: rowNo, ok: true, loanType: type.code, employeeId, emi: ev.calc.emi });
          return;
        }
        // Commit: each row in its own savepoint so one bad row doesn't block the others.
        const loan = (await db().transaction(async () => {
          let l = (await apply(actor, input, 'UPLOAD'));
          if (status !== 'APPLY' && l.status === 'PENDING') {
            (await db().prepare(`UPDATE benefit_loan_approvals SET status='APPROVED', acted_by=?, acted_at=?, comment='Pre-approved via upload' WHERE tenant_id=? AND loan_id=? AND status IN ('PENDING','WAITING')`)
              .run(actor.email ?? 'upload', nowIso(), actor.tenantId, l.id));
            (await markApproved(actor.tenantId, l, actor, 'Pre-approved via upload'));
            l = (await getLoan(actor.tenantId, l.id));
          }
          if (status === 'DISBURSED') {
            l = (await disburse(actor, l.id, 'BANK', 'Migrated via upload', l.first_due_date < today() ? l.first_due_date : undefined));
            const already = round2(Number(r.alreadyPaid ?? 0));
            if (already > 0) (await applyPayment(actor, l, already, 'PAYROLL', 'Opening repayments (upload)', null));
            l = (await getLoan(actor.tenantId, l.id));
          }
          return l;
        })());
        results.push({ row: rowNo, ok: true, loanType: type.code, employeeId, loanNo: loan.loan_no, emi: loan.emi });
      } catch (e) {
        results.push({ row: rowNo, ok: false, error: (e as Error).message });
      }
    }));
  };
  (await run());

  const byType: Record<string, { rows: number; ok: number; failed: number }> = {};
  results.forEach((res, i) => {
    const t = res.loanType ?? String(rows[i].loanType ?? 'UNKNOWN').toUpperCase();
    byType[t] ??= { rows: 0, ok: 0, failed: 0 };
    byType[t].rows++;
    res.ok ? byType[t].ok++ : byType[t].failed++;
  });
  return { dryRun, total: rows.length, ok: results.filter(r => r.ok).length, failed: results.filter(r => !r.ok).length, byType, results };
}

/* ------------------------------------------------------- payroll integration */

/** Sum of installments due up to the end of a payroll month for an employee (used when generating payroll). */
export async function dueForPayroll(tenantId: string, employeeId: string, year: number, month: number): Promise<number> {
  const end = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
  const r = (await db().prepare(`SELECT COALESCE(SUM(s.amount - s.paid_amount), 0) due FROM benefit_loan_schedule s JOIN benefit_loans l ON l.id = s.loan_id
    WHERE s.tenant_id = ? AND l.employee_id = ? AND l.status = 'DISBURSED' AND s.status IN ('DUE','PARTIAL') AND s.due_date <= ?`).get(tenantId, employeeId, end)) as { due: number };
  return round2(r.due);
}

/**
 * When a payroll record is marked PAID, deduct the due installments from the benefit loans of that employee.
 * Idempotent per payroll record (installments already linked to this payroll id are not paid twice).
 */
export async function postPayrollRepayments(tenantId: string, payrollId: string) {
  return (await tx(async () => {
    const pr = (await db().prepare('SELECT id, employee_id, month, year FROM payroll WHERE tenant_id = ? AND id = ?').get(tenantId, payrollId)) as { id: string; employee_id: string; month: number; year: number } | undefined;
    if (!pr) return { posted: 0 };
    const already = ((await db().prepare('SELECT COUNT(*) c FROM benefit_loan_payments WHERE tenant_id = ? AND payroll_id = ?').get(tenantId, payrollId)) as { c: number }).c;
    if (already) return { posted: 0, alreadyPosted: true };
    const end = new Date(Date.UTC(pr.year, pr.month, 0)).toISOString().slice(0, 10);
    const loansDue = (await db().prepare(`SELECT l.*, COALESCE(SUM(s.amount - s.paid_amount),0) due FROM benefit_loans l JOIN benefit_loan_schedule s ON s.loan_id = l.id
      WHERE l.tenant_id = ? AND l.employee_id = ? AND l.status = 'DISBURSED' AND s.status IN ('DUE','PARTIAL') AND s.due_date <= ? GROUP BY l.id`).all(tenantId, pr.employee_id, end)) as Array<LoanRow & { due: number }>;
    let posted = 0;
    for (const l of loansDue) posted += (await applyPayment(null, l, l.due, 'PAYROLL', `Payroll ${pr.year}-${String(pr.month).padStart(2, '0')}`, payrollId));
    return { posted: round2(posted), loans: loansDue.length };
  }));
}

/* ------------------------------------------------------------------- PF */

export async function getPfSettings(tenantId: string) {
  const s = (await db().prepare('SELECT * FROM benefit_pf_settings WHERE tenant_id = ?').get(tenantId));
  return (s as Record<string, unknown>) ?? { tenant_id: tenantId, employee_rate: 10, employer_rate: 10, interest_rate: 0, vesting_months: 24, is_active: 1 };
}

export async function savePfSettings(actor: Actor, input: Record<string, unknown>) {
  requireAdmin(actor);
  const n = (k: string, d: number) => {
    const v = Number(input[k] ?? d);
    if (!Number.isFinite(v) || v < 0 || v > 100) throw new LoanError(`'${k}' must be between 0 and 100.`);
    return v;
  };
  (await db().prepare(`INSERT INTO benefit_pf_settings (tenant_id, employee_rate, employer_rate, interest_rate, vesting_months, is_active, updated_at)
    VALUES (?,?,?,?,?,?,?) ON CONFLICT(tenant_id) DO UPDATE SET employee_rate=excluded.employee_rate, employer_rate=excluded.employer_rate,
    interest_rate=excluded.interest_rate, vesting_months=excluded.vesting_months, is_active=excluded.is_active, updated_at=excluded.updated_at`)
    .run(actor.tenantId, n('employee_rate', 10), n('employer_rate', 10), n('interest_rate', 0), Math.floor(Number(input.vesting_months ?? 24)), input.is_active === false ? 0 : 1, nowIso()));
  return (await getPfSettings(actor.tenantId));
}

/** Post monthly PF contributions (employee + employer) for all active employees. Idempotent per period. */
export async function postPfContributions(actor: Actor, period: string) {
  requireAdmin(actor);
  if (!/^\d{4}-\d{2}$/.test(period)) throw new LoanError('period must be YYYY-MM.');
  const s = (await getPfSettings(actor.tenantId)) as { employee_rate: number; employer_rate: number };
  return (await tx(async () => {
    const exists = ((await db().prepare(`SELECT COUNT(*) c FROM benefit_pf_transactions WHERE tenant_id = ? AND period = ? AND type IN ('EMPLOYEE_CONTRIBUTION','EMPLOYER_CONTRIBUTION')`).get(actor.tenantId, period)) as { c: number }).c;
    if (exists) throw new LoanError(`PF contributions for ${period} are already posted.`, 409);
    const emps = (await db().prepare(`SELECT id, basic_salary FROM employees WHERE tenant_id = ? AND status = 'ACTIVE'`).all(actor.tenantId)) as Array<{ id: string; basic_salary: number | null }>;
    let total = 0;
    for (const e of emps) {
      const basic = Number(e.basic_salary) || 0;
      if (basic <= 0) continue;
      const ee = round2(basic * s.employee_rate / 100);
      const er = round2(basic * s.employer_rate / 100);
      if (ee > 0) (await pfTxn(actor.tenantId, e.id, 'EMPLOYEE_CONTRIBUTION', ee, null, `PF ${period}`, period));
      if (er > 0) (await pfTxn(actor.tenantId, e.id, 'EMPLOYER_CONTRIBUTION', er, null, `PF ${period}`, period));
      total += ee + er;
    }
    return { period, employees: emps.length, total: round2(total) };
  }));
}

export async function addPfTransaction(actor: Actor, input: { employeeId: string; type: string; amount: number; reference?: string }) {
  requireAdmin(actor);
  const type = String(input.type).toUpperCase();
  if (!['OPENING', 'INTEREST', 'WITHDRAWAL', 'EMPLOYEE_CONTRIBUTION', 'EMPLOYER_CONTRIBUTION'].includes(type)) throw new LoanError('Type must be OPENING, INTEREST, WITHDRAWAL, EMPLOYEE_CONTRIBUTION or EMPLOYER_CONTRIBUTION.');
  const amt = round2(Number(input.amount));
  if (!(amt > 0)) throw new LoanError('Amount must be greater than zero.');
  (await getEmployee(actor.tenantId, input.employeeId));
  if (type === 'WITHDRAWAL' && amt > (await pfBalance(actor.tenantId, input.employeeId))) throw new LoanError('Withdrawal exceeds PF balance.', 409);
  (await pfTxn(actor.tenantId, input.employeeId, type, amt, null, input.reference ?? null));
  return { employeeId: input.employeeId, balance: (await pfBalance(actor.tenantId, input.employeeId)) };
}

/* ------------------------------------------------------------ list / detail */

export async function listLoans(tenantId: string, f: { status?: string; employeeId?: string; loanType?: string; q?: string; awaitingRole?: string }) {
  const where = ['l.tenant_id = ?'];
  const args: unknown[] = [tenantId];
  if (f.status && f.status !== 'ALL') { where.push('l.status = ?'); args.push(f.status); }
  if (f.employeeId) { where.push('l.employee_id = ?'); args.push(f.employeeId); }
  if (f.loanType) { where.push('(t.id = ? OR t.code = ?)'); args.push(f.loanType, f.loanType); }
  if (f.q) { where.push(`(l.loan_no LIKE ? OR (e.first_name || ' ' || e.last_name) LIKE ?)`); args.push(`%${f.q}%`, `%${f.q}%`); }
  return (await db().prepare(`SELECT l.*, t.code AS type_code, t.name AS type_name, e.first_name, e.last_name, e.department_name, e.designation_name,
      (SELECT role FROM benefit_loan_approvals a WHERE a.loan_id = l.id AND a.status = 'PENDING' ORDER BY level LIMIT 1) AS pending_role,
      (SELECT COUNT(*) FROM benefit_loan_approvals a WHERE a.loan_id = l.id) AS approval_levels
    FROM benefit_loans l JOIN benefit_loan_types t ON t.id = l.loan_type_id LEFT JOIN employees e ON e.id = l.employee_id
    WHERE ${where.join(' AND ')} ORDER BY l.created_at DESC LIMIT 1000`).all(...args));
}

export async function loanDetail(tenantId: string, loanId: string) {
  const loan = (await getLoan(tenantId, loanId));
  const type = (await getLoanType(tenantId, loan.loan_type_id));
  const emp = (await db().prepare('SELECT id, first_name, last_name, email, department_name, designation_name, basic_salary FROM employees WHERE id = ?').get(loan.employee_id));
  return {
    loan, type, employee: emp,
    approvals: (await db().prepare('SELECT * FROM benefit_loan_approvals WHERE tenant_id = ? AND loan_id = ? ORDER BY level').all(tenantId, loan.id)),
    schedule: (await getSchedule(tenantId, loan.id)),
    payments: (await db().prepare('SELECT * FROM benefit_loan_payments WHERE tenant_id = ? AND loan_id = ? ORDER BY created_at').all(tenantId, loan.id)),
    events: (await db().prepare('SELECT * FROM benefit_loan_events WHERE tenant_id = ? AND loan_id = ? ORDER BY created_at').all(tenantId, loan.id)),
  };
}

export async function listNotifications(tenantId: string, f: { employeeId?: string; unreadOnly?: boolean; loanId?: string }) {
  const where = ['tenant_id = ?'];
  const args: unknown[] = [tenantId];
  if (f.employeeId) { where.push('employee_id = ?'); args.push(f.employeeId); }
  if (f.loanId) { where.push('loan_id = ?'); args.push(f.loanId); }
  if (f.unreadOnly) where.push('is_read = 0');
  return (await db().prepare(`SELECT * FROM benefit_notifications WHERE ${where.join(' AND ')} ORDER BY created_at DESC LIMIT 500`).all(...args));
}

export async function markNotificationsRead(tenantId: string, ids: string[] | 'ALL') {
  if (ids === 'ALL') return (await db().prepare('UPDATE benefit_notifications SET is_read = 1 WHERE tenant_id = ?').run(tenantId)).changes;
  const stmt = db().prepare('UPDATE benefit_notifications SET is_read = 1 WHERE tenant_id = ? AND id = ?');
  return (await tx(async () => (await reduceSeq(ids, async (n, id) => n + (await stmt.run(tenantId, id)).changes, 0))));
}
