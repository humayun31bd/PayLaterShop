// End-to-end scenario test for Staff Benefit Management (Employee Loans + PF + reports).
// Run ONLY against a backend started on a COPY of the DB:
//   node scripts/test-benefits.mjs http://localhost:3456
import { SignJWT } from 'jose';
import Database from 'better-sqlite3';

const BASE = process.argv[2] || 'http://localhost:3456';
const DB_PATH = process.env.SQLITE_DB_PATH;
if (!/localhost|127\.0\.0\.1/.test(BASE) || !DB_PATH) { console.error('Run against localhost with SQLITE_DB_PATH pointing at a DB copy.'); process.exit(2); }
const secret = new TextEncoder().encode(process.env.SESSION_SECRET || 'super-secret-key-for-local-dev-only-change-in-prod');
const TENANT = 'tenant-grocery-01';
const tok = (role, extra = {}) => new SignJWT({ userId: 'bt-' + role, role, email: `${role.toLowerCase()}@bt.local`, tenantId: TENANT, ...extra })
  .setProtectedHeader({ alg: 'HS256' }).setIssuedAt().setExpirationTime('30m').sign(secret);

let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? '  ' + x : ''}`); };
const mk = t => async (path, method = 'GET', body) => {
  const r = await fetch(BASE + '/api/v1' + path, { method, headers: { Authorization: `Bearer ${t}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch { /* csv */ }
  return { status: r.status, json, text, data: json?.data };
};
const near = (a, b) => Math.abs(Number(a) - Number(b)) < 0.011;

const admin = mk(await tok('TENANT_ADMIN'));
const hr = mk(await tok('HR'));
const finance = mk(await tok('FINANCE'));
const cashier = mk(await tok('TENANT_USER'));

// Pick test employees with long service and known salary
const db = new Database(DB_PATH);
const emps = db.prepare(`SELECT id, first_name, basic_salary, email FROM employees WHERE tenant_id = ? AND status = 'ACTIVE' AND basic_salary >= 8000
  AND joining_date IS NOT NULL AND joining_date < strftime('%s','now','-40 months') ORDER BY basic_salary DESC LIMIT 6`).all(TENANT);
if (emps.length < 5) { console.error('Need >= 5 long-serving employees in test DB'); process.exit(2); }
const [E1, E2, E3, E4, E5, E6] = emps;
db.close();

/* ---------- loan types (policies) ---------- */
let r = await admin('/benefits/loan-types');
const types = r.data ?? [];
ok('default loan types seeded', r.status === 200 && ['SAL_ADV', 'PERSONAL', 'HOUSE', 'VEHICLE', 'PF_LOAN'].every(c => types.some(t => t.code === c)), types.map(t => t.code).join(','));
r = await cashier('/benefits/loan-types', 'POST', { code: 'X1', name: 'x', approval_path: ['HR'] });
ok('non-admin cannot create loan types', r.status === 403);
r = await admin('/benefits/loan-types', 'POST', { code: 'EDU', name: 'Education Loan', interest_method: 'NONE', min_amount: 1000, max_amount: 50000, max_installments: 12, approval_path: ['HR', 'FINANCE'], auto_approve_below: 5000 });
ok('admin creates Education Loan policy', r.status === 200 && r.data?.code === 'EDU', r.json?.error);
r = await admin('/benefits/loan-types', 'POST', { code: 'BAD', name: 'Bad', approval_path: ['NOPE'] });
ok('invalid approval level rejected', r.status === 400, r.json?.error);

