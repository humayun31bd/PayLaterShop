/**
 * End-to-end check of the voucher approval workflow (Settings > Accounting > Voucher Approval Workflow)
 * against the real PostgreSQL database. Uses throwaway users/employees in the demo tenant:
 * maker creates a voucher -> held as DRAFT/PENDING -> line manager -> admin -> POSTED.
 * Also checks self-approval block, wrong-level block, rejection, system postings bypass,
 * workflow-off direct posting, then restores settings and cleans up.
 * Run: npm run test:voucher-workflow
 */
import 'dotenv/config';
import { randomUUID } from 'crypto';
import { pgPool } from '../src/lib/db';
import {
  ensureVoucherWorkflowSchema, getVoucherSettings, saveVoucherSettings, intakeStatus,
  onVoucherCreated, decideVoucher, submitForApproval, getVoucherWorkflowState,
} from '../src/lib/accounting/voucher-workflow';
import { ensureLeaveWorkflowSchema } from '../src/lib/hr/leave-schema';

let failures = 0;
const check = (ok: unknown, msg: string) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`); if (!ok) failures++; };
async function expectError(p: Promise<unknown>, msg: string) {
  try { await p; check(false, msg); } catch (e) { check(true, `${msg} -> "${(e as Error).message}"`); }
}

async function main() {
  const q = (t: string, v: unknown[] = []) => pgPool.query(t, v);
  await ensureLeaveWorkflowSchema(pgPool);
  await ensureVoucherWorkflowSchema();
  const admin = (await q(`SELECT id, email, tenant_id FROM users WHERE email = 'owner@demo-client.com'`)).rows[0];
  if (!admin) throw new Error('Run npm run db:seed first.');
  const tenant = admin.tenant_id as string;
  const before = await getVoucherSettings(tenant);

  const tag = 'vwf-' + Date.now();
  const mgrUser = randomUUID(), makerUser = randomUUID();
  const mgrEmp = randomUUID(), makerEmp = randomUUID();
  const entryIds: string[] = [];
  const adminA = { tenantId: tenant, userId: admin.id, email: admin.email, role: 'TENANT_ADMIN' };
  const mgrA = { tenantId: tenant, userId: mgrUser, email: `${tag}-mgr@example.com`, role: 'TENANT_USER' };
  const makerA = { tenantId: tenant, userId: makerUser, email: `${tag}-maker@example.com`, role: 'TENANT_USER' };

  const status = async (id: string) => (await q(`SELECT status, approval_status, created_by FROM journal_entries WHERE id = $1`, [id])).rows[0];
  /** Mirrors POST /api/v1/accounting/journal-entries: intake -> insert -> onVoucherCreated. */
  const create = async (actor: typeof adminA, requested: string, referenceType: string | null) => {
    const intake = await intakeStatus(tenant, requested, referenceType);
    const id = randomUUID();
    entryIds.push(id);
    await q(`INSERT INTO journal_entries (id, tenant_id, entry_number, entry_date, description, reference_type, status) VALUES ($1,$2,$3,NOW(),$4,$5,$6)`,
      [id, tenant, `${tag}-${entryIds.length}`, 'Workflow test voucher', referenceType, intake.status]);
    await onVoucherCreated(actor, id, intake.routed);
    return { id, intake };
  };

  try {
    await q(`INSERT INTO users (id, tenant_id, email, password_hash, role) VALUES ($1,$2,$3,'x','TENANT_USER'), ($4,$2,$5,'x','TENANT_USER')`,
      [mgrUser, tenant, mgrA.email, makerUser, makerA.email]);
    await q(`INSERT INTO employees (id, tenant_id, user_id, first_name, last_name, email, status, basic_salary) VALUES ($1,$2,$3,'Accounts','Manager',$4,'ACTIVE',10000)`,
      [mgrEmp, tenant, mgrUser, mgrA.email]);
    await q(`INSERT INTO employees (id, tenant_id, user_id, first_name, last_name, email, manager_id, status, basic_salary) VALUES ($1,$2,$3,'Voucher','Maker',$4,$5,'ACTIVE',10000)`,
      [makerEmp, tenant, makerUser, makerA.email, mgrEmp]);

    // Settings
    await expectError(saveVoucherSettings(makerA, before), 'non-admin cannot change voucher workflow');
    await saveVoucherSettings(adminA, {
      enabled: true,
      steps: [{ label: 'Accounts Manager', approverType: 'LINE_MANAGER' }, { label: 'Finance Head', approverType: 'ROLE', role: 'TENANT_ADMIN' }],
      notifyApplicant: true, notifyApproversOnFinal: true, notifyEmployeeIds: [], notifyEmails: [],
    });
    check((await getVoucherSettings(tenant)).enabled, 'voucher workflow saved and enabled');

    // Approval path
    const v1 = await create(makerA, 'POSTED', 'MANUAL');
    let s = await status(v1.id);
    check(v1.intake.routed && s.status === 'DRAFT' && s.approval_status === 'PENDING', 'manual voucher asked to post is held as DRAFT / PENDING');
    check(s.created_by === makerUser, 'maker recorded on the voucher');
    await expectError(decideVoucher(makerA, v1.id, 'APPROVE'), 'maker cannot approve own voucher');
    const st = await getVoucherWorkflowState(tenant, v1.id, makerA);
    check(st.isMaker && !st.canDecide, 'workflow state: maker sees no approve button');
    await decideVoucher(mgrA, v1.id, 'APPROVE', 'ok');
    s = await status(v1.id);
    check(s.status === 'DRAFT' && s.approval_status === 'IN_PROGRESS', 'level 1 approved by line manager, not yet posted');
    await expectError(decideVoucher(mgrA, v1.id, 'APPROVE'), 'line manager cannot approve Finance Head level');
    await decideVoucher(adminA, v1.id, 'APPROVE', 'final');
    s = await status(v1.id);
    check(s.status === 'POSTED' && s.approval_status === 'APPROVED', 'voucher POSTED after final level');
    await expectError(decideVoucher(adminA, v1.id, 'APPROVE'), 'posted voucher cannot be decided again');

    // Rejection + resubmit
    const v2 = await create(makerA, 'POSTED', 'MANUAL');
    await expectError(decideVoucher(mgrA, v2.id, 'REJECT'), 'reject needs a reason');
    await decideVoucher(mgrA, v2.id, 'REJECT', 'wrong account');
    s = await status(v2.id);
    check(s.status === 'DRAFT' && s.approval_status === 'REJECTED', 'rejected voucher stays DRAFT, never posts');
    await submitForApproval(makerA, v2.id);
    check((await status(v2.id)).approval_status === 'PENDING', 'maker can resubmit after fixing');

    // Draft save is not routed
    const v3 = await create(makerA, 'DRAFT', 'MANUAL');
    s = await status(v3.id);
    check(!v3.intake.routed && s.status === 'DRAFT' && !s.approval_status, 'plain draft save is not sent for approval');

    // System postings bypass
    const v4 = await create(adminA, 'POSTED', 'SALES_INVOICE');
    check(!v4.intake.routed && (await status(v4.id)).status === 'POSTED', 'system posting (invoice) posts directly');

    // Workflow off
    await saveVoucherSettings(adminA, { ...(await getVoucherSettings(tenant)), enabled: false });
    const v5 = await create(makerA, 'POSTED', 'MANUAL');
    check(!v5.intake.routed && (await status(v5.id)).status === 'POSTED', 'workflow off: manual voucher posts directly');
    await expectError(submitForApproval(makerA, v3.id), 'workflow off: submit for approval is refused');
  } finally {
    await saveVoucherSettings(adminA, before).catch(() => undefined);
    if (entryIds.length) {
      await q(`DELETE FROM voucher_approvals WHERE entry_id = ANY($1)`, [entryIds]).catch(() => undefined);
      await q(`DELETE FROM journal_entries WHERE id = ANY($1)`, [entryIds]);
    }
    await q(`DELETE FROM employees WHERE id = ANY($1)`, [[makerEmp, mgrEmp]]);
    await q(`DELETE FROM users WHERE id = ANY($1)`, [[makerUser, mgrUser]]);
  }
  console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
  await pgPool.end();
  process.exit(failures ? 1 : 0);
}

main().catch(async e => { console.error(e); await pgPool.end().catch(() => undefined); process.exit(1); });
