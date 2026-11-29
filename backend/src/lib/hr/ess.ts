/**
 * Employee Self-Service (ESS). Every function is scoped to the employee linked to the
 * signed-in login (employees.user_id), so a user can only ever see or change their own data.
 */
import { randomUUID } from 'crypto';
import { rawDb } from '@/lib/db';
import { LoanError, type Actor, apply as applyLoan, evaluateApplication, listLoans, loanDetail, listLoanTypes, ensureDefaultLoanTypes } from '@/lib/benefits/loans';
import { balances as pfBalances, memberOf as pfMemberOf } from '@/lib/benefits/pf';
import { calculate as gratuityCalc, memberOf as gratuityMemberOf } from '@/lib/benefits/gratuity';
import { onLeaveSubmitted, ensureSchemaOnce } from '@/lib/hr/leave-workflow';
import { LEAVE_TYPES, leaveBalances } from '@/lib/hr/leave-balance';

const db = () => rawDb;

export interface EssEmployee {
  id: string; first_name: string; last_name: string; email: string | null; phone: string | null; address: string | null;
  father_name: string | null; mother_name: string | null; profile_picture: string | null; skills: string | null; educations: string | null;
  experiences: string | null; department_name: string | null; designation_name: string | null; manager_name: string | null;
  joining_date: unknown; status: string; pay_grade: string | null; pay_scale: string | null; national_id: string | null;
  passport_number: string | null; gosi_number: string | null; payment_method: string | null; working_hours: string | null; off_day: string | null;
}

/** The employee linked to this login, or a 403 explaining how to get linked. */
export async function me(actor: Actor): Promise<EssEmployee> {
  if (!actor.userId) throw new LoanError('Sign in again.', 401, 'UNAUTHORIZED');
  const e = (await db().prepare(`SELECT * FROM employees WHERE tenant_id = ? AND user_id = ? LIMIT 1`).get(actor.tenantId, actor.userId)) as EssEmployee | undefined;
  if (!e) throw new LoanError('Your login is not linked to an employee record. Ask HR to link it in HR > Employees > Edit > Login account.', 403, 'NOT_LINKED');
  return e;
}

const parseList = (v: string | null) => { try { const a = JSON.parse(v ?? '[]'); return Array.isArray(a) ? a : []; } catch { return []; } };
const iso = (v: unknown) => { if (!v) return null; const d = new Date(v as string); return isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10); };

export function profileView(e: EssEmployee) {
  return {
    id: e.id, firstName: e.first_name, lastName: e.last_name, email: e.email, phone: e.phone, address: e.address,
    fatherName: e.father_name, motherName: e.mother_name, profilePicture: e.profile_picture,
    skills: parseList(e.skills), educations: parseList(e.educations), experiences: parseList(e.experiences),
    departmentName: e.department_name, designationName: e.designation_name, managerName: e.manager_name,
    joiningDate: iso(e.joining_date), status: e.status, payGrade: e.pay_grade, payScale: e.pay_scale,
    nationalId: e.national_id, passportNumber: e.passport_number, gosiNumber: e.gosi_number, paymentMethod: e.payment_method,
    workingHours: e.working_hours, offDay: e.off_day,
  };
}

/* ----------------------------------------------------------------- profile */

const MAX_PHOTO = 2_800_000; // ~2 MB image as data URL
const str = (v: unknown, max: number) => {
  if (v == null) return null;
  const s = String(v).trim();
  if (s.length > max) throw new LoanError(`Value is too long (max ${max} characters).`);
  return s || null;
};

