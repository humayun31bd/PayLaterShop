/**
 * Employee Self-Service checks against the real database (demo tenant, throwaway rows).
 * Run: npm run test:ess
 */
import 'dotenv/config';
import { randomUUID } from 'crypto';
import { pgPool } from '../src/lib/db';
import { LoanError, type Actor } from '../src/lib/benefits/loans';
import * as ess from '../src/lib/hr/ess';
import { computeBalances } from '../src/lib/hr/leave-balance';
import { ensureBenefitsSchema } from '../src/lib/benefits/schema';
import { ensureLeaveWorkflowSchema } from '../src/lib/hr/leave-schema';

let failures = 0;
const check = (ok: unknown, msg: string) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`); if (!ok) failures++; };
const q = (sql: string, p: unknown[] = []) => pgPool.query(sql, p);
const errStatus = async (p: Promise<unknown>) => { try { await p; return 0; } catch (e) { return e instanceof LoanError ? e.status : -1; } };

async function main() {
  console.log('--- leave balance policy (pure)');
  const b = computeBalances(40, { casual: { used: 3, pending: 2 }, annual: { used: 1, pending: 0 } });
  const by = (t: string) => b.find(x => x.type === t)!;
  check(by('Casual').entitled === 10 && by('Casual').available === 5, 'casual 10/yr minus used 3 and pending 2 = 5');
  check(by('Sick').entitled === 14 && by('Unpaid').entitled === 30, 'sick 14, unpaid 30');
  check(by('Annual').entitled === 2 && by('Annual').available === 1, 'earned: 40 days present / 18 = 2 days, 1 used');
  check(by('Maternity').entitled === null && by('Maternity').available === null, 'maternity has no fixed quota');

  await ensureBenefitsSchema(pgPool);
  await ensureLeaveWorkflowSchema(pgPool);
  await q(`ALTER TABLE employees ADD COLUMN IF NOT EXISTS user_id text`);
  const admin = (await q(`SELECT tenant_id FROM users WHERE email = 'owner@demo-client.com'`)).rows[0];
  const tenant = admin.tenant_id as string;
  const tag = `ess-${Date.now()}`;
  const uA = randomUUID(), uB = randomUUID(), uC = randomUUID();
  const eA = randomUUID(), eB = randomUUID();
  const year = new Date().getUTCFullYear();
  const A: Actor = { tenantId: tenant, userId: uA, email: `${tag}-a@example.com`, role: 'TENANT_USER' };
  const B: Actor = { tenantId: tenant, userId: uB, email: `${tag}-b@example.com`, role: 'TENANT_USER' };
  const C: Actor = { tenantId: tenant, userId: uC, email: `${tag}-c@example.com`, role: 'TENANT_USER' };
  try {
    await q(`INSERT INTO users (id, tenant_id, email, password_hash, role) VALUES ($1,$4,$5,'x','TENANT_USER'),($2,$4,$6,'x','TENANT_USER'),($3,$4,$7,'x','TENANT_USER')`,
      [uA, uB, uC, tenant, A.email, B.email, C.email]);
    await q(`INSERT INTO employees (id, tenant_id, user_id, first_name, last_name, status, basic_salary, joining_date) VALUES
      ($1,$3,$4,'Ess','Alpha','ACTIVE',20000,'2018-01-01'),($2,$3,$5,'Ess','Beta','ACTIVE',20000,'2018-01-01')`, [eA, eB, tenant, uA, uB]);

    console.log('--- identity');
    check((await ess.me(A)).id === eA, 'login resolves to its own employee');
    check((await errStatus(ess.me(C))) === 403, 'unlinked login gets 403 NOT_LINKED');

    console.log('--- profile');
    const p = await ess.updateProfile(A, { phone: '+880 1711 000000', address: 'Dhaka', skills: ['Excel'], basicSalary: 999999, status: 'LEFT', departmentName: 'Hacked' } as Record<string, unknown>);
    check(p.phone === '+880 1711 000000' && p.address === 'Dhaka' && p.skills[0] === 'Excel', 'contact details and skills updated');
    const raw = (await q(`SELECT basic_salary, status, department_name FROM employees WHERE id = $1`, [eA])).rows[0];
    check(Number(raw.basic_salary) === 20000 && raw.status === 'ACTIVE' && raw.department_name === null, 'salary, status and department cannot be changed by the employee');
    check((await errStatus(ess.updateProfile(A, { email: 'bad' }))) === 400, 'invalid email rejected');
    check((await errStatus(ess.updateProfile(A, { profilePicture: 'javascript:alert(1)' }))) === 400, 'non-image photo rejected');

    console.log('--- leave');
    const d = (m: number, day: number) => `${year}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const l1 = await ess.applyLeave(A, { leaveType: 'Casual', startDate: d(3, 2), endDate: d(3, 4), reason: 'family' });
    check(l1?.status === 'PENDING' && l1?.durationDays === 3, 'casual leave applied for 3 days, pending');
    check((await errStatus(ess.applyLeave(A, { leaveType: 'Casual', startDate: d(3, 4), endDate: d(3, 5) }))) === 409, 'overlapping request rejected');
    check((await errStatus(ess.applyLeave(A, { leaveType: 'Casual', startDate: d(4, 1), endDate: d(4, 8) }))) === 422, 'request over remaining casual balance (7 left, 8 asked) rejected');
    check((await errStatus(ess.applyLeave(A, { leaveType: 'Annual', startDate: d(5, 1), endDate: d(5, 1) }))) === 422, 'earned leave with no attendance rejected');
    check((await errStatus(ess.applyLeave(A, { leaveType: 'Holiday', startDate: d(5, 1), endDate: d(5, 1) }))) === 400, 'unknown leave type rejected');
    check((await errStatus(ess.applyLeave(A, { leaveType: 'Sick', startDate: d(6, 5), endDate: d(6, 1) }))) === 400, 'end before start rejected');
    const half = await ess.applyLeave(A, { leaveType: 'Sick', startDate: d(6, 1), endDate: d(6, 1), halfDay: true });
    check(half?.durationDays === 0.5, 'half-day sick leave = 0.5 days');
    const bal = await ess.myLeaveBalances(A, year);
    const cas = bal.balances.find(x => x.type === 'Casual')!;
    check(cas.pending === 3 && cas.available === 7, 'balance shows 3 pending, 7 available');
    check((await ess.myLeaves(B)).length === 0, 'another employee cannot see these leaves');
    check((await errStatus(ess.cancelLeave(B, String(l1!.id)))) === 404, 'another employee cannot withdraw them');
    check((await ess.cancelLeave(A, String(l1!.id))).withdrawn, 'own pending leave withdrawn');
    check((await ess.myLeaveBalances(A, year)).balances.find(x => x.type === 'Casual')!.available === 10, 'casual balance restored after withdrawal');

    console.log('--- notifications');
    const n1 = randomUUID(), n2 = randomUUID();
    await q(`INSERT INTO benefit_notifications (id, tenant_id, employee_id, type, title, message, created_at) VALUES ($1,$3,$4,'X','for A','m',now()::text),($2,$3,$5,'X','for B','m',now()::text)`, [n1, n2, tenant, eA, eB]);
    const na = (await ess.myNotifications(A)) as Array<{ id: string }>;
    check(na.some(n => n.id === n1) && !na.some(n => n.id === n2), 'only own notifications listed');
    check((await ess.markMyNotificationsRead(A, [n2])).updated === 0, "cannot mark another employee's notification");
    check((await ess.markMyNotificationsRead(A, 'ALL')).updated >= 1, 'mark all own read');

    console.log('--- payslips');
    const pDraft = randomUUID(), pPaid = randomUUID(), pB = randomUUID();
    await q(`INSERT INTO payroll (id, tenant_id, employee_id, month, year, basic_salary, allowances, deductions, net_salary, status) VALUES
      ($1,$4,$5,1,2001,20000,0,0,20000,'DRAFT'),($2,$4,$5,2,2001,20000,0,0,20000,'PAID'),($3,$4,$6,2,2001,20000,0,0,20000,'PAID')`, [pDraft, pPaid, pB, tenant, eA, eB]);
    const slips = (await ess.myPayslips(A)) as Array<{ id: string }>;
    check(slips.some(s => s.id === pPaid) && !slips.some(s => s.id === pDraft), 'paid payslip visible, draft hidden');
    check((await errStatus(ess.myPayslip(A, pB))) === 404, "another employee's payslip is not found");
    check((await ess.myPayslip(A, pPaid)).payslip.id === pPaid, 'own payslip detail');
    await q(`DELETE FROM payroll WHERE id = ANY($1)`, [[pDraft, pPaid, pB]]);

    console.log('--- benefits and loans');
    const ben = await ess.myBenefits(A);
    check('providentFund' in ben && 'gratuity' in ben, 'benefits summary returns PF and gratuity sections');
    const types = await ess.myLoanTypes(A);
    check(types.length > 0, `loan types listed (${types.length})`);
    const sal = types.find(t => t.code === 'SAL_ADV')!;
    const pv = await ess.previewLoan(A, { loanType: sal.id, amount: 5000, installments: 2 });
    check(pv.eligible && pv.calc.emi > 0, `salary advance preview eligible, installment ${pv.calc.emi}`);
    const loan = await ess.applyMyLoan(A, { loanType: sal.id, amount: 5000, installments: 2, employeeId: eB } as Record<string, unknown>);
    check(loan.employee_id === eA, 'loan is always for the signed-in employee (employeeId in body ignored)');
    check(((await ess.myLoans(A)) as Array<{ id: string }>).some(l => l.id === loan.id), 'loan appears in my loans');
    check((await errStatus(ess.myLoan(B, loan.id))) === 404, "another employee cannot open this loan");
    await q(`DELETE FROM benefit_loan_schedule WHERE loan_id = $1`, [loan.id]).catch(() => {});
    for (const t of ['benefit_loan_approvals', 'benefit_loan_events', 'benefit_loan_payments', 'benefit_notifications']) await q(`DELETE FROM ${t} WHERE loan_id = $1`, [loan.id]).catch(() => {});
    await q(`DELETE FROM benefit_loans WHERE id = $1`, [loan.id]);
  } finally {
    await q(`DELETE FROM benefit_notifications WHERE employee_id = ANY($1)`, [[eA, eB]]).catch(() => {});
    await q(`DELETE FROM leave_requests WHERE employee_id = ANY($1)`, [[eA, eB]]);
    await q(`DELETE FROM employees WHERE id = ANY($1)`, [[eA, eB]]);
    await q(`DELETE FROM users WHERE id = ANY($1)`, [[uA, uB, uC]]);
  }
  console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
  await pgPool.end();
  process.exit(failures ? 1 : 0);
}

main().catch(e => { console.error(e); process.exit(1); });