/* ---------- req 3: automatic calculation ---------- */
r = await admin('/benefits/loans/calculate', 'POST', { employeeId: E1.id, loanType: 'PERSONAL', amount: 12000, installments: 12, firstDueDate: '2027-01-01' });
const c1 = r.data?.calculation;
ok('calc FLAT 12000 @5% x12: interest 600, EMI 1050, total 12600', c1 && near(c1.totalInterest, 600) && near(c1.emi, 1050) && near(c1.totalPayable, 12600), JSON.stringify(c1 && { i: c1.totalInterest, e: c1.emi, t: c1.totalPayable }));
ok('schedule has 12 lines, first due 2027-01-01, last 2027-12-01', c1?.schedule?.length === 12 && c1.schedule[0].dueDate === '2027-01-01' && c1.schedule[11].dueDate === '2027-12-01');
ok('schedule principal sums exactly to amount', c1 && near(c1.schedule.reduce((a, l) => a + l.principal, 0), 12000));
r = await admin('/benefits/loans/calculate', 'POST', { employeeId: E1.id, loanType: 'VEHICLE', amount: 100000, installments: 36, firstDueDate: '2027-01-31' });
const c2 = r.data?.calculation;
ok('calc REDUCING 100000 @7% x36: EMI 3087.71', c2 && near(c2.emi, 3087.71), String(c2?.emi));
ok('reducing: Jan 31 + 1 month clamps to Feb 28', c2?.schedule?.[1]?.dueDate === '2027-02-28', c2?.schedule?.[1]?.dueDate);
ok('reducing: total payable = sum of lines', c2 && near(c2.totalPayable, c2.schedule.reduce((a, l) => a + l.amount, 0)));

/* ---------- req 1: policy-checked online application ---------- */
r = await admin('/benefits/loans', 'POST', { employeeId: E1.id, loanType: 'PERSONAL', amount: 100, installments: 6 });
ok('below minimum amount rejected (422)', r.status === 422 && /Minimum amount/.test(r.json?.error), r.json?.error);
r = await admin('/benefits/loans', 'POST', { employeeId: E1.id, loanType: 'PERSONAL', amount: 10000, installments: 48 });
ok('too many installments rejected', r.status === 422 && /Maximum 24 installments/.test(r.json?.error), r.json?.error);
r = await admin('/benefits/loans', 'POST', { employeeId: E1.id, loanType: 'PERSONAL', amount: E1.basic_salary * 7, installments: 24 });
ok('salary multiple cap enforced', r.status === 422 && /x basic salary/.test(r.json?.error), r.json?.error);
r = await admin('/benefits/loans', 'POST', { employeeId: E1.id, loanType: 'PERSONAL', amount: E1.basic_salary * 5, installments: 2 });
ok('EMI > % of basic rejected', r.status === 422 && /exceeds 40% of basic/.test(r.json?.error), r.json?.error);

r = await admin('/benefits/loans', 'POST', { employeeId: E1.id, loanType: 'PERSONAL', amount: 12000, installments: 12, firstDueDate: '2026-11-01', purpose: 'Medical' });
const L1 = r.data;
ok('valid application created PENDING at level 1', r.status === 200 && L1?.status === 'PENDING' && L1?.current_level === 1 && /^LN-\d{4}-\d{5}$/.test(L1?.loan_no), r.json?.error ?? L1?.loan_no);

/* ---------- req 11: one open loan per type ---------- */
r = await admin('/benefits/loans', 'POST', { employeeId: E1.id, loanType: 'PERSONAL', amount: 6000, installments: 6 });
ok('second PERSONAL loan blocked while first is open (409)', r.status === 409 && r.json?.code === 'EXISTING_LOAN_NOT_SETTLED', r.json?.error);
r = await admin('/benefits/loans/calculate', 'POST', { employeeId: E1.id, loanType: 'PERSONAL', amount: 6000, installments: 6 });
ok('preview also flags the open loan', r.data?.eligible === false && r.data?.openLoanBlocked === true);
r = await admin('/benefits/loans', 'POST', { employeeId: E1.id, loanType: 'SAL_ADV', amount: 3000, installments: 3, firstDueDate: '2026-12-01' });
const L1b = r.data;
ok('different type (Salary Advance) still allowed', r.status === 200 && L1b?.status === 'PENDING', r.json?.error);

