/**
 * End-to-end check of the leave approval workflow against the real PostgreSQL database.
 * Creates throwaway employees/users in the demo tenant, runs submit -> manager approve ->
 * HR approve and a rejection path, asserts statuses + notifications, then cleans up.
 * Run: npx tsx scripts/test-leave-workflow.ts
 */
import 'dotenv/config';
import { randomUUID } from 'crypto';
import { pgPool } from '../src/lib/db';
import { saveSettings, onLeaveSubmitted, decide, getWorkflowState, DEFAULT_SETTINGS } from '../src/lib/hr/leave-workflow';

let failures = 0;
const check = (ok: unknown, msg: string) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`); if (!ok) failures++; };
async function expectError(p: Promise<unknown>, msg: string) {
  try { await p; check(false, msg); } catch (e) { check(true, `${msg} -> "${(e as Error).message}"`); }
}

async function main() {
  const q = (t: string, v: unknown[] = []) => pgPool.query(t, v);
  const tenant = (await q(`SELECT tenant_id FROM users WHERE email = 'owner@demo-client.com'`)).rows[0]?.tenant_id as string;
  if (!tenant) throw new Error('Run npm run db:seed first (owner@demo-client.com missing).');
  const admin = (await q(`SELECT id, email FROM users WHERE email = 'owner@demo-client.com'`)).rows[0];

  const tag = 'lwtest-' + Date.now();
  const mgrUser = randomUUID(), staffUser = randomUUID();
  const mgrEmp = randomUUID(), staffEmp = randomUUID();
  const leaveIds: string[] = [];
  try {
    await q(`INSERT INTO users (id, tenant_id, email, password_hash, role) VALUES ($1,$2,$3,'x','TENANT_USER'), ($4,$2,$5,'x','TENANT_USER')`,
      [mgrUser, tenant, `${tag}-mgr@example.com`, staffUser, `${tag}-staff@example.com`]);
    await q(`INSERT INTO employees (id, tenant_id, user_id, first_name, last_name, email) VALUES ($1,$2,$3,'Rahim','Manager',$4)`,
      [mgrEmp, tenant, mgrUser, `${tag}-mgr@example.com`]);
    await q(`INSERT INTO employees (id, tenant_id, user_id, first_name, last_name, email, manager_id) VALUES ($1,$2,$3,'Karim','Staff',$4,$5)`,
      [staffEmp, tenant, staffUser, `${tag}-staff@example.com`, mgrEmp]);

    const adminActor = { tenantId: tenant, userId: admin.id, email: admin.email, role: 'TENANT_ADMIN' };
    const mgrActor = { tenantId: tenant, userId: mgrUser, email: `${tag}-mgr@example.com`, role: 'TENANT_USER' };
    const staffActor = { tenantId: tenant, userId: staffUser, email: `${tag}-staff@example.com`, role: 'TENANT_USER' };

    await expectError(saveSettings(staffActor, DEFAULT_SETTINGS), 'non-admin cannot change workflow');
    await saveSettings(adminActor, { ...DEFAULT_SETTINGS, notifyEmails: [`${tag}-payroll@example.com`] });

    const newLeave = async () => {
      const id = randomUUID();
      await q(`INSERT INTO leave_requests (id, tenant_id, employee_id, leave_type, start_date, end_date, duration_days, status, reason)
        VALUES ($1,$2,$3,'Annual', NOW(), NOW() + interval '2 days', 3, 'PENDING', 'family')`, [id, tenant, staffEmp]);
      leaveIds.push(id);
      await onLeaveSubmitted(tenant, id);
      return id;
    };
    const notes = async (id: string) => (await q(`SELECT employee_id, type, title FROM benefit_notifications WHERE loan_id = $1 ORDER BY created_at`, [id])).rows;
    const status = async (id: string) => (await q(`SELECT status FROM leave_requests WHERE id = $1`, [id])).rows[0].status;

    // --- happy path: manager -> HR
    const L1 = await newLeave();
    let n = await notes(L1);
    check(n.some(x => x.employee_id === mgrEmp && x.type === 'LEAVE_APPROVAL_REQUIRED'), 'manager notified on submission');
    check(n.some(x => x.employee_id === staffEmp && x.type === 'LEAVE_SUBMITTED'), 'applicant notified on submission');

    let wf = await getWorkflowState(tenant, L1, staffActor);
    check(!wf.canDecide, 'applicant cannot decide own leave');
    await expectError(decide(staffActor, L1, 'APPROVE'), 'applicant approve is refused');
    wf = await getWorkflowState(tenant, L1, mgrActor);
    check(wf.canDecide && !wf.isAdminOverride, 'line manager can decide level 1');

    await decide(mgrActor, L1, 'APPROVE', 'ok');
    check((await status(L1)) === 'MANAGER_APPROVED', 'status MANAGER_APPROVED after level 1');
    await expectError(decide(mgrActor, L1, 'APPROVE'), 'manager cannot approve HR level');
    n = await notes(L1);
    check(n.some(x => x.type === 'LEAVE_STEP_APPROVED' && x.employee_id === staffEmp), 'applicant told level 1 approved');

    await decide(adminActor, L1, 'APPROVE');
    check((await status(L1)) === 'APPROVED', 'status APPROVED after final level');
    n = await notes(L1);
    check(n.some(x => x.type === 'LEAVE_APPROVED' && x.employee_id === staffEmp), 'applicant told final approval');
    check(n.some(x => x.type === 'LEAVE_APPROVED' && x.employee_id === mgrEmp), 'manager told final approval');
    const extra = (await q(`SELECT 1 FROM benefit_notifications WHERE loan_id = $1 AND employee_id IS NULL AND type = 'LEAVE_APPROVED'`, [L1])).rowCount;
    check((extra ?? 0) >= 1, 'extra email recipient / role users told final approval');
    await expectError(decide(adminActor, L1, 'REJECT', 'late'), 'cannot decide a finished request');
    check((await q(`SELECT count(*)::int c FROM leave_approvals WHERE leave_id = $1`, [L1])).rows[0].c === 2, 'two audit rows recorded');

    // --- rejection path
    const L2 = await newLeave();
    await expectError(decide(mgrActor, L2, 'REJECT'), 'reject needs a reason');
    await decide(mgrActor, L2, 'REJECT', 'busy season');
    check((await status(L2)) === 'REJECTED', 'status REJECTED after rejection');
    check((await notes(L2)).some(x => x.type === 'LEAVE_REJECTED' && x.employee_id === staffEmp), 'applicant told rejection');

    // --- admin override at level 1
    const L3 = await newLeave();
    wf = await getWorkflowState(tenant, L3, adminActor);
    check(wf.canDecide && wf.isAdminOverride, 'admin sees override at manager level');
    await decide(adminActor, L3, 'APPROVE');
    const lbl = (await q(`SELECT step_label FROM leave_approvals WHERE leave_id = $1`, [L3])).rows[0].step_label;
    check(String(lbl).includes('override'), 'override recorded in audit');
  } finally {
    if (leaveIds.length) {
      await q(`DELETE FROM benefit_notifications WHERE loan_id = ANY($1)`, [leaveIds]);
      await q(`DELETE FROM leave_approvals WHERE leave_id = ANY($1)`, [leaveIds]);
      await q(`DELETE FROM leave_requests WHERE id = ANY($1)`, [leaveIds]);
    }
    await q(`DELETE FROM employees WHERE id = ANY($1)`, [[staffEmp, mgrEmp]]);
    await q(`DELETE FROM users WHERE id = ANY($1)`, [[mgrUser, staffUser]]);
    await q(`DELETE FROM leave_workflow_settings WHERE tenant_id = $1`, [tenant]);
    await pgPool.end();
  }
  console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
  process.exit(failures ? 1 : 0);
}

main().catch(e => { console.error(e); process.exit(1); });