/** Employees may update contact and personal details only. Job, pay and ID fields stay with HR. */
export async function updateProfile(actor: Actor, input: Record<string, unknown>) {
  const e = await me(actor);
  const set: Record<string, unknown> = {};
  if ('email' in input) {
    const v = str(input.email, 200);
    if (v && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) throw new LoanError('Enter a valid email address.');
    set.email = v;
  }
  if ('phone' in input) set.phone = str(input.phone, 40);
  if ('address' in input) set.address = str(input.address, 500);
  if ('fatherName' in input) set.father_name = str(input.fatherName, 120);
  if ('motherName' in input) set.mother_name = str(input.motherName, 120);
  if ('profilePicture' in input) {
    const v = str(input.profilePicture, MAX_PHOTO);
    if (v && !/^data:image\/(png|jpe?g|webp|gif);base64,/.test(v)) throw new LoanError('Profile photo must be a PNG, JPG, WEBP or GIF image.');
    set.profile_picture = v;
  }
  for (const k of ['skills', 'educations', 'experiences'] as const) {
    if (k in input) {
      if (!Array.isArray(input[k])) throw new LoanError(`${k} must be a list.`);
      const json = JSON.stringify((input[k] as unknown[]).slice(0, 50));
      if (json.length > 50_000) throw new LoanError(`${k} is too long.`);
      set[k] = json;
    }
  }
  const keys = Object.keys(set);
  if (!keys.length) return profileView(e);
  await db().prepare(`UPDATE employees SET ${keys.map(k => `${k} = ?`).join(', ')}, updated_at = now() WHERE tenant_id = ? AND id = ?`)
    .run(...keys.map(k => set[k]), actor.tenantId, e.id);
  return profileView(await me(actor));
}

/* ------------------------------------------------------------------ leave */

export async function myLeaves(actor: Actor) {
  const e = await me(actor);
  const rows = (await db().prepare(`SELECT id, leave_type, start_date, end_date, duration_days, status, reason, created_at FROM leave_requests
    WHERE tenant_id = ? AND employee_id = ? ORDER BY created_at DESC LIMIT 200`).all(actor.tenantId, e.id)) as Array<Record<string, unknown>>;
  return rows.map(r => ({
    id: r.id, leaveType: r.leave_type, startDate: iso(r.start_date), endDate: iso(r.end_date),
    durationDays: Number(r.duration_days), status: r.status, reason: r.reason ?? '', appliedOn: iso(r.created_at),
  }));
}

export async function myLeaveBalances(actor: Actor, year?: number) {
  const e = await me(actor);
  return leaveBalances(actor.tenantId, e.id, year);
}

const DAY = 86400000;
const isDate = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s));

export async function applyLeave(actor: Actor, input: { leaveType?: unknown; startDate?: unknown; endDate?: unknown; reason?: unknown; halfDay?: unknown }) {
  const e = await me(actor);
  if (e.status !== 'ACTIVE') throw new LoanError('Only active employees can apply for leave.');
  const rule = LEAVE_TYPES.find(t => t.type.toLowerCase() === String(input.leaveType ?? '').toLowerCase());
  if (!rule) throw new LoanError(`Choose a leave type: ${LEAVE_TYPES.map(t => t.type).join(', ')}.`);
  if (!isDate(input.startDate) || !isDate(input.endDate)) throw new LoanError('Start and end dates are required (YYYY-MM-DD).');
  const start = Date.parse(input.startDate), end = Date.parse(input.endDate);
  if (end < start) throw new LoanError('End date cannot be before the start date.');
  if (new Date(start).getUTCFullYear() !== new Date(end).getUTCFullYear()) throw new LoanError('A leave request cannot cross into the next year. Split it into two requests.');
  const halfDay = input.halfDay === true;
  if (halfDay && end !== start) throw new LoanError('A half day must start and end on the same date.');
  const days = halfDay ? 0.5 : Math.round((end - start) / DAY) + 1;
  if (days > 180) throw new LoanError('A single request cannot exceed 180 days.');
  const reason = str(input.reason, 1000);

  const overlap = (await db().prepare(`SELECT start_date, end_date FROM leave_requests WHERE tenant_id = ? AND employee_id = ?
    AND status IN ('PENDING','MANAGER_APPROVED','APPROVED') AND start_date <= ?::timestamptz AND end_date >= ?::timestamptz LIMIT 1`)
    .get(actor.tenantId, e.id, input.endDate, input.startDate)) as { start_date: unknown; end_date: unknown } | undefined;
  if (overlap) throw new LoanError(`You already have leave from ${iso(overlap.start_date)} to ${iso(overlap.end_date)} that overlaps these dates.`, 409);

  const year = new Date(start).getUTCFullYear();
  const bal = (await leaveBalances(actor.tenantId, e.id, year)).balances.find(b => b.type === rule.type);
  if (bal && bal.available != null && days > bal.available) {
    throw new LoanError(`Not enough ${rule.label.toLowerCase()}: ${bal.available} day(s) available, ${days} requested.`, 422);
  }

  await ensureSchemaOnce();
  const id = randomUUID();
  await db().prepare(`INSERT INTO leave_requests (id, tenant_id, employee_id, leave_type, start_date, end_date, duration_days, status, reason, created_at, updated_at)
    VALUES (?,?,?,?,?::timestamptz,?::timestamptz,?,'PENDING',?,now(),now())`).run(id, actor.tenantId, e.id, rule.type, input.startDate, input.endDate, days, reason);
  try { await onLeaveSubmitted(actor.tenantId, id); } catch (err) { console.warn('[ess] leave notification failed', err); }
  return (await myLeaves(actor)).find(l => l.id === id);
}