/* ---------- req 2: automated approval path ---------- */
let d = (await admin(`/benefits/loans/${L1.id}`)).data;
ok('approval path LINE_MANAGER > HR > FINANCE created', d?.approvals?.map(a => `${a.role}:${a.status}`).join(',') === 'LINE_MANAGER:PENDING,HR:WAITING,FINANCE:WAITING', d?.approvals?.map(a => `${a.role}:${a.status}`).join(','));
r = await hr(`/benefits/loans/${L1.id}/actions`, 'POST', { action: 'approve' });
ok('HR cannot approve LINE_MANAGER level (403)', r.status === 403, r.json?.error);
r = await admin(`/benefits/loans/${L1.id}/actions`, 'POST', { action: 'approve', comment: 'LM ok' });
ok('level 1 approved, moves to level 2', r.data?.status === 'PENDING' && r.data?.current_level === 2);
r = await finance(`/benefits/loans/${L1.id}/actions`, 'POST', { action: 'approve' });
ok('FINANCE cannot jump ahead of HR (403)', r.status === 403);
r = await hr(`/benefits/loans/${L1.id}/actions`, 'POST', { action: 'approve', comment: 'HR ok' });
ok('HR approves level 2', r.data?.current_level === 3);
r = await finance(`/benefits/loans/${L1.id}/actions`, 'POST', { action: 'approve', comment: 'Funds ok' });
ok('FINANCE final approval -> APPROVED', r.data?.status === 'APPROVED' && r.data?.approved_at, r.json?.error);
r = await admin(`/benefits/loans/${L1.id}/actions`, 'POST', { action: 'approve' });
ok('cannot approve twice (409)', r.status === 409);

r = await admin('/benefits/loans', 'POST', { employeeId: E2.id, loanType: 'EDU', amount: 4000, installments: 4 });
ok('auto-approve below threshold (EDU < 5000) -> APPROVED immediately', r.data?.status === 'APPROVED', r.json?.error ?? r.data?.status);
const L_EDU = r.data;

/* ---------- reject ---------- */
r = await admin(`/benefits/loans/${L1b.id}/actions`, 'POST', { action: 'reject' });
ok('reject without reason refused', r.status === 400);
r = await admin(`/benefits/loans/${L1b.id}/actions`, 'POST', { action: 'reject', reason: 'Budget' });
ok('reject with reason -> REJECTED', r.data?.status === 'REJECTED');
r = await admin('/benefits/loans', 'POST', { employeeId: E1.id, loanType: 'SAL_ADV', amount: 3000, installments: 3 });
ok('after rejection, same type can be applied again', r.status === 200, r.json?.error);
const L1c = r.data;

/* ---------- disbursement ---------- */
r = await admin(`/benefits/loans/${L1c.id}/actions`, 'POST', { action: 'disburse', mode: 'BANK' });
ok('cannot disburse a PENDING loan (409)', r.status === 409);
r = await admin(`/benefits/loans/${L1.id}/actions`, 'POST', { action: 'disburse', mode: 'BANK', reference: 'TRX-001', date: '2026-10-25' });
ok('disburse approved loan -> DISBURSED', r.data?.status === 'DISBURSED' && r.data?.disbursement_ref === 'TRX-001', r.json?.error);

/* ---------- req 7: schedule modify ---------- */
r = await admin(`/benefits/loans/${L1.id}/actions`, 'POST', { action: 'modify-schedule', reason: 'Eid holiday', changes: [{ installmentNo: 2, action: 'SKIP' }] });
let sched = r.data?.schedule ?? [];
ok('skip installment #2 -> SKIPPED and a 13th installment appended', sched.find(s => s.installment_no === 2)?.status === 'SKIPPED' && sched.length === 13 && sched[12].due_date === '2027-11-01', r.json?.error ?? `${sched.length} ${sched[12]?.due_date}`);
r = await admin(`/benefits/loans/${L1.id}/actions`, 'POST', { action: 'modify-schedule', changes: [{ installmentNo: 3, action: 'CHANGE_AMOUNT', amount: 1500 }] });
sched = r.data?.schedule ?? [];
const totalDue = sched.filter(s => s.status === 'DUE').reduce((a, s) => a + s.amount, 0);
ok('change amount #3 to 1500; total payable unchanged (12600)', sched.find(s => s.installment_no === 3)?.amount === 1500 && near(totalDue, 12600), String(totalDue));
r = await admin(`/benefits/loans/${L1.id}/actions`, 'POST', { action: 'modify-schedule', changes: [{ installmentNo: 4, action: 'CHANGE_DATE', dueDate: '2027-02-15' }] });
ok('change due date of #4', (r.data?.schedule ?? []).find(s => s.installment_no === 4)?.due_date === '2027-02-15');

