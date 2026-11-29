// Edge-case / integration suite for the Gratuity Fund. Run ONLY against a backend on a DB COPY:
//   set SQLITE_DB_PATH=<copy> && node scripts/test-gratuity-edge.mjs http://localhost:3456
import { SignJWT } from 'jose';
import Database from 'better-sqlite3';

const BASE = process.argv[2] || 'http://localhost:3456';
const DB_PATH = process.env.SQLITE_DB_PATH;
if (!/localhost|127\.0\.0\.1/.test(BASE) || !DB_PATH || /[\\/]backend[\\/]sqlite\.db$/i.test(DB_PATH)) { console.error('Run against localhost with SQLITE_DB_PATH pointing at a DB COPY.'); process.exit(2); }
const secret = new TextEncoder().encode(process.env.SESSION_SECRET || 'super-secret-key-for-local-dev-only-change-in-prod');
const TENANT = 'tenant-grocery-01';
const tok = role => new SignJWT({ userId: 'ge-' + role, role, email: `${role.toLowerCase()}@ge.local`, tenantId: TENANT })
  .setProtectedHeader({ alg: 'HS256' }).setIssuedAt().setExpirationTime('30m').sign(secret);
let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? '  ' + x : ''}`); };
const mk = t => async (path, method = 'GET', body) => {
  const r = await fetch(BASE + '/api/v1' + path, { method, headers: { Authorization: `Bearer ${t}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch { /* */ }
  return { status: r.status, json, text, data: json?.data ?? json };
};
const near = (a, b, eps = 0.05) => Math.abs(Number(a) - Number(b)) < eps;
const admin = mk(await tok('TENANT_ADMIN'));
const TODAY = new Date().toISOString().slice(0, 10);

await admin('/benefits/gratuity/policies');
const db = new Database(DB_PATH);
db.prepare('DELETE FROM benefit_gratuity_policies WHERE tenant_id = ?').run(TENANT);
db.prepare('DELETE FROM benefit_gratuity_members WHERE tenant_id = ?').run(TENANT);
db.prepare('DELETE FROM benefit_gratuity_statement_lines WHERE tenant_id = ?').run(TENANT);
db.prepare('DELETE FROM benefit_gratuity_statements WHERE tenant_id = ?').run(TENANT);
db.close();

const base = { name: 'Edge', basis: 'BASIC', slabs: [{ fromYears: 0, toYears: null, monthsPerYear: 1 }], separation_scale: [], min_service_years: 0, max_months: 0,
  partial_year: 'PRORATA', eligibility_months: 0, auto_enroll: true, service_from: 'JOINING', fiscal_year_start_month: 1, min_signatures: 0 };
let P = (await admin('/benefits/gratuity/policies', 'POST', { ...base, effective_from: '2000-01-01' })).data;
const setPolicy = async patch => (await admin('/benefits/gratuity/policies/' + P.id, 'PUT', { ...base, effective_from: '2000-01-01', ...patch }));

// A known employee via the real HR API: joined 2016-01-01, basic 10000 + allowances 3000.
const hire = async (last, joiningDate, extra = {}) => (await admin('/hr/employees', 'POST', { firstName: 'Edge', lastName: last, basicSalary: 10000, housingAllowance: 2000, transportAllowance: 500, otherAllowance: 500, joiningDate, status: 'ACTIVE', ...extra })).data;
const E = await hire('Known', '2016-01-01');
ok('HR create works and returns the employee', !!E?.id);
const calc = (asOf, reason = 'TERMINATION', id = E.id) => admin(`/benefits/gratuity/calculate?employeeId=${id}&asOf=${asOf}&reason=${reason}`).then(r => r.data);
const AS = '2026-07-01'; // 10 years 6 months after joining

