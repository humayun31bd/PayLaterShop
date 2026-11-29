/**
 * Seed a Bangladesh-style pay structure: 10 grades x 3 steps = 30 pay scales, each with
 * Basic + House Rent, Medical, Conveyance, Lunch, Hardship, Other, Charge, Distance, Technical allowances
 * and PF Contribution, Staff Welfare Fund, Revenue Stamp, Income Tax, Motor Cycle Loan, House Rent Deduction, PF Loan.
 *
 * Idempotent: existing grade codes / scale names are updated, not duplicated.
 * Run: npm run seed:pay-scales -- <tenantId | owner email>      (no arg = demo tenant)
 *      npm run seed:pay-scales -- --country=BD                    (every tenant whose operating country is BD)
 */
import 'dotenv/config';
import { and, eq } from 'drizzle-orm';
import { db, pgPool } from '../src/lib/db';
import { payGrades, payScales } from '../src/lib/db/hr_schema';
import { createGrade, createScale, updateGrade, updateScale } from '../src/lib/hr/pay-service';
import { computePay, type PayComponent } from '../src/lib/hr/pay-structure';

/** Grade 1 = top. Basic at step 1, conveyance/lunch/charge/technical scale down the grades. */
const GRADES = [
  { code: 'G-01', name: 'Grade 1 - Executive Director', basic: 120000, conv: 6000, lunch: 3000, charge: 10000, tech: 0, tax: 9000 },
  { code: 'G-02', name: 'Grade 2 - Director', basic: 95000, conv: 5000, lunch: 3000, charge: 8000, tech: 0, tax: 6500 },
  { code: 'G-03', name: 'Grade 3 - Deputy Director', basic: 75000, conv: 4500, lunch: 2500, charge: 6000, tech: 3000, tax: 4500 },
  { code: 'G-04', name: 'Grade 4 - Senior Manager', basic: 60000, conv: 4000, lunch: 2500, charge: 5000, tech: 3000, tax: 3000 },
  { code: 'G-05', name: 'Grade 5 - Manager', basic: 48000, conv: 3500, lunch: 2000, charge: 4000, tech: 2500, tax: 2000 },
  { code: 'G-06', name: 'Grade 6 - Assistant Manager', basic: 38000, conv: 3000, lunch: 2000, charge: 3000, tech: 2000, tax: 1200 },
  { code: 'G-07', name: 'Grade 7 - Senior Officer', basic: 30000, conv: 2500, lunch: 2000, charge: 2000, tech: 1500, tax: 600 },
  { code: 'G-08', name: 'Grade 8 - Officer', basic: 24000, conv: 2000, lunch: 1500, charge: 1500, tech: 1000, tax: 0 },
  { code: 'G-09', name: 'Grade 9 - Assistant Officer', basic: 18000, conv: 1500, lunch: 1500, charge: 1000, tech: 800, tax: 0 },
  { code: 'G-10', name: 'Grade 10 - Support Staff', basic: 13000, conv: 1200, lunch: 1500, charge: 0, tech: 0, tax: 0 },
];
const STEPS = 3;
const INCREMENT = 5; // % per step
const round100 = (n: number) => Math.round(n / 100) * 100;

const A = (code: string, name: string, calcType: 'FIXED' | 'PERCENT', value: number): PayComponent =>
  ({ kind: 'ALLOWANCE', code, name, calcType, base: 'BASIC', value, active: true });
const D = (code: string, name: string, calcType: 'FIXED' | 'PERCENT', value: number): PayComponent =>
  ({ kind: 'DEDUCTION', code, name, calcType, base: 'BASIC', value, active: true });

