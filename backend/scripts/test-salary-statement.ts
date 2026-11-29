/**
 * Salary statement checks against the real DB (seeded BD tenant: pay scales + zone employees + attendance).
 * Run: npm run test:salary-statement -- [tenantId]
 */
import 'dotenv/config';
import { pgPool } from '../src/lib/db';
import { salaryStatement } from '../src/lib/hr/salary-statement';
import { computePay, readComponents } from '../src/lib/hr/pay-structure';

let failures = 0;
const check = (ok: unknown, msg: string) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`); if (!ok) failures++; };
const near = (a: number, b: number) => Math.abs(a - b) < 0.01;

async function main() {
  const t = process.argv[2] || '336eaf82-a524-4b0a-9326-7197b1e5459e';
  const latest = (await pgPool.query(`SELECT max(date) d FROM attendance WHERE tenant_id=$1`, [t])).rows[0].d as Date | null;
  const ref = latest ? new Date(latest.getTime() + 6 * 3600e3) : new Date();
  const year = ref.getUTCFullYear(), month = ref.getUTCMonth() + 1;
  const st = await salaryStatement(t, { year, month });
  const lines = st.groups.flatMap(g => g.lines);
  console.log(`${year}-${month}: ${lines.length} employees in ${st.groups.length} branch groups`);
  check(lines.length > 0, 'statement has employees');
  check(lines.every(l => near(l.gross, Object.values(l.earnings).reduce((s, v) => s + v, 0))), 'gross = sum of earning columns');
  check(lines.every(l => near(l.totalDeductions, Object.values(l.deductions).reduce((s, v) => s + v, 0))), 'total deductions = sum of deduction columns');
  check(lines.every(l => near(l.net, Math.max(0, l.gross - l.totalDeductions))), 'net = gross - deductions');
  check(near(st.grandTotal.net, st.groups.reduce((s, g) => s + g.total.net, 0)), 'grand total net = sum of branch totals');
  check(new Set(lines.map(l => l.code)).size === lines.length, 'employee codes are unique');
  const divs = new Set(lines.filter(l => l.division !== 'Unassigned').map(l => l.division));
  check(divs.size >= 2, `grouped under divisions (${[...divs].join(', ')})`);

  const e = (await pgPool.query(`SELECT e.id, e.branch_id, s.basic_salary, s.components FROM employees e JOIN pay_scales s ON s.id=e.pay_scale_id WHERE e.tenant_id=$1 AND e.email ~ '\\.nz@' ORDER BY e.first_name LIMIT 1`, [t])).rows[0];
  if (e) {
    const b = computePay(Number(e.basic_salary), readComponents(e.components));
    const l = lines.find(x => x.employeeId === e.id)!;
    const absentDed = Math.round((b.basic / 30) * l.absentDays * 100) / 100;
    check(near(l.gross, b.gross), `gross matches pay scale (${l.gross} vs ${b.gross})`);
    check(near(l.totalDeductions, b.totalDeductions + absentDed), `deductions = scale ${b.totalDeductions} + absent ${absentDed}`);
    check(near(l.earnings.HOUSE_RENT, b.basic * 0.5), 'house rent = 50% of basic');
    check(l.workingDays > 0 && l.workingDays <= st.daysInMonth, `working days from attendance (${l.workingDays}/${st.daysInMonth})`);
    const one = await salaryStatement(t, { year, month, employeeId: e.id });
    const ol = one.groups.flatMap(g => g.lines);
    check(ol.length === 1 && near(ol[0].net, l.net) && ol[0].code === l.code, 'payslip (employee filter) = same line, same code');
    const br = await salaryStatement(t, { year, month, branchId: e.branch_id });
    check(br.groups.length === 1, 'branch filter returns one branch');
  }
}

main().catch(e => { console.error(e); failures++; }).finally(async () => {
  console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
  await pgPool.end(); process.exit(failures ? 1 : 0);
});
