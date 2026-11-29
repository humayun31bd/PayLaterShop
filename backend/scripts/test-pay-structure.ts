/**
 * End-to-end check of pay grade -> pay scale -> employee salary linkage against the real DB.
 * Creates throwaway grade/scale/employee in the demo tenant, asserts calculations,
 * re-apply on scale update, delete guards, then cleans up.
 * Run: npm run test:pay
 */
import 'dotenv/config';
import { randomUUID } from 'crypto';
import { pgPool } from '../src/lib/db';
import { computePay } from '../src/lib/hr/pay-structure';
import { createGrade, createScale, updateScale, deleteScale, deleteGrade, salaryFromScale, updateGrade } from '../src/lib/hr/pay-service';

let failures = 0;
const check = (ok: unknown, msg: string) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`); if (!ok) failures++; };
async function expectError(p: Promise<unknown>, msg: string) {
  try { await p; check(false, msg); } catch (e) { check(true, `${msg} -> "${(e as Error).message}"`); }
}
const comp = (kind: 'ALLOWANCE' | 'DEDUCTION', code: string, calcType: 'FIXED' | 'PERCENT', value: number, base: 'BASIC' | 'GROSS' = 'BASIC', active = true) =>
  ({ kind, code, name: code, calcType, base, value, active });

async function main() {
  const q = (t: string, v: unknown[] = []) => pgPool.query(t, v);
  const tenant = (await q(`SELECT tenant_id FROM users WHERE email = 'owner@demo-client.com'`)).rows[0]?.tenant_id as string;
  if (!tenant) throw new Error('Run npm run db:seed first.');

  // Pure calculation
  const b = computePay(10000, [
    comp('ALLOWANCE', 'HOUSE_RENT', 'PERCENT', 25),
    comp('ALLOWANCE', 'TRANSPORT', 'FIXED', 500),
    comp('ALLOWANCE', 'MEDICAL', 'FIXED', 999, 'BASIC', false),
    comp('DEDUCTION', 'GOSI', 'PERCENT', 10, 'GROSS'),
    comp('DEDUCTION', 'OTHER', 'FIXED', 100),
  ]);
  check(b.totalAllowances === 3000, `allowances 25% basic + 500 fixed = 3000 (got ${b.totalAllowances})`);
  check(b.gross === 13000, `gross 13000 (got ${b.gross})`);
  check(b.totalDeductions === 1400, `deductions 10% gross + 100 = 1400 (got ${b.totalDeductions})`);
  check(b.net === 11600, `net 11600 (got ${b.net})`);
  check(b.allowances.length === 2, 'inactive allowance ignored');

  const tag = 'PT' + Date.now().toString().slice(-6);
  const empId = randomUUID();
  let gradeId = '', scaleId = '';
  try {
    const g = await createGrade(tenant, { gradeCode: tag, gradeName: 'Pay Test', minSalary: 5000, maxSalary: 20000 });
    gradeId = g.id;
    check(!!gradeId, 'grade created');
    await expectError(createGrade(tenant, { gradeCode: tag.toLowerCase(), gradeName: 'Dup', minSalary: 0, maxSalary: 0 }), 'duplicate grade code rejected');
    await expectError(createScale(tenant, { gradeId, scaleName: 'Too high', basicSalary: 50000 }), 'basic outside grade range rejected');

    const s = await createScale(tenant, { gradeId, scaleName: 'S1', basicSalary: 10000, components: [comp('ALLOWANCE', 'HOUSE_RENT', 'PERCENT', 25), comp('DEDUCTION', 'OTHER', 'FIXED', 100)] });
    scaleId = s.id;
    check(Number(s.totalPackage) === 12500, `scale stores gross 12500 (got ${s.totalPackage})`);

    const sal = await salaryFromScale(tenant, scaleId);
    await q(`INSERT INTO employees (id, tenant_id, first_name, last_name, email, pay_scale_id, basic_salary, housing_allowance) VALUES ($1,$2,'Pay','Tester',$3,$4,$5,$6)`,
      [empId, tenant, `${tag}@example.com`, scaleId, sal?.basicSalary, sal?.housingAllowance]);
    check(Number(sal?.basicSalary) === 10000 && Number(sal?.housingAllowance) === 2500, 'salaryFromScale gives basic 10000 + housing 2500');

    const u = await updateScale(tenant, scaleId, { gradeId, scaleName: 'S1', basicSalary: 12000, components: [comp('ALLOWANCE', 'HOUSE_RENT', 'PERCENT', 25)] });
    check(u.employeesUpdated === 1, 'scale update re-applies to 1 linked employee');
    const e = (await q(`SELECT basic_salary, housing_allowance, pay_grade FROM employees WHERE id = $1`, [empId])).rows[0];
    check(Number(e.basic_salary) === 12000 && Number(e.housing_allowance) === 3000, `employee salary updated to 12000 / 3000 (got ${e.basic_salary} / ${e.housing_allowance})`);

    await updateGrade(tenant, gradeId, { gradeCode: tag + 'X', gradeName: 'Pay Test', minSalary: 5000, maxSalary: 20000 });
    const e2 = (await q(`SELECT pay_grade FROM employees WHERE id = $1`, [empId])).rows[0];
    check(e2.pay_grade === tag + 'X', 'grade rename propagates to employee');

    await updateScale(tenant, scaleId, { gradeId, scaleName: 'S1', basicSalary: 12000, components: [], isActive: false });
    await expectError(salaryFromScale(tenant, scaleId), 'inactive scale cannot be newly assigned');
    check(!!(await salaryFromScale(tenant, scaleId, { allowInactive: true })), 'inactive scale allowed when unchanged');

    await expectError(deleteScale(tenant, scaleId), 'delete scale blocked while employee linked');
    await expectError(deleteGrade(tenant, gradeId), 'delete grade blocked while employee linked');
  } finally {
    await q(`DELETE FROM employees WHERE id = $1`, [empId]);
    if (scaleId) await deleteScale(tenant, scaleId).catch(() => undefined);
    if (gradeId) await deleteGrade(tenant, gradeId).catch(() => undefined);
    const left = (await q(`SELECT count(*)::int c FROM pay_grades WHERE id = $1`, [gradeId || randomUUID()])).rows[0].c;
    check(left === 0, 'cleanup removed test grade');
  }
  await pgPool.end();
  console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
  process.exit(failures ? 1 : 0);
}
main().catch(e => { console.error(e); process.exit(1); });