/** An employee can withdraw a request that nobody has acted on yet. */
export async function cancelLeave(actor: Actor, leaveId: string) {
  const e = await me(actor);
  const l = (await db().prepare(`SELECT id, status FROM leave_requests WHERE tenant_id = ? AND id = ? AND employee_id = ?`).get(actor.tenantId, leaveId, e.id)) as { id: string; status: string } | undefined;
  if (!l) throw new LoanError('Leave request not found.', 404);
  if (l.status !== 'PENDING') throw new LoanError('Only a pending request can be withdrawn. Ask HR to cancel an approved leave.', 409);
  await ensureSchemaOnce();
  const acted = (await db().prepare(`SELECT COUNT(*) AS c FROM leave_approvals WHERE tenant_id = ? AND leave_id = ?`).get(actor.tenantId, leaveId)) as { c: number | string };
  if (Number(acted.c) > 0) throw new LoanError('An approver has already acted on this request, so it can no longer be withdrawn.', 409);
  await db().prepare(`DELETE FROM leave_requests WHERE tenant_id = ? AND id = ?`).run(actor.tenantId, leaveId);
  return { id: leaveId, withdrawn: true };
}

/* ---------------------------------------------------------- notifications */

export async function myNotifications(actor: Actor, unreadOnly = false) {
  const e = await me(actor);
  return db().prepare(`SELECT id, type, title, message, is_read, created_at, loan_id FROM benefit_notifications
    WHERE tenant_id = ? AND employee_id = ? ${unreadOnly ? 'AND is_read = 0' : ''} ORDER BY created_at DESC LIMIT 200`).all(actor.tenantId, e.id);
}

export async function markMyNotificationsRead(actor: Actor, ids: string[] | 'ALL') {
  const e = await me(actor);
  if (ids === 'ALL') return { updated: (await db().prepare(`UPDATE benefit_notifications SET is_read = 1 WHERE tenant_id = ? AND employee_id = ? AND is_read = 0`).run(actor.tenantId, e.id)).changes };
  let n = 0;
  for (const id of ids.slice(0, 500)) n += (await db().prepare(`UPDATE benefit_notifications SET is_read = 1 WHERE tenant_id = ? AND employee_id = ? AND id = ?`).run(actor.tenantId, e.id, String(id))).changes;
  return { updated: n };
}

/* ---------------------------------------------------------------- payslips */

/** Only approved or paid payroll is visible; drafts are still being prepared by HR. */
export async function myPayslips(actor: Actor) {
  const e = await me(actor);
  return db().prepare(`SELECT id, month, year, net_salary, basic_salary, allowances, deductions, status, payment_date FROM payroll
    WHERE tenant_id = ? AND employee_id = ? AND status IN ('APPROVED','PAID') ORDER BY year DESC, month DESC LIMIT 120`).all(actor.tenantId, e.id);
}