/* ---------- req 5: repayment (manual) ---------- */
r = await admin(`/benefits/loans/${L1.id}/actions`, 'POST', { action: 'repay', amount: 1050, method: 'CASH', reference: 'RCPT-1' });
ok('manual repayment 1050 -> outstanding 11550', near(r.data?.loan?.outstanding, 11550) && near(r.data?.applied, 1050), JSON.stringify(r.data?.loan?.outstanding));
d = (await admin(`/benefits/loans/${L1.id}`)).data;
ok('installment #1 marked PAID', d.schedule.find(s => s.installment_no === 1)?.status === 'PAID');

/* ---------- payroll integration (repayment via salary) ---------- */
r = await admin('/hr/payroll', 'POST', { month: 1, year: 2027 });
const prs = await admin('/hr/payroll?month=1&year=2027');
const pr = (Array.isArray(prs.json) ? prs.json : prs.json?.records ?? prs.json?.data ?? []).find(p => p.employeeId === E1.id);
ok('payroll Jan-2027 includes benefit EMI in loan deduction', pr && Number(pr.loanDeduction) >= 1500, `loanDeduction=${pr?.loanDeduction}`);
if (pr) {
  await admin(`/hr/payroll/${pr.id}`, 'PUT', { status: 'APPROVED' });
  await admin(`/hr/payroll/${pr.id}`, 'PUT', { status: 'PAID' });
  d = (await admin(`/benefits/loans/${L1.id}`)).data;
  ok('marking salary PAID posts PAYROLL repayment', d.payments.some(p => p.method === 'PAYROLL' && p.payroll_id === pr.id), d.payments.map(p => p.method).join(','));
  const before = d.loan.outstanding;
  await admin(`/hr/payroll/${pr.id}`, 'PUT', { status: 'PAID' });
  d = (await admin(`/benefits/loans/${L1.id}`)).data;
  ok('posting is idempotent (no double deduction)', near(d.loan.outstanding, before));
}

/* ---------- req 5: reschedule ---------- */
const outBefore = d.loan.outstanding;
r = await admin(`/benefits/loans/${L1.id}/actions`, 'POST', { action: 'reschedule', installments: 6, firstDueDate: '2027-03-01', reason: 'Hardship' });
d = (await admin(`/benefits/loans/${L1.id}`)).data;
const dueLines = d.schedule.filter(s => s.status === 'DUE');
ok('reschedule: 6 new DUE installments from 2027-03-01, version 2', r.status === 200 && dueLines.length === 6 && dueLines[0].due_date === '2027-03-01' && dueLines.every(s => s.version === 2), r.json?.error ?? `${dueLines.length}`);
ok('reschedule: outstanding equals new schedule total', near(d.loan.outstanding, dueLines.reduce((a, s) => a + s.amount, 0)), `${d.loan.outstanding}`);
ok('reschedule count incremented', d.loan.reschedule_count === 1);
ok('outstanding not increased beyond remaining principal + interest', d.loan.outstanding <= outBefore + 0.01, `${outBefore} -> ${d.loan.outstanding}`);

/* ---------- req 4: automatic settlement at zero balance ---------- */
r = await admin(`/benefits/loans/${L1.id}/actions`, 'POST', { action: 'repay', amount: d.loan.outstanding + 500, method: 'BANK', reference: 'FULL' });
ok('overpayment capped; refund reported', near(r.data?.refundDue, 500), String(r.data?.refundDue));
ok('outstanding zero -> loan auto SETTLED', r.data?.loan?.status === 'SETTLED' && r.data?.loan?.outstanding === 0 && r.data?.loan?.settled_at, r.data?.loan?.status);
d = (await admin(`/benefits/loans/${L1.id}`)).data;
ok('no DUE installments remain after settlement', !d.schedule.some(s => s.status === 'DUE'));
r = await admin(`/benefits/loans/${L1.id}/actions`, 'POST', { action: 'repay', amount: 10 });
ok('cannot repay a settled loan', r.status === 409);