/* ---- policy options that the main suite does not exercise ---- */
let c = await calc(AS);
ok('PRORATA counts the part year (10 years 6 calendar months = 10.5)', near(c.countedYears, 10.5, 0.01) && near(c.amount, 105000, 1), `${c.countedYears} ${c.amount}`);
await setPolicy({ partial_year: 'COMPLETED' });
c = await calc(AS);
ok('COMPLETED counts whole years only (10)', c.countedYears === 10 && near(c.amount, 100000, 0.01), `${c.countedYears} ${c.amount}`);
await setPolicy({ partial_year: 'ROUND_6M' });
c = await calc(AS);
ok('ROUND_6M rounds 10.5 years up to 11', c.countedYears === 11 && near(c.amount, 110000, 0.01), `${c.countedYears}`);
c = await calc('2026-03-01');
ok('ROUND_6M rounds 10 years 2 months down to 10', c.countedYears === 10);
// Leap-year anniversary: 2017-01-01 to 2027-01-01 is 3652 days (9.998 day-years) but 10 calendar years.
const L = await hire('Leap', '2017-01-01');
await setPolicy({ partial_year: 'COMPLETED', min_service_years: 10 });
c = await calc('2027-01-01', 'TERMINATION', L.id);
ok('exact 10th anniversary counts 10 completed years and meets a 10-year minimum', c.countedYears === 10 && c.eligible === true, `${c.countedYears} ${c.eligible}`);
c = await calc('2026-12-31', 'TERMINATION', L.id);
ok('one day before the anniversary is still 9 years and below the minimum', c.countedYears === 9 && c.eligible === false);
await setPolicy({ basis: 'GROSS', partial_year: 'COMPLETED' });
c = await calc(AS);
ok('GROSS basis includes housing, transport and other allowances', c.wage === 13000 && near(c.amount, 130000, 0.01), `${c.wage}`);
await setPolicy({ min_service_years: 20, partial_year: 'COMPLETED' });
c = await calc(AS);
ok('below minimum service: nothing payable, with a reason', c.amount === 0 && c.eligible === false && /minimum service/.test(c.note), c.note);
await setPolicy({ partial_year: 'COMPLETED', separation_scale: [{ reason: 'RESIGNATION', minYears: 0, percent: 25 }] });
c = await calc(AS, 'DEATH');
const cd = await calc(AS, 'DISABILITY'), cr = await calc(AS, 'RETIREMENT'), cs = await calc(AS, 'RESIGNATION');
ok('death, disability and retirement pay 100% when the policy has no step for them', [c, cd, cr].every(x => x.entitlementPercent === 100 && x.amount === 100000));
ok('resignation uses its own step (25%)', cs.entitlementPercent === 25 && cs.amount === 25000);
let r = await admin(`/benefits/gratuity/calculate?employeeId=${E.id}&asOf=${AS}&reason=BOGUS`);
ok('unknown separation reason rejected (400)', r.status === 400);
r = await admin(`/benefits/gratuity/calculate?employeeId=${E.id}&asOf=2026-13-45`);
ok('invalid asOf date rejected (400)', r.status === 400);
r = await setPolicy({ separation_scale: [{ reason: 'RESIGNATION', minYears: 0, percent: 150 }] });
ok('separation percent above 100 rejected', r.status === 400, r.json?.error);
r = await setPolicy({ slabs: [{ fromYears: 0, toYears: null, monthsPerYear: -1 }] });
ok('negative months per year rejected', r.status === 400, r.json?.error);
r = await admin('/benefits/gratuity/policies', 'POST', { ...base, effective_from: 'not-a-date' });
ok('policy without a valid effective date rejected', r.status === 400);

/* ---- G4: membership options ---- */
await setPolicy({ eligibility_months: 0, auto_enroll: false });
const M = await hire('Manual', '2019-05-01');
let mem = (await admin('/benefits/gratuity/members')).data.find(x => x.employee_id === M.id);
ok('auto_enroll off: HR create does not enrol', mem && !mem.member_id);
r = await admin('/benefits/gratuity/members', 'POST', { action: 'sync' });
ok('auto_enroll off: sync reports it skipped by policy', r.data.skipped.some(s => s.employeeId === M.id && /auto-enrol/.test(s.reason)));
r = await admin('/benefits/gratuity/members', 'POST', { employeeId: M.id, joinDate: '2020-01-01', nomineeName: 'Spouse', nomineeRelation: 'Wife' });
ok('manual enrolment works when auto-enrol is off', r.status === 200 && r.data.source === 'MANUAL' && /^GR-\d{5}$/.test(r.data.member_no), r.json?.error);
const MM = r.data;
r = await admin('/benefits/gratuity/members', 'POST', { employeeId: M.id });
ok('duplicate enrolment rejected (409)', r.status === 409);
await setPolicy({ auto_enroll: true, service_from: 'MEMBERSHIP', partial_year: 'COMPLETED' });
c = await calc('2026-01-01', 'TERMINATION', M.id);
ok('service from MEMBERSHIP counts from the membership date (6 years)', c.serviceStart === '2020-01-01' && c.countedYears === 6, `${c.serviceStart} ${c.countedYears}`);
r = await admin(`/benefits/gratuity/members/${MM.id}`, 'PUT', { join_date: '2021-01-01' });
c = await calc('2026-01-01', 'TERMINATION', M.id);
ok('editing the membership date changes the service counted', r.status === 200 && c.countedYears === 5);
await setPolicy({ service_from: 'JOINING', partial_year: 'COMPLETED' });

