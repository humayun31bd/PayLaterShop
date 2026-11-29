/**
 * EOSB per operating country (Bangladesh first, then GCC).
 * Run: npm run test:eosb
 */
import 'dotenv/config';
import { approvedUnpaidLeaveDays, calculateEosb } from '../src/lib/hr/eosb';

let failures = 0;
const check = (ok: unknown, msg: string) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`); if (!ok) failures++; };
const near = (a: number, b: number) => Math.abs(a - b) < 0.05;
const d = (s: string) => new Date(s + 'T00:00:00Z');
const JOIN = '2016-01-01';
const run = (country: string, reason: string, end: string, opts: { basic?: number; allow?: number; national?: boolean; wage?: 'BASIC' | 'FULL_WAGE' } = {}) =>
  calculateEosb({ country, joiningDate: d(JOIN), endDate: d(end), reason, basicSalary: opts.basic ?? 30000, allowances: opts.allow ?? 0, wageBasis: opts.wage, isNational: opts.national });

console.log('--- Bangladesh (Labour Act 2006), basic 30,000 BDT, day wage 1,000');
const bd = (reason: string, end: string) => run('BD', reason, end);
// 2016-01-01..2019-12-31 = 4 years
check(bd('RESIGNATION', '2019-12-31').payableAward === 0, 'resignation 4y: nothing (Sec. 27 needs 5y)');
// 7 years -> 14 days x 7 = 98,000
check(near(bd('RESIGNATION', '2022-12-31').payableAward, 98000), `resignation 7y: 14 days x 7 = 98,000 (${bd('RESIGNATION', '2022-12-31').payableAward})`);
// 12 years -> 30 days x 12 = 360,000
check(near(bd('RESIGNATION', '2027-12-31').payableAward, 360000), `resignation 12y: 30 days x 12 = 360,000 (${bd('RESIGNATION', '2027-12-31').payableAward})`);
// 6 years 8 months -> counted 7 (part year > 6 months)
const t = bd('TERMINATION', '2022-08-31');
check(t.countedYears === 7 && near(t.payableAward, 210000), `termination 6y8m counted as 7y: 30 days x 7 = 210,000 (${t.countedYears}y, ${t.payableAward})`);
// 6 years 3 months -> counted 6
check(bd('TERMINATION', '2022-03-31').countedYears === 6, 'part year under 6 months not counted');
// 12 years retrenchment: gratuity 45 days x 12 = 540,000 > comp 360,000
const rt = bd('RETRENCHMENT', '2027-12-31');
check(near(rt.payableAward, 540000), `retrenchment 12y: higher of comp 360,000 and gratuity 45d x 12 = 540,000 (${rt.payableAward})`);
check(near(bd('DISMISSAL_MISCONDUCT', '2022-12-31').payableAward, 105000), 'dismissal misconduct 7y: 15 days x 7 = 105,000');
check(bd('DISMISSAL_THEFT_FRAUD', '2022-12-31').payableAward === 0, 'dismissal theft/fraud: nothing');
check(bd('DEATH', '2017-06-30').payableAward === 0, 'death under 2 years: nothing');
check(near(bd('DEATH_ON_DUTY', '2022-12-31').payableAward, 315000), 'death on duty 7y: 45 days x 7 = 315,000');
check(bd('RESIGNATION', '2022-12-31').wageBasis === 'BASIC', 'Bangladesh default wage = basic');

console.log('--- Saudi Arabia, wage 10,000');
const sa = (reason: string, end: string) => run('SA', reason, end, { basic: 8000, allow: 2000 });
const st = sa('TERMINATION', '2025-12-31');
check(near(st.fullAward, 5 * 5000 + (st.serviceDays / 365 - 5) * 10000), `termination ~10y full award ${st.fullAward}`);
check(sa('RESIGNATION', '2017-06-30').payableAward === 0, 'resignation <2y: 0');
const s3 = sa('RESIGNATION', '2019-12-31');
check(near(s3.payableAward, s3.fullAward / 3), 'resignation 2-5y: one third');
check(sa('ARTICLE_80', '2025-12-31').payableAward === 0, 'Art. 80: 0');

console.log('--- UAE, basic 9,000');
const ae = run('AE', 'RESIGNATION', '2022-12-31', { basic: 9000 });
const y = ae.serviceDays / 365;
check(near(ae.payableAward, 5 * 21 * 300 + (y - 5) * 30 * 300), `7y: 21 days x5 + 30 days after (${ae.payableAward})`);
check(run('AE', 'TERMINATION', '2016-09-30', { basic: 9000 }).payableAward === 0, 'under 1 year: 0');
check(run('AE', 'TERMINATION', '2045-12-31', { basic: 9000 }).payableAward === 9000 * 24, 'capped at 2 years wage');
check(run('AE', 'TERMINATION', '2022-12-31', { basic: 9000, national: true }).payableAward === 0, 'UAE national: 0 (pension)');

console.log('--- Oman / Bahrain / Qatar / Kuwait');
const om = run('OM', 'TERMINATION', '2020-12-31', { basic: 600 });
check(near(om.payableAward, (om.serviceDays / 365) * 600), 'Oman: one month per year');
const bh = run('BH', 'RESIGNATION', '2020-12-31', { basic: 600 });
const by = bh.serviceDays / 365;
check(near(bh.payableAward, 3 * 300 + (by - 3) * 600), 'Bahrain: half month x3 then one month');
const qa = run('QA', 'TERMINATION', '2020-12-31', { basic: 9000 });
check(near(qa.payableAward, (qa.serviceDays / 365) * 21 * 300), 'Qatar: 21 days per year');
const kw = run('KW', 'RESIGNATION', '2019-12-31', { basic: 520, wage: 'FULL_WAGE' });
check(near(kw.payableAward, kw.fullAward / 2), 'Kuwait resignation 4y: half');
try { run('IN', 'TERMINATION', '2020-12-31'); check(false, 'unsupported country rejected'); } catch { check(true, 'unsupported country rejected'); }
try { run('BD', 'ARTICLE_80', '2020-12-31'); check(false, 'reason from another country rejected'); } catch { check(true, 'reason from another country rejected'); }

console.log('--- unpaid leave excluded from service');
const withUnpaid = calculateEosb({ country: 'BD', joiningDate: d(JOIN), endDate: d('2022-12-31'), reason: 'TERMINATION', basicSalary: 30000, allowances: 0, unpaidLeaveDays: 200 });
check(withUnpaid.serviceDays === run('BD', 'TERMINATION', '2022-12-31').serviceDays - 200, '200 unpaid days reduce service days');

async function dbChecks() {
  if (!process.env.DATABASE_URL) { console.log('SKIP  database checks (no DATABASE_URL)'); return; }
  const { randomUUID } = await import('crypto');
  const { pgPool } = await import('../src/lib/db');
  const q = (sql: string, p: unknown[] = []) => pgPool.query(sql, p);
  const tenant = (await q(`SELECT tenant_id FROM users WHERE email = 'owner@demo-client.com'`)).rows[0]?.tenant_id as string | undefined;
  if (!tenant) { console.log('SKIP  database checks (demo tenant missing)'); return; }
  const emp = randomUUID();
  try {
    await q(`INSERT INTO employees (id, tenant_id, first_name, last_name, status, basic_salary, joining_date) VALUES ($1,$2,'Eosb','Probe','ACTIVE',30000,'2016-01-01')`, [emp, tenant]);
    const ins = (s: string, e: string, days: number, type: string, status: string) => q(`INSERT INTO leave_requests (id, tenant_id, employee_id, leave_type, start_date, end_date, duration_days, status, created_at, updated_at)
      VALUES ($1,$2,$3,$4,$5::timestamptz,$6::timestamptz,$7,$8,now(),now())`, [randomUUID(), tenant, emp, type, s, e, days, status]);
    await ins('2020-03-01', '2020-03-10', 10, 'Unpaid', 'APPROVED');     // counted: 10
    await ins('2021-06-01', '2021-06-01', 0.5, 'Unpaid', 'APPROVED');    // half day: 0.5
    await ins('2022-12-25', '2023-01-05', 12, 'Unpaid', 'APPROVED');     // clipped to 7 days before end
    await ins('2019-01-01', '2019-01-30', 30, 'Unpaid', 'PENDING');      // not approved: ignored
    await ins('2019-05-01', '2019-05-05', 5, 'Casual', 'APPROVED');      // paid leave: ignored
    const days = await approvedUnpaidLeaveDays(tenant, emp, d(JOIN), d('2022-12-31'));
    check(days === 17, `approved unpaid leave only, clipped at last day: 10 + 0.5 + 7 = 17 (floored) (${days})`);
    check((await approvedUnpaidLeaveDays(tenant, emp, d(JOIN), d('2019-12-31'))) === 0, 'nothing before the first unpaid leave');

    // Operating country not set: no silent Saudi fallback.
    const { SignJWT } = await import('jose');
    const { NextRequest } = await import('next/server');
    const { GET, POST } = await import('../src/app/api/v1/hr/eosb/route');
    const admin = (await q(`SELECT id, email FROM users WHERE email = 'owner@demo-client.com'`)).rows[0];
    const secret = process.env.SESSION_SECRET || process.env.JWT_SECRET || 'super-secret-key-for-local-dev-only-change-in-prod';
    const tok = await new SignJWT({ userId: admin.id, tenantId: tenant, email: admin.email, role: 'TENANT_ADMIN' }).setProtectedHeader({ alg: 'HS256' }).setIssuedAt().setExpirationTime('10m').sign(new TextEncoder().encode(secret));
    const h = { authorization: `Bearer ${tok}`, cookie: `session=${tok}`, 'content-type': 'application/json' };
    const prevCountry = (await q(`SELECT country_code FROM tenants WHERE id = $1`, [tenant])).rows[0]?.country_code ?? null;
    try {
      await q(`UPDATE tenants SET country_code = NULL WHERE id = $1`, [tenant]);
      const g = await (await GET(new NextRequest('http://x/api/v1/hr/eosb', { headers: h }))).json();
      check(g.data?.countrySet === false && !g.data?.rules && /operating country/i.test(g.data?.message ?? ''), 'no country set: rules withheld and user told to set it');
      const p = await POST(new NextRequest('http://x/api/v1/hr/eosb', { method: 'POST', headers: h, body: JSON.stringify({ employeeId: emp, endDate: '2022-12-31', reason: 'TERMINATION' }) }));
      check(p.status === 409, `no country set: calculation refused (HTTP ${p.status}), not Saudi law`);
      await q(`UPDATE tenants SET country_code = 'BD' WHERE id = $1`, [tenant]);
      const p2 = await (await POST(new NextRequest('http://x/api/v1/hr/eosb', { method: 'POST', headers: h, body: JSON.stringify({ employeeId: emp, endDate: '2022-12-31', reason: 'TERMINATION' }) }))).json();
      check(p2.success && p2.data?.country === 'BD', `country set: calculated under ${p2.data?.countryName ?? '?'}`);
    } finally {
      await q(`UPDATE tenants SET country_code = $2 WHERE id = $1`, [tenant, prevCountry]);
    }
  } finally {
    await q(`DELETE FROM leave_requests WHERE employee_id = $1`, [emp]);
    await q(`DELETE FROM employees WHERE id = $1`, [emp]);
    await pgPool.end();
  }
}

dbChecks().catch(e => { console.error(e); failures++; }).finally(() => {
  console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
  process.exit(failures ? 1 : 0);
});