/* ---------- req 11 again: after settlement, a new loan of same type is allowed ---------- */
r = await admin('/benefits/loans', 'POST', { employeeId: E1.id, loanType: 'PERSONAL', amount: 6000, installments: 6 });
ok('after settlement, new PERSONAL loan allowed', r.status === 200, r.json?.error);
const L1new = r.data;

/* ---------- req 9: cancellation ---------- */
r = await admin(`/benefits/loans/${L1new.id}/actions`, 'POST', { action: 'cancel' });
ok('cancel requires reason', r.status === 400);
r = await admin(`/benefits/loans/${L1new.id}/actions`, 'POST', { action: 'cancel', reason: 'Employee withdrew' });
ok('cancel pending loan -> CANCELLED, approvals closed', r.data?.status === 'CANCELLED');
d = (await admin(`/benefits/loans/${L1new.id}`)).data;
ok('cancelled loan has no open approval steps or DUE lines', !d.approvals.some(a => ['PENDING', 'WAITING'].includes(a.status)) && !d.schedule.some(s => s.status === 'DUE'));
r = await admin(`/benefits/loans/${L1new.id}/actions`, 'POST', { action: 'approve' });
ok('cannot approve a cancelled loan', r.status === 409);
await admin(`/benefits/loans/${L_EDU.id}/actions`, 'POST', { action: 'disburse', mode: 'CASH' });
await admin(`/benefits/loans/${L_EDU.id}/actions`, 'POST', { action: 'repay', amount: 100 });
r = await admin(`/benefits/loans/${L_EDU.id}/actions`, 'POST', { action: 'cancel', reason: 'x' });
ok('cannot cancel a loan with repayments (409)', r.status === 409, r.json?.error);

/* ---------- req 10: bulk approval ---------- */
const bulk = [];
for (const e of [E3, E4, E5]) {
  const a = await admin('/benefits/loans', 'POST', { employeeId: e.id, loanType: 'SAL_ADV', amount: 2000, installments: 2 });
  if (a.data) bulk.push(a.data.id);
}
r = await admin('/benefits/loans/bulk-approve', 'POST', { loanIds: [...bulk, 'does-not-exist'], comment: 'Monthly batch' });
ok('bulk approve: 3 advanced, 1 failed (unknown id)', r.data?.approved === 3 && r.data?.failed === 1, JSON.stringify({ a: r.data?.approved, f: r.data?.failed }));
r = await admin('/benefits/loans/bulk-approve', 'POST', { loanIds: bulk });
ok('second bulk pass completes 2-level path -> APPROVED', r.data?.results?.every(x => x.status === 'APPROVED'), JSON.stringify(r.data?.results?.map(x => x.status)));

/* ---------- req 6: upload by loan type ---------- */
const csv = [
  'employeeEmail,loanType,amount,installments,firstDueDate,purpose,status,alreadyPaid',
  `${E6.email},VEHICLE,60000,24,2026-06-01,Car,DISBURSED,15000`,
  `${E5.email},PERSONAL,8000,8,,Wedding,APPLY,`,
  `nobody@nowhere.test,PERSONAL,8000,8,,x,APPLY,`,
  `${E5.email},NOPE,1000,2,,x,APPLY,`,
].join('\n');
r = await admin('/benefits/loans/upload', 'POST', { csv, dryRun: true });
ok('upload dry-run: 2 ok, 2 failed, nothing saved', r.data?.ok === 2 && r.data?.failed === 2 && r.data?.dryRun === true, JSON.stringify(r.data?.byType));
ok('upload summary categorised by loan type', r.data?.byType?.VEHICLE?.ok === 1 && r.data?.byType?.PERSONAL?.rows === 2, JSON.stringify(r.data?.byType));
r = await cashier('/benefits/loans/upload', 'POST', { csv, dryRun: true });
ok('non-admin cannot upload', r.status === 403);
r = await admin('/benefits/loans/upload', 'POST', { csv, dryRun: false });
ok('upload commit: 2 loans created', r.data?.ok === 2, JSON.stringify(r.data?.results?.filter(x => !x.ok).map(x => x.error)));
const migrated = (await admin(`/benefits/loans?employeeId=${E6.id}&loanType=VEHICLE`)).data?.[0];
ok('migrated running loan: DISBURSED with opening repayments applied', migrated?.status === 'DISBURSED' && near(migrated?.paid_amount, 15000) && migrated?.source === 'UPLOAD', `${migrated?.status} paid=${migrated?.paid_amount}`);