function components(g: typeof GRADES[number], basic: number): PayComponent[] {
  return [
    A('HOUSE_RENT', 'House Rent', 'PERCENT', 50),
    A('MEDICAL', 'Medical', 'PERCENT', 10),
    A('TRANSPORT', 'Transport / Conveyance', 'FIXED', g.conv),
    A('LUNCH', 'Lunch', 'FIXED', g.lunch),
    A('HARDSHIP', 'Hardship', 'PERCENT', 5),
    A('OTHER', 'Other Allowance', 'FIXED', 500),
    A('CHARGE', 'Charge', 'FIXED', g.charge),
    A('DISTANCE', 'Distance', 'FIXED', basic >= 30000 ? 1000 : 500),
    A('TECHNICAL', 'Technical', 'FIXED', g.tech),
    D('PROVIDENT_FUND', 'Provident Fund', 'PERCENT', 10),
    D('WELFARE_FUND', 'Staff Welfare Fund', 'FIXED', basic >= 30000 ? 200 : 100),
    D('REVENUE_STAMP', 'Revenue Stamp', 'FIXED', 10),
    D('INCOME_TAX', 'Income Tax', 'FIXED', g.tax),
    // Loan / quarter deductions vary per employee: kept on every scale at 0 so payroll can fill them.
    D('MOTORCYCLE_LOAN', 'Motor Cycle Loan', 'FIXED', 0),
    D('HOUSE_RENT_DEDUCTION', 'House Rent Deduction', 'FIXED', 0),
    D('PF_LOAN', 'PF Loan', 'FIXED', 0),
  ];
}

export async function seedTenant(tenantId: string) {
  let created = 0, updated = 0;
  for (const g of GRADES) {
    const steps = Array.from({ length: STEPS }, (_, i) => round100(g.basic * Math.pow(1 + INCREMENT / 100, i)));
    const gradeBody = { gradeCode: g.code, gradeName: g.name, minSalary: steps[0], maxSalary: steps[STEPS - 1], description: `${STEPS} steps, ${INCREMENT}% increment`, isActive: true };
    const [existing] = await db.select().from(payGrades).where(and(eq(payGrades.tenantId, tenantId), eq(payGrades.gradeCode, g.code)));
    const grade = existing ? await updateGrade(tenantId, existing.id, gradeBody) : await createGrade(tenantId, gradeBody);
    for (const [i, basic] of steps.entries()) {
      const scaleName = `${g.code} Step ${i + 1}`;
      const body = { gradeId: grade.id, scaleName, basicSalary: basic, components: components(g, basic), incrementRate: INCREMENT, description: g.name, isActive: true };
      const [s] = await db.select({ id: payScales.id }).from(payScales).where(and(eq(payScales.tenantId, tenantId), eq(payScales.scaleName, scaleName)));
      if (s) { await updateScale(tenantId, s.id, body); updated++; } else { await createScale(tenantId, body); created++; }
    }
  }
  return { created, updated };
}

async function main() {
  const arg = process.argv[2] ?? '';
  let tenants: string[];
  if (arg.startsWith('--country=')) {
    tenants = (await pgPool.query(`SELECT id FROM tenants WHERE upper(country_code) = upper($1)`, [arg.slice(10)])).rows.map(r => r.id);
  } else if (arg.includes('@')) {
    tenants = (await pgPool.query(`SELECT tenant_id id FROM users WHERE lower(email) = lower($1)`, [arg])).rows.map(r => r.id);
  } else if (arg) {
    tenants = [arg];
  } else {
    tenants = (await pgPool.query(`SELECT tenant_id id FROM users WHERE email = 'owner@demo-client.com'`)).rows.map(r => r.id);
  }
  if (!tenants.length) throw new Error(`No tenant found for "${arg || 'demo'}".`);
  const sample = computePay(GRADES[7].basic, components(GRADES[7], GRADES[7].basic));
  console.log(`Example ${GRADES[7].code} Step 1: basic ${sample.basic}, gross ${sample.gross}, deductions ${sample.totalDeductions}, net ${sample.net}`);
  for (const t of tenants) {
    const r = await seedTenant(t);
    console.log(`tenant ${t}: ${r.created} scales created, ${r.updated} updated (${GRADES.length} grades)`);
  }
}

main().then(() => pgPool.end()).catch(async e => { console.error(e.message ?? e); await pgPool.end(); process.exit(1); });
