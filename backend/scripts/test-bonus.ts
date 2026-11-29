/**
 * Festival bonus: pure calculation + full DB round trip on a throwaway tenant.
 * Run: npm run test:bonus
 */
import 'dotenv/config';
import { randomUUID } from 'crypto';
import {
  DEFAULT_POLICY, annualStatement, calculateLine, changeRunStatus, generateRuns, getRun, savePolicy, saveProfiles,
  serviceMonths, type BonusEmployee,
} from '../src/lib/hr/bonus';
import { pgPool } from '../src/lib/db';

let failures = 0;
const check = (ok: unknown, msg: string) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`); if (!ok) failures++; };
const ev = (code: string) => DEFAULT_POLICY.events.find(e => e.code === code)!;
const emp = (o: Partial<BonusEmployee>): BonusEmployee => ({ id: 'e', name: 'X', branch: 'Dhaka', department: null, designation: null,
  joiningDate: '2020-01-01', status: 'ACTIVE', basic: 25000, gross: 38000, religion: 'MUSLIM', eligibleFlag: true, ...o });
const P = DEFAULT_POLICY, D = '2026-03-31';

console.log('--- calculation (doc example: basic 25,000)');
check(calculateLine(emp({}), ev('EID_FITR'), P, D).amount === 25000, 'Muslim Eid-ul-Fitr = 25,000');
check(calculateLine(emp({}), ev('EID_ADHA'), P, D).amount === 25000, 'Muslim Eid-ul-Adha = 25,000');
check(calculateLine(emp({}), ev('POHELA_BOISHAKH'), P, D).amount === 5000, 'Pohela Boishakh 20% = 5,000');
check(!calculateLine(emp({ religion: 'HINDU' }), ev('EID_FITR'), P, D).eligible, 'Hindu gets no Eid bonus');
check(calculateLine(emp({ religion: 'HINDU' }), ev('DURGA_PUJA'), P, D).amount === 25000, 'Hindu Durga Puja = 25,000');
check(calculateLine(emp({ religion: 'CHRISTIAN' }), ev('CHRISTMAS'), P, D).amount === 25000, 'Christian Christmas = 25,000');
check(calculateLine(emp({ religion: 'HINDU' }), ev('POHELA_BOISHAKH'), P, D).amount === 5000, 'Pohela Boishakh is for all religions');
const annualMuslim = ['EID_FITR', 'EID_ADHA', 'POHELA_BOISHAKH', 'DURGA_PUJA', 'CHRISTMAS'].reduce((s, c) => s + calculateLine(emp({}), ev(c), P, D).amount, 0);
const annualHindu = ['EID_FITR', 'EID_ADHA', 'POHELA_BOISHAKH', 'DURGA_PUJA', 'CHRISTMAS'].reduce((s, c) => s + calculateLine(emp({ religion: 'HINDU' }), ev(c), P, D).amount, 0);
check(annualMuslim === 55000, `Muslim annual 2.2 x basic = 55,000 (${annualMuslim})`);
check(annualHindu === 30000, `Hindu annual 1.2 x basic = 30,000 (${annualHindu})`);
check(calculateLine(emp({ status: 'LEFT' }), ev('EID_FITR'), P, D).reason?.startsWith('Not active'), 'inactive excluded');
check(calculateLine(emp({ religion: null }), ev('EID_FITR'), P, D).reason === 'Religion not recorded', 'missing religion flagged');
check(calculateLine(emp({ religion: null }), ev('POHELA_BOISHAKH'), P, D).eligible, 'missing religion still gets Pohela Boishakh');
check(calculateLine(emp({ eligibleFlag: false }), ev('EID_FITR'), P, D).reason === 'Marked not eligible', 'eligibility flag honoured');
check(serviceMonths('2025-09-15', D) === 6, 'service months 2025-09-15..2026-03-31 = 6');
const pr = calculateLine(emp({ joiningDate: '2025-09-15' }), ev('EID_FITR'), P, D);
check(pr.amount === 12500 && pr.factor === 0.5, `pro-rata 6/12 = 12,500 (${pr.amount})`);
check(!calculateLine(emp({ joiningDate: '2025-09-15' }), ev('EID_FITR'), { ...P, shortService: 'NONE' }, D).eligible, 'short service NONE excluded');
check(calculateLine(emp({ joiningDate: '2025-09-15' }), ev('EID_FITR'), { ...P, shortService: 'FULL' }, D).amount === 25000, 'short service FULL');
check(calculateLine(emp({ basic: 25003 }), ev('POHELA_BOISHAKH'), { ...P, roundTo: 10 }, D).amount === 5000, 'rounding to 10 BDT');
check(calculateLine(emp({}), ev('EID_FITR'), { ...P, basis: 'GROSS' }, D).amount === 38000, 'gross basis');
check(!calculateLine(emp({ joiningDate: '2026-05-01' }), ev('EID_FITR'), P, D).eligible, 'joins after payment date excluded');

async function db() {
  console.log('--- database round trip (throwaway tenant)');
  const t = `test-bonus-${randomUUID()}`;
  const c = pgPool;
  await c.query(`INSERT INTO tenants (id, name, vat_number, email) VALUES ($1, 'Bonus Test', '000', $1 || '@example.com')`, [t]);
  try {
    const br = randomUUID();
    await c.query(`INSERT INTO branches (id, tenant_id, name) VALUES ($1,$2,'Dhaka Central')`, [br, t]);
    const ids = [randomUUID(), randomUUID(), randomUUID()];
    const add = (id: string, fn: string, basic: number, status = 'ACTIVE') => c.query(
      `INSERT INTO employees (id, tenant_id, branch_id, first_name, last_name, joining_date, basic_salary, status) VALUES ($1,$2,$3,$4,'T','2020-01-01',$5,$6)`, [id, t, br, fn, basic, status]);
    await add(ids[0], 'Muslim', 25000); await add(ids[1], 'Hindu', 30000); await add(ids[2], 'Left', 20000, 'LEFT');
    await saveProfiles(t, [{ employeeId: ids[0], religion: 'MUSLIM' }, { employeeId: ids[1], religion: 'hindu' }, { employeeId: ids[2], religion: 'MUSLIM' }]);
    await savePolicy(t, { ...DEFAULT_POLICY, events: DEFAULT_POLICY.events.map(e => e.code === 'EID_FITR' ? { ...e, month: 4 } : e) });
    const runIds = await generateRuns(t, { year: 2026, month: 4 });
    check(runIds.length === 2, `April generates Eid-ul-Fitr + Pohela Boishakh (${runIds.length})`);
    const runs = await Promise.all(runIds.map(id => getRun(t, id))) as any[];
    const eid = runs.find(r => r.run.event_code === 'EID_FITR'), pb = runs.find(r => r.run.event_code === 'POHELA_BOISHAKH');
    check(eid.run.total_amount === 25000 && eid.run.employee_count === 1, `Eid total 25,000 for 1 employee (${eid.run.total_amount})`);
    check(pb.run.total_amount === 11000 && pb.run.employee_count === 2, `Pohela Boishakh 5,000 + 6,000 = 11,000 (${pb.run.total_amount})`);
    check(eid.lines.length === 3 && eid.lines.some((l: any) => !l.eligible && /Not active/.test(l.reason)), 'excluded employees listed with reason');
    const again = await generateRuns(t, { year: 2026, month: 4 });
    check(again.length === 2, 'draft regenerates in place');
    await changeRunStatus(t, again[0], 'approve', 'tester');
    let blocked = false;
    try { await generateRuns(t, { year: 2026, month: 4 }); } catch { blocked = true; }
    check(blocked, 'approved run blocks regenerate');
    await changeRunStatus(t, again[0], 'pay', 'tester');
    let reopenBlocked = false;
    try { await changeRunStatus(t, again[0], 'reopen'); } catch { reopenBlocked = true; }
    check(reopenBlocked, 'paid run cannot be reopened');
    const st = await annualStatement(t, 2026);
    const m = st.rows.find((r: any) => r.employeeId === ids[0]);
    check(st.runs.length === 2 && m?.total === 30000, `annual statement Muslim = 25,000 + 5,000 (${m?.total})`);
  } finally {
    await c.query(`DELETE FROM bonus_lines WHERE tenant_id = $1`, [t]);
    await c.query(`DELETE FROM bonus_runs WHERE tenant_id = $1`, [t]);
    await c.query(`DELETE FROM bonus_employee_profile WHERE tenant_id = $1`, [t]);
    await c.query(`DELETE FROM bonus_policy WHERE tenant_id = $1`, [t]);
    await c.query(`DELETE FROM employees WHERE tenant_id = $1`, [t]);
    await c.query(`DELETE FROM branches WHERE tenant_id = $1`, [t]);
    await c.query(`DELETE FROM tenants WHERE id = $1`, [t]);
  }
}

db().catch(e => { console.error(e); failures++; }).finally(async () => {
  console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
  await pgPool.end();
  process.exit(failures ? 1 : 0);
});