/* ---------- PF fund + PF loan ---------- */
r = await admin('/benefits/pf', 'PUT', { employee_rate: 10, employer_rate: 10, interest_rate: 5 });
ok('PF settings saved', r.status === 200 && r.data?.employer_rate === 10);
r = await admin('/benefits/pf', 'POST', { action: 'transaction', employeeId: E3.id, type: 'OPENING', amount: 50000, reference: 'Opening' });
ok('PF opening balance posted', near(r.data?.balance, 50000), JSON.stringify(r.data));
r = await admin('/benefits/pf', 'POST', { action: 'post-contributions', period: '2026-10' });
ok('monthly PF contributions posted', r.status === 200 && r.data?.total > 0, JSON.stringify(r.data));
r = await admin('/benefits/pf', 'POST', { action: 'post-contributions', period: '2026-10' });
ok('PF contributions idempotent per period (409)', r.status === 409);
const pfBal = (await admin(`/benefits/pf?employeeId=${E3.id}`)).data?.balance;
ok('PF balance = opening + 20% of basic', near(pfBal, 50000 + E3.basic_salary * 0.2), `${pfBal}`);
r = await admin('/benefits/loans', 'POST', { employeeId: E3.id, loanType: 'PF_LOAN', amount: pfBal, installments: 12 });
ok('PF loan above 80% of PF balance rejected', r.status === 422 && /PF balance/.test(r.json?.error), r.json?.error);
r = await admin('/benefits/loans', 'POST', { employeeId: E3.id, loanType: 'PF_LOAN', amount: 30000, installments: 12 });
const LPF = r.data;
ok('PF loan within limit applied', r.status === 200, r.json?.error);
await admin('/benefits/loans/bulk-approve', 'POST', { loanIds: [LPF.id] });
await admin('/benefits/loans/bulk-approve', 'POST', { loanIds: [LPF.id] });
r = await admin(`/benefits/loans/${LPF.id}/actions`, 'POST', { action: 'disburse', mode: 'BANK' });
ok('PF loan disbursed', r.data?.status === 'DISBURSED', r.json?.error);
const pfAfter = (await admin(`/benefits/pf?employeeId=${E3.id}`)).data?.balance;
ok('PF balance reduced by PF loan', near(pfAfter, pfBal - 30000), `${pfBal} -> ${pfAfter}`);
await admin(`/benefits/loans/${LPF.id}/actions`, 'POST', { action: 'repay', amount: 2575, method: 'PAYROLL' });
const pfAfterRepay = (await admin(`/benefits/pf?employeeId=${E3.id}`)).data?.balance;
ok('PF loan repayment credited back to PF', near(pfAfterRepay, pfAfter + 2575), `${pfAfterRepay}`);

/* ---------- req 8: notifications ---------- */
r = await admin(`/benefits/notifications?loanId=${L1.id}`);
const types8 = new Set((r.data ?? []).map(n => n.type));
ok('notifications: submitted, calculated, approved, disbursed, rescheduled, schedule-modified, settled', ['LOAN_SUBMITTED', 'LOAN_CALCULATED', 'LOAN_APPROVED', 'LOAN_DISBURSED', 'LOAN_RESCHEDULED', 'SCHEDULE_MODIFIED', 'LOAN_SETTLED'].every(t => types8.has(t)), [...types8].join(','));
r = await admin(`/benefits/notifications?loanId=${L1new.id}`);
ok('cancellation notification sent', (r.data ?? []).some(n => n.type === 'LOAN_CANCELLED'));
r = await admin(`/benefits/notifications?loanId=${L1b.id}`);
ok('rejection notification sent', (r.data ?? []).some(n => n.type === 'LOAN_REJECTED'));
ok('email channel used when employee has email (SMTP off -> SKIPPED)', (r.data ?? []).every(n => n.channel === 'EMAIL' && ['SKIPPED', 'QUEUED', 'SENT', 'FAILED'].includes(n.email_status)), (r.data ?? []).map(n => n.email_status).join(','));
r = await admin('/benefits/notifications', 'POST', { ids: 'ALL' });
const unread = (await admin('/benefits/notifications?unread=1')).data ?? [];
ok('mark all read', r.status === 200 && unread.length === 0);