export async function myPayslip(actor: Actor, id: string) {
  const e = await me(actor);
  const p = (await db().prepare(`SELECT * FROM payroll WHERE tenant_id = ? AND employee_id = ? AND id = ? AND status IN ('APPROVED','PAID')`).get(actor.tenantId, e.id, id)) as Record<string, unknown> | undefined;
  if (!p) throw new LoanError('Payslip not found.', 404);
  const t = (await db().prepare(`SELECT name FROM tenants WHERE id = ?`).get(actor.tenantId)) as { name?: string } | undefined;
  return { payslip: p, employee: profileView(e), company: t?.name ?? '' };
}

/** Monthly salary slip from the salary statement (pay scale + attendance), for the signed-in employee only. */
export async function mySalarySlip(actor: Actor, year?: number, month?: number) {
  const e = await me(actor);
  const now = new Date();
  const y = year || now.getFullYear(), m = month || now.getMonth() + 1;
  const { salaryStatement } = await import('./salary-statement');
  const s = await salaryStatement(actor.tenantId, { year: y, month: m, employeeId: e.id });
  const line = s.groups.flatMap(g => g.lines)[0] ?? null;
  const t = (await db().prepare(`SELECT name FROM tenants WHERE id = ?`).get(actor.tenantId)) as { name?: string } | undefined;
  return { year: y, month: m, daysInMonth: s.daysInMonth, columns: s.columns, line, company: t?.name ?? '' };
}

/* --------------------------------------------------------- staff benefits */

const safe = async <T>(fn: () => Promise<T>): Promise<T | null> => { try { return await fn(); } catch { return null; } };

export async function myBenefits(actor: Actor) {
  const e = await me(actor);
  const t = actor.tenantId;
  const [pfMember, gMember] = await Promise.all([safe(() => pfMemberOf(t, e.id)), safe(() => gratuityMemberOf(t, e.id))]);
  return {
    providentFund: pfMember ? { member: pfMember, balances: await safe(() => pfBalances(t, e.id)) } : null,
    gratuity: gMember ? { member: gMember, estimate: await safe(() => gratuityCalc(t, e.id)) } : null,
  };
}

/* ------------------------------------------------------------------- loans */

export async function myLoans(actor: Actor) {
  const e = await me(actor);
  return listLoans(actor.tenantId, { employeeId: e.id });
}

export async function myLoan(actor: Actor, id: string) {
  const e = await me(actor);
  const d = await loanDetail(actor.tenantId, id);
  if (d.loan.employee_id !== e.id) throw new LoanError('Loan not found.', 404);
  return { loan: d.loan, type: { name: d.type.name, code: d.type.code }, approvals: d.approvals, schedule: d.schedule, payments: d.payments };
}

export async function myLoanTypes(actor: Actor) {
  await me(actor);
  await ensureDefaultLoanTypes(actor.tenantId);
  return (await listLoanTypes(actor.tenantId, false)).map(t => ({
    id: t.id, code: t.code, name: t.name, description: t.description, interestMethod: t.interest_method, interestRate: t.interest_rate,
    minAmount: t.min_amount, maxAmount: t.max_amount, maxInstallments: t.max_installments, minServiceMonths: t.min_service_months,
  }));
}

type LoanInput = { loanType?: unknown; amount?: unknown; installments?: unknown; firstDueDate?: unknown; purpose?: unknown };
const loanInput = (employeeId: string, b: LoanInput) => ({
  employeeId, loanType: String(b.loanType ?? ''), amount: Number(b.amount), installments: Number(b.installments),
  firstDueDate: isDate(b.firstDueDate) ? b.firstDueDate : undefined, purpose: str(b.purpose, 500) ?? undefined,
});

export async function previewLoan(actor: Actor, b: LoanInput) {
  const e = await me(actor);
  const ev = await evaluateApplication(actor.tenantId, loanInput(e.id, b));
  return { eligible: ev.eligible, violations: ev.violations, calc: ev.calc };
}

/** The employee id always comes from the session, never from the request. */
export async function applyMyLoan(actor: Actor, b: LoanInput) {
  const e = await me(actor);
  return applyLoan(actor, loanInput(e.id, b));
}
