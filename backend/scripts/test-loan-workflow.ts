/**
 * End-to-end check of the loan approval workflow (Settings > HR > Loan Approval Workflow)
 * against the real PostgreSQL database. Creates throwaway users/employees in the demo tenant,
 * runs apply -> line manager -> HR approval and a rejection, asserts statuses, audit and
 * notifications, verifies the legacy loan-type path when the workflow is off, then cleans up.
 * Run: npm run test:loan-workflow
 */
import 'dotenv/config';
import { randomUUID } from 'crypto';
import { pgPool } from '../src/lib/db';
import { saveLoanSettings, getLoanSettings } from '../src/lib/hr/loan-workflow';
import { apply, approve, reject, listLoanTypes, ensureDefaultLoanTypes } from '../src/lib/benefits/loans';
import { ensureBenefitsSchema } from '../src/lib/benefits/schema';
import { ensureLeaveWorkflowSchema } from '../src/lib/hr/leave-schema';

let failures = 0;
const check = (ok: unknown, msg: string) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`); if (!ok) failures++; };
async function expectError(p: Promise<unknown>, msg: string) {
  try { await p; check(false, msg); } catch (e) { check(true, `${msg} -> "${(e as Error).message}"`); }
}

async function main() {
  const q = (t: string, v: unknown[] = []) => pgPool.query(t, v);
  await ensureBenefitsSchema(pgPool);
  await ensureLeaveWorkflowSchema(pgPool);
  const admin = (await q(`SELECT id, email, tenant_id FROM users WHERE email = 'owner@demo-client.com'`)).rows[0];
  if (!admin) throw new Error('Run npm run db:seed first.');
  const tenant = admin.tenant_id as string;
  await ensureDefaultLoanTypes(tenant);
  const type = (await listLoanTypes(tenant)).find(t => t.code === 'SAL_ADV')!;
  const before = await getLoanSettings(tenant);

  const tag = 'lnwf-' + Date.now();
  const mgrUser = randomUUID(), staffUser = randomUUID();
  const mgrEmp = randomUUID(), staffEmp = randomUUID(), staff2 = randomUUID();
  const loanIds: string[] = [];
  const longAgo = new Date(Date.now() - 3 * 365 * 86400000).toISOString().slice(0, 10);
  try {
    await q(`INSERT INTO users (id, tenant_id, email, password_hash, role) VALUES ($1,$2,$3,'x','TENANT_USER'), ($4,$2,$5,'x','TENANT_USER')`,
      [mgrUser, tenant, `${tag}-mgr@example.com`, staffUser, `${tag}-staff@example.com`]);
    await q(`INSERT INTO employees (id, tenant_id, user_id, first_name, last_name, email, status, basic_salary, joining_date) VALUES ($1,$2,$3,'Rahim','Manager',$4,'ACTIVE',10000,$5)`,
      [mgrEmp, tenant, mgrUser, `${tag}-mgr@example.com`, longAgo]);
    await q(`INSERT INTO employees (id, tenant_id, user_id, first_name, last_name, email, manager_id, status, basic_salary, joining_date) VALUES ($1,$2,$3,'Karim','Staff',$4,$5,'ACTIVE',10000,$6)`,
      [staffEmp, tenant, staffUser, `${tag}-staff@example.com`, mgrEmp, longAgo]);
    await q(`INSERT INTO employees (id, tenant_id, first_name, last_name, email, manager_id, status, basic_salary, joining_date) VALUES ($1,$2,'Salim','Staff',$3,$4,'ACTIVE',10000,$5)`,
      [staff2, tenant, `${tag}-staff2@example.com`, mgrEmp, longAgo]);

    const adminA = { tenantId: tenant, userId: admin.id, email: admin.email, role: 'TENANT_ADMIN' };
    const mgrA = { tenantId: tenant, userId: mgrUser, email: `${tag}-mgr@example.com`, role: 'TENANT_USER' };
    const staffA = { tenantId: tenant, userId: staffUser, email: `${tag}-staff@example.com`, role: 'TENANT_USER' };

    await expectError(saveLoanSettings(staffA, before), 'non-admin cannot change loan workflow');
    await expectError(saveLoanSettings(adminA, { enabled: true, steps: [] }), 'enabled workflow needs at least one level');
    await saveLoanSettings(adminA, {
      enabled: true,
      steps: [{ label: 'Line Manager', approverType: 'LINE_MANAGER' }, { label: 'HR', approverType: 'ROLE', role: 'TENANT_ADMIN' }],
      notifyApplicant: true, notifyApproversOnFinal: true, notifyEmployeeIds: [], notifyEmails: ['payroll@example.com'],
    });
    check((await getLoanSettings(tenant)).enabled, 'loan workflow saved and enabled');

    const notes = async (id: string) => (await q(`SELECT employee_id, type FROM benefit_notifications WHERE loan_id = $1`, [id])).rows as Array<{ employee_id: string | null; type: string }>;
    const levels = async (id: string) => (await q(`SELECT level, role, status, step_config, comment FROM benefit_loan_approvals WHERE loan_id = $1 ORDER BY level`, [id])).rows;
    const status = async (id: string) => (await q(`SELECT status FROM benefit_loans WHERE id = $1`, [id])).rows[0].status;

    // Approval path
    const L1 = (await apply(adminA, { employeeId: staffEmp, loanType: type.id, amount: 5000, installments: 2 })).id;
    loanIds.push(L1);
    const lv = await levels(L1);
    check(lv.length === 2 && lv[0].role === 'Line Manager' && lv[1].role === 'HR' && !!lv[0].step_config, 'loan levels come from the workflow (not loan type path)');
    check((await notes(L1)).some(n => n.employee_id === mgrEmp && n.type === 'LOAN_APPROVAL_REQUIRED'), 'line manager notified on application');
    await expectError(approve(staffA, L1), 'applicant cannot approve own loan');
    await approve(mgrA, L1, 'ok');
    check((await levels(L1))[0].status === 'APPROVED' && (await status(L1)) === 'PENDING', 'level 1 approved by line manager, still pending');
    check((await notes(L1)).some(n => n.employee_id === staffEmp && n.type === 'LOAN_STEP_APPROVED'), 'applicant told level 1 approved');
    await expectError(approve(mgrA, L1), 'line manager cannot approve HR level');
    await approve(adminA, L1, 'final');
    check((await status(L1)) === 'APPROVED', 'loan APPROVED after final level');
    const n1 = await notes(L1);
    check(n1.some(n => n.type === 'LOAN_APPROVED' && n.employee_id === staffEmp), 'applicant told approval');
    check(n1.some(n => n.type === 'LOAN_APPROVED' && n.employee_id === mgrEmp), 'line manager told final approval');
    check((await q(`SELECT count(*)::int c FROM benefit_notifications WHERE loan_id = $1 AND type = 'LOAN_APPROVED' AND employee_id IS NULL`, [L1])).rows[0].c >= 1, 'extra email told final approval');

    // Admin override on line-manager level is audited; rejection needs a reason
    const L2 = (await apply(adminA, { employeeId: staff2, loanType: type.id, amount: 4000, installments: 2 })).id;
    loanIds.push(L2);
    await expectError(reject(adminA, L2, ''), 'reject without reason refused');
    await reject(adminA, L2, 'Budget freeze');
    check((await status(L2)) === 'REJECTED', 'loan REJECTED');
    check(String((await levels(L2))[0].comment).includes('admin override'), 'admin override recorded in audit');

    // Workflow off -> legacy loan type path
    await saveLoanSettings(adminA, { ...(await getLoanSettings(tenant)), enabled: false });
    const L3 = (await apply(adminA, { employeeId: staff2, loanType: type.id, amount: 3000, installments: 2 })).id;
    loanIds.push(L3);
    const lv3 = await levels(L3);
    check(lv3.length > 0 && !lv3[0].step_config && lv3[0].role === JSON.parse(type.approval_path)[0], 'workflow off uses loan type approval path');
  } finally {
    for (const id of loanIds) {
      for (const t of ['benefit_notifications', 'benefit_loan_approvals', 'benefit_loan_schedule', 'benefit_loan_events', 'benefit_loan_payments']) await q(`DELETE FROM ${t} WHERE loan_id = $1`, [id]);
      await q(`DELETE FROM benefit_loans WHERE id = $1`, [id]);
    }
    await q(`DELETE FROM employees WHERE id = ANY($1)`, [[mgrEmp, staffEmp, staff2]]);
    await q(`DELETE FROM users WHERE id = ANY($1)`, [[mgrUser, staffUser]]);
    await pgPool.query(`INSERT INTO loan_workflow_settings (tenant_id, config, updated_at) VALUES ($1,$2,now()::text)
      ON CONFLICT (tenant_id) DO UPDATE SET config = excluded.config`, [tenant, JSON.stringify(before)]);
  }
  await pgPool.end();
  console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
  process.exit(failures ? 1 : 0);
}
main().catch(e => { console.error(e); process.exit(1); });