/* ---------- reports ---------- */
r = await admin('/benefits/reports/approval-schedule');
ok('Report 1: approval & schedule has rows, approval trail and schedules', r.data?.rows?.length >= 8 && r.data.rows.some(x => /LINE_MANAGER:APPROVED/.test(x.approval_trail)) && Object.keys(r.data.sections?.schedules ?? {}).length > 0, `${r.data?.rows?.length}`);
r = await admin('/benefits/reports/approval-schedule?status=APPROVED&loanType=SAL_ADV');
ok('Report 1 filters (status + type)', r.data?.rows?.length >= 3 && r.data.rows.every(x => x.status === 'APPROVED' && x.loan_type === 'Salary Advance'), `${r.data?.rows?.length}`);
r = await admin('/benefits/reports/disbursement');
ok('Report 2: disbursement includes disbursed loans with totals by type', r.data?.rows?.length >= 4 && r.data.totals.disbursed_amount > 0 && r.data.sections?.byType?.['Vehicle Loan'], JSON.stringify(r.data?.totals));
r = await admin('/benefits/reports/employee-status');
const e1row = r.data?.rows?.find(x => x.employee_id === E1.id);
ok('Report 3: employee-wise status (E1: settled 1, rejected/cancelled counted)', e1row && e1row.settled === 1 && e1row.closed_other >= 2, JSON.stringify(e1row && { s: e1row.settled, c: e1row.closed_other, o: e1row.outstanding }));
r = await admin('/benefits/reports/pf-status');
const pfRow = r.data?.rows?.find(x => x.employee_id === E3.id);
ok('Report 4: PF fund & PF loan status for E3', pfRow && near(pfRow.opening, 50000) && pfRow.pf_loan_status === 'DISBURSED' && near(pfRow.available_balance, pfAfterRepay), JSON.stringify(pfRow && { f: pfRow.total_fund, a: pfRow.available_balance, o: pfRow.pf_loan_outstanding }));
r = await admin('/benefits/reports/disbursement?format=csv');
ok('CSV export works', r.status === 200 && r.text.includes('Loan No') && r.text.split('\n').length >= 5);
r = await admin('/benefits/reports/nope');
ok('unknown report 404', r.status === 404);

/* ---------- security / module ---------- */
r = await fetch(BASE + '/api/v1/benefits/loans');
ok('unauthenticated -> 401', r.status === 401);
const otherTenant = mk(await new SignJWT({ userId: 'x', role: 'TENANT_ADMIN', email: 'o@x', tenantId: '336eaf82-a524-4b0a-9326-7197b1e5459e' }).setProtectedHeader({ alg: 'HS256' }).setIssuedAt().setExpirationTime('10m').sign(secret));
r = await otherTenant(`/benefits/loans/${L1.id}`);
ok('other tenant cannot read this tenant loan (404)', r.status === 404);
r = await admin('/settings/modules');
ok('benefits module listed and enabled by default', r.json?.enabledModules?.includes('benefits'), r.json?.enabledModules?.join(','));
r = await admin('/settings/modules', 'PUT', { enabledModules: ['sales', 'inventory', 'procurement', 'accounting', 'hr'] });
await new Promise(res => setTimeout(res, 300));
r = await admin('/benefits/loans');
ok('benefits APIs blocked when module disabled', r.status === 403 && r.json?.code === 'MODULE_DISABLED');
await admin('/settings/modules', 'PUT', { enabledModules: ['sales', 'inventory', 'procurement', 'accounting', 'hr', 'benefits'] });
await new Promise(res => setTimeout(res, 300));
r = await admin('/benefits/loans');
ok('benefits back after re-enable, data intact', r.status === 200 && r.data.length >= 10, `${r.data?.length}`);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