// Joining date edited in HR later: employee without a date is skipped, then enrolled once HR fills it in.
const N = await hire('NoDate', null);
mem = (await admin('/benefits/gratuity/members')).data.find(x => x.employee_id === N.id);
ok('employee without joining date is not enrolled', mem && !mem.member_id);
r = await admin(`/benefits/gratuity/calculate?employeeId=${N.id}`);
ok('calculation explains the missing joining date', r.data?.amount === 0 && /Joining date is missing/.test(r.data?.note), r.data?.note);
await admin(`/hr/employees/${N.id}`, 'PUT', { ...N, joiningDate: '2018-02-01' });
mem = (await admin('/benefits/gratuity/members')).data.find(x => x.employee_id === N.id);
ok('HR update adding a joining date enrols automatically', mem?.member_status === 'ACTIVE' && mem.source === 'AUTO');

// HR delete of a member: they must stay visible and be settleable.
const D = await hire('Deleted', '2014-01-01');
mem = (await admin('/benefits/gratuity/members')).data.find(x => x.employee_id === D.id);
ok('member enrolled before HR delete', mem?.member_status === 'ACTIVE');
r = await admin(`/hr/employees/${D.id}`, 'DELETE');
ok('HR delete still works', r.status === 200);
mem = (await admin('/benefits/gratuity/members')).data.find(x => x.employee_id === D.id);
ok('deleted employee still listed as EXIT_PENDING', mem?.member_status === 'EXIT_PENDING', JSON.stringify(mem && { s: mem.member_status, n: mem.employee }));
ok('deleted employee keeps their name in the list', mem && /Edge Deleted/.test(mem.employee || ''), mem?.employee);
r = await admin(`/benefits/gratuity/members/${mem?.member_id}`, 'POST', { action: 'settle', reason: 'TERMINATION', exitDate: '2026-01-01' });
ok('deleted employee can be settled from the last HR data (12 years x 10000)', r.status === 200 && r.data?.member?.status === 'EXITED' && near(r.data.member.settlement_amount, 120000, 0.01), `${r.status} ${r.json?.error ?? r.data?.member?.settlement_amount}`);
r = await admin('/benefits/gratuity/members/' + mem?.member_id, 'POST', { action: 'settle' });
ok('second settlement rejected (409)', r.status === 409);

/* ---- G3: fiscal year that does not start in January ---- */
await setPolicy({ fiscal_year_start_month: 7, partial_year: 'COMPLETED' });
r = await admin('/benefits/gratuity/statements', 'POST', { action: 'generate', fiscalYear: 2024 });
ok('FY starting July: FY2024 statement dated 2025-06-30', r.status === 200 && r.data.statement.as_of === '2025-06-30', r.json?.error ?? r.data?.statement?.as_of);
const S = r.data?.statement;
ok('exited member settled after the FY end is still on that statement', r.data?.lines?.some(l => l.employee_id === D.id));
r = await admin(`/benefits/gratuity/statements/${S.id}`, 'DELETE');
ok('draft statement can be deleted', r.status === 200);
r = await admin('/benefits/gratuity/statements', 'POST', { action: 'generate', fiscalYear: 2024 });
ok('and regenerated after deletion', r.status === 200);
r = await admin('/benefits/gratuity/statements', 'POST', { action: 'generate', fiscalYear: 1999 });
ok('fiscal year with no members rejected (422)', r.status === 422 || r.status === 400, String(r.status));
r = await admin('/benefits/gratuity/statements', 'POST', { action: 'generate', fiscalYear: 'abc' });
ok('non-numeric fiscal year rejected (400)', r.status === 400);

/* ---- policy versioning: deleting the newest version falls back ---- */
const P2 = (await admin('/benefits/gratuity/policies', 'POST', { ...base, effective_from: '2026-01-01', slabs: [{ fromYears: 0, toYears: null, monthsPerYear: 2 }] })).data;
c = await calc(TODAY);
ok('newer policy version in force from its date', c.policyFrom === '2026-01-01');
await admin('/benefits/gratuity/policies/' + P2.id, 'DELETE');
c = await calc(TODAY);
ok('deleting it falls back to the earlier version', c.policyFrom === '2000-01-01');

/* ---- module switch ---- */
const mods = (await admin('/settings/modules')).json?.enabledModules ?? [];
await admin('/settings/modules', 'PUT', { enabledModules: mods.filter(m => m !== 'benefits') });
await new Promise(res => setTimeout(res, 300));
r = await admin('/benefits/gratuity/members');
ok('gratuity API blocked when Staff Benefits is disabled', r.status === 403 && r.json?.code === 'MODULE_DISABLED', String(r.status));
const H = await hire('WhileDisabled', '2010-01-01');
ok('HR still works while Staff Benefits is disabled', !!H?.id);
await admin('/settings/modules', 'PUT', { enabledModules: mods });
await new Promise(res => setTimeout(res, 300));
r = await admin('/benefits/gratuity/members');
ok('gratuity back after re-enable', r.status === 200 && r.data.some(x => x.employee_id === E.id));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
