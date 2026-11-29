// End-to-end test for the Gratuity Fund (G1-G5). Run ONLY against a backend started on a COPY of the DB:
//   set SQLITE_DB_PATH=<copy> && node scripts/test-gratuity.mjs http://localhost:3456
import { SignJWT } from 'jose';
import Database from 'better-sqlite3';

const BASE = process.argv[2] || 'http://localhost:3456';
const DB_PATH = process.env.SQLITE_DB_PATH;
if (!/localhost|127\.0\.0\.1/.test(BASE) || !DB_PATH || /[\\/]backend[\\/]sqlite\.db$/i.test(DB_PATH)) { console.error('Run against localhost with SQLITE_DB_PATH pointing at a DB COPY.'); process.exit(2); }
const secret = new TextEncoder().encode(process.env.SESSION_SECRET || 'super-secret-key-for-local-dev-only-change-in-prod');
const TENANT = 'tenant-grocery-01';
const tok = (role, extra = {}) => new SignJWT({ userId: 'gr-' + role, role, email: `${role.toLowerCase()}@gr.local`, tenantId: TENANT, ...extra })
  .setProtectedHeader({ alg: 'HS256' }).setIssuedAt().setExpirationTime('30m').sign(secret);

let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? '  ' + x : ''}`); };
const mk = t => async (path, method = 'GET', body) => {
  const r = await fetch(BASE + '/api/v1' + path, { method, headers: { Authorization: `Bearer ${t}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch { /* */ }
  return { status: r.status, json, text, data: json?.data ?? json };
};
const near = (a, b, eps = 0.02) => Math.abs(Number(a) - Number(b)) < eps;
const r2 = n => Math.round((n + Number.EPSILON) * 100) / 100;

const admin = mk(await tok('TENANT_ADMIN'));
const cashier = mk(await tok('TENANT_USER'));
const gTrustee = mk(await tok('GRATUITY_TRUSTEE', { email: 'gchair@gr.local' }));

const db = new Database(DB_PATH);
await fetch(BASE + '/api/v1/benefits/gratuity/policies', { headers: { Authorization: `Bearer ${await tok('TENANT_ADMIN')}` } }); // ensures schema exists
const emps = db.prepare(`SELECT id, first_name, email, basic_salary, joining_date FROM employees WHERE tenant_id = ? AND status = 'ACTIVE' AND basic_salary >= 5000
  AND joining_date IS NOT NULL AND joining_date < strftime('%s','2023-01-01') ORDER BY joining_date ASC LIMIT 3`).all(TENANT);
if (emps.length < 3) { console.error('Need >= 3 employees who joined before 2023'); process.exit(2); }
const [E1, E2, E3] = emps;
const joinIso = e => new Date((e.joining_date > 1e12 ? e.joining_date : e.joining_date * 1000)).toISOString().slice(0, 10);
const calMonths = (a, b) => { const [y1, m1, d1] = a.split('-').map(Number), [y2, m2, d2] = b.split('-').map(Number); return (y2 - y1) * 12 + (m2 - m1) - (d2 < d1 ? 1 : 0); };
const yrs = (e, d) => Math.max((Date.parse(d) - Date.parse(joinIso(e))) / (365.25 * 86400000), calMonths(joinIso(e), d) / 12);
db.prepare('DELETE FROM benefit_gratuity_members WHERE tenant_id = ?').run(TENANT);
db.close();

const SLABS = [{ fromYears: 0, toYears: 5, monthsPerYear: 0.5 }, { fromYears: 5, toYears: null, monthsPerYear: 1 }];
const months = y => (Math.min(y, 5) * 0.5 + Math.max(0, y - 5) * 1);
const POLICY = {
  effective_from: '2020-01-01', name: 'Gratuity Policy 2020', basis: 'BASIC', slabs: SLABS,
  separation_scale: [{ reason: 'RESIGNATION', minYears: 0, percent: 0 }, { reason: 'RESIGNATION', minYears: 2, percent: 33.3333 },
    { reason: 'RESIGNATION', minYears: 5, percent: 66.6667 }, { reason: 'RESIGNATION', minYears: 10, percent: 100 }, { reason: 'MISCONDUCT', minYears: 0, percent: 0 }],
  min_service_years: 1, max_months: 0, partial_year: 'PRORATA', eligibility_months: 3, auto_enroll: true, service_from: 'JOINING',
  fiscal_year_start_month: 1, min_signatures: 2, notes: 'HR policy section 9',
};

/* ---------- G1: policy rules ---------- */
let r = await cashier('/benefits/gratuity/policies', 'POST', POLICY);
ok('non-admin cannot create gratuity policy (403)', r.status === 403);
r = await admin('/benefits/gratuity/policies', 'POST', { ...POLICY, slabs: [{ fromYears: 0, toYears: 5, monthsPerYear: 0.5 }, { fromYears: 6, toYears: null, monthsPerYear: 1 }] });
ok('gap between slabs rejected', r.status === 400 && /continuous/.test(r.json?.error), r.json?.error);
r = await admin('/benefits/gratuity/policies', 'POST', { ...POLICY, separation_scale: [{ reason: 'NOPE', minYears: 0, percent: 0 }] });
ok('unknown separation reason rejected', r.status === 400);
r = await admin('/benefits/gratuity/policies');
ok('before a policy exists: default (Saudi / PF-page rule) applies', r.data?.current?.synthesized === true);
r = await admin('/benefits/gratuity/policies', 'POST', POLICY);
const P1 = r.data;
ok('gratuity policy created (2 slabs, resignation scale)', r.status === 200 && JSON.parse(P1.slabs).length === 2, r.json?.error);
r = await admin('/benefits/gratuity/policies', 'POST', POLICY);
ok('duplicate effective date rejected (409)', r.status === 409);

const asOf = '2025-12-31';
r = await admin(`/benefits/gratuity/calculate?employeeId=${E1.id}&asOf=${asOf}`);
const y1 = yrs(E1, asOf);
const exp1 = r2(months(y1) * E1.basic_salary);
ok('termination = slabs on basic (0.5 month for 5y, 1 month after)', near(r.data?.amount, exp1, 1), `${r.data?.amount} vs ${exp1} (${y1.toFixed(2)}y)`);
r = await admin(`/benefits/gratuity/calculate?employeeId=${E1.id}&asOf=${asOf}&reason=RESIGNATION`);
const pct1 = y1 >= 10 ? 100 : y1 >= 5 ? 66.6667 : y1 >= 2 ? 33.3333 : 0;
ok('resignation applies the separation scale', near(r.data?.amount, r2(exp1 * pct1 / 100), 1) && near(r.data?.entitlementPercent, pct1, 0.01), `${r.data?.amount} (${r.data?.entitlementPercent}%)`);
r = await admin(`/benefits/gratuity/calculate?employeeId=${E1.id}&asOf=${asOf}&reason=MISCONDUCT`);
ok('misconduct = 0 under the scale', r.data?.amount === 0);

// New policy version effective 2026 with a cap: older dates keep the old policy
r = await admin('/benefits/gratuity/policies', 'POST', { ...POLICY, effective_from: '2026-01-01', name: 'Capped 2026', max_months: 1 });
const P2 = r.data;
const c25 = (await admin(`/benefits/gratuity/calculate?employeeId=${E1.id}&asOf=2025-12-31`)).data;
const c26 = (await admin(`/benefits/gratuity/calculate?employeeId=${E1.id}&asOf=2026-06-30`)).data;
ok('policy versioning: 2025 uses old policy, 2026 is capped at 1 month', c25.policyFrom === '2020-01-01' && c26.policyFrom === '2026-01-01' && near(c26.amount, r2(1 * E1.basic_salary), 1) && c26.cappedAt !== null, `${c25.amount} / ${c26.amount}`);
await admin(`/benefits/gratuity/policies/${P2.id}`, 'DELETE');

/* ---------- G4: automatic membership per HR policy ---------- */
r = await admin('/benefits/gratuity/members', 'POST', { action: 'sync' });
ok('sync enrols eligible active employees automatically', r.status === 200 && r.data.enrolled.length >= 3 && r.data.enrolled.every(x => /^GR-\d{5}$/.test(x.memberNo)), JSON.stringify(r.data && { e: r.data.enrolled.length, s: r.data.skipped.length }));
const m1 = r.data.enrolled.find(x => x.employeeId === E1.id);
const exJoin = (() => { const d = new Date(joinIso(E1) + 'T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() + 3); return d.toISOString().slice(0, 10); })();
ok('membership dated from joining + 3 eligibility months', m1?.joinDate === exJoin, `${m1?.joinDate} vs ${exJoin}`);
r = await admin('/benefits/gratuity/members', 'POST', { action: 'sync' });
ok('sync is idempotent', r.data.enrolled.length === 0);
r = await cashier('/benefits/gratuity/members', 'POST', { action: 'sync' });
ok('non-admin cannot run sync (403)', r.status === 403);

// HR hook: create an employee -> after eligibility -> auto member; new joiner -> skipped
const newEmp = await admin('/hr/employees', 'POST', { firstName: 'Grat', lastName: 'Newjoiner', basicSalary: 6000, joiningDate: new Date().toISOString().slice(0, 10), status: 'ACTIVE' });
ok('HR employee create still works', newEmp.status === 201, newEmp.text.slice(0, 120));
let mem = (await admin('/benefits/gratuity/members')).data.find(x => x.employee_id === newEmp.data?.id);
ok('new joiner not enrolled before eligibility (3 months)', mem && !mem.member_id && mem.eligible_from > new Date().toISOString().slice(0, 10), JSON.stringify(mem && { m: mem.member_id, f: mem.eligible_from }));
const oldEmp = await admin('/hr/employees', 'POST', { firstName: 'Grat', lastName: 'Veteran', basicSalary: 8000, joiningDate: '2015-03-01', status: 'ACTIVE' });
mem = (await admin('/benefits/gratuity/members')).data.find(x => x.employee_id === oldEmp.data?.id);
ok('HR create auto-enrols an eligible employee immediately (no manual sync)', mem?.member_status === 'ACTIVE' && mem.source === 'AUTO', JSON.stringify(mem && { s: mem.member_status }));
// HR status change -> EXIT_PENDING, back to ACTIVE -> reactivated
let up = await admin(`/hr/employees/${oldEmp.data.id}`, 'PUT', { ...oldEmp.data, firstName: 'Grat', lastName: 'Veteran', status: 'INACTIVE' });
mem = (await admin('/benefits/gratuity/members')).data.find(x => x.employee_id === oldEmp.data.id);
ok('HR status INACTIVE moves member to EXIT_PENDING', up.status === 200 && mem?.member_status === 'EXIT_PENDING', `${up.status} ${mem?.member_status}`);
up = await admin(`/hr/employees/${oldEmp.data.id}`, 'PUT', { ...oldEmp.data, firstName: 'Grat', lastName: 'Veteran', status: 'ACTIVE' });
mem = (await admin('/benefits/gratuity/members')).data.find(x => x.employee_id === oldEmp.data.id);
ok('HR status ACTIVE again reactivates the member', mem?.member_status === 'ACTIVE');

/* ---------- G2: modify gratuity ---------- */
const before = (await admin(`/benefits/gratuity/calculate?employeeId=${E2.id}&asOf=${new Date().toISOString().slice(0, 10)}`)).data;
r = await admin('/benefits/gratuity/modifications', 'POST', { employeeId: E2.id, kind: 'AMOUNT', value: 1500, reason: '' });
ok('modification needs a reason', r.status === 400);
r = await admin('/benefits/gratuity/modifications', 'POST', { employeeId: E2.id, kind: 'AMOUNT', value: 1500, reason: 'Board-approved top-up' });
const A1 = r.data?.adjustment;
ok('AMOUNT +1500 recorded with before/after', r.status === 200 && near(A1.new_amount - A1.previous_amount, 1500, 0.05), r.json?.error ?? JSON.stringify(A1 && { p: A1.previous_amount, n: A1.new_amount }));
r = await admin('/benefits/gratuity/modifications', 'POST', { employeeId: E2.id, kind: 'SERVICE_DAYS', value: 365, reason: 'Prior service with group company' });
ok('SERVICE_DAYS +365 adds a year of service', r.status === 200 && near(r.data.calculation.serviceYears, before.serviceYears + 1, 0.02), JSON.stringify(r.data?.calculation && { y: r.data.calculation.serviceYears, b: before.serviceYears }));
r = await admin('/benefits/gratuity/modifications', 'POST', { employeeId: E2.id, kind: 'WAGE_OVERRIDE', value: 20000, reason: 'Last drawn wage per contract' });
ok('WAGE_OVERRIDE changes the wage used', r.status === 200 && r.data.calculation.wage === 20000 && r.data.calculation.wageOverridden);
r = await admin('/benefits/gratuity/modifications', 'POST', { employeeId: E2.id, kind: 'SERVICE_DAYS', value: 1.5, reason: 'Half day' });
ok('fractional service days rejected', r.status === 400);
r = await admin('/benefits/gratuity/modifications', 'POST', { employeeId: E2.id, kind: 'AMOUNT', value: 100, reason: 'Future', effectiveDate: '2099-01-01' });
ok('future-dated modification rejected', r.status === 400);
r = await admin(`/benefits/gratuity/modifications/${A1.id}`, 'POST', { action: 'reverse', reason: 'Entered twice' });
const afterRev = r.data?.calculation;
ok('reversing a modification removes its effect (history kept)', r.status === 200 && near(afterRev.adjustmentsAmount, 0), JSON.stringify(afterRev && { a: afterRev.adjustmentsAmount }));
r = await admin(`/benefits/gratuity/modifications/${A1.id}`, 'POST', { action: 'reverse', reason: 'Again' });
ok('cannot reverse twice (409)', r.status === 409);
r = await admin(`/benefits/gratuity/modifications?employeeId=${E2.id}`);
ok('audit trail lists all modifications incl. reversed', r.data?.length === 3 && r.data.some(a => !a.is_active && /Entered twice/.test(a.reversed_by)));
r = await cashier('/benefits/gratuity/modifications', 'POST', { employeeId: E2.id, kind: 'AMOUNT', value: 1, reason: 'hack' });
ok('non-admin cannot modify (403)', r.status === 403);

/* ---------- G5: gratuity trustee board ---------- */
const pfT = (await admin('/benefits/cpf/trustees', 'POST', { name: 'PF Only Trustee', board_role: 'CHAIRMAN', sign_order: 1 })).data;
r = await admin('/benefits/gratuity/trustees', 'POST', { name: 'Bad', sign_documents: ['PROFIT'] });
ok('gratuity trustee cannot get PF-only documents', r.status === 400, r.json?.error);
const G1 = (await admin('/benefits/gratuity/trustees', 'POST', { name: 'G Chair', board_role: 'CHAIRMAN', email: 'gchair@gr.local', sign_order: 1, signature: 'data:image/png;base64,iVBORw0KGgo=' })).data;
const G2 = (await admin('/benefits/gratuity/trustees', 'POST', { name: 'G Secretary', board_role: 'MEMBER_SECRETARY', sign_order: 2 })).data;
const G3 = (await admin('/benefits/gratuity/trustees', 'POST', { name: 'G Settlement Only', board_role: 'TRUSTEE', sign_order: 3, sign_documents: ['GRATUITY_SETTLEMENT'] })).data;
ok('gratuity board configured (3 trustees, fund = GRATUITY)', [G1, G2, G3].every(t => t?.fund === 'GRATUITY'));
r = await admin('/benefits/gratuity/trustees');
ok('gratuity board list excludes PF trustees', r.data.trustees.length === 3 && !r.data.trustees.some(t => t.id === pfT.id));
r = await admin('/benefits/cpf/trustees');
ok('PF board list excludes gratuity trustees', r.data.some(t => t.id === pfT.id) && !r.data.some(t => t.fund === 'GRATUITY'));
r = await admin('/benefits/gratuity/trustees?doc=GRATUITY_STATEMENT&asOf=2025-12-31');
ok('statement signatories = G Chair + G Secretary in order', r.data.map(t => t.name).join('|') === 'G Chair|G Secretary');
r = await admin(`/benefits/cpf/trustees/${G1.id}`, 'DELETE');
ok('PF route cannot delete a gratuity trustee (404)', r.status === 404);
r = await admin(`/benefits/gratuity/trustees/${G2.id}`, 'PUT', { name: 'G Secretary', board_role: 'MEMBER_SECRETARY', sign_order: 2, designation: 'HR Director' });
ok('gratuity trustee updated', r.data?.designation === 'HR Director');

/* ---------- G3: yearly statement + notification ---------- */
r = await admin('/benefits/gratuity/statements', 'POST', { action: 'generate', fiscalYear: 2025 });
const S = r.data?.statement;
ok('FY2025 statement generated (DRAFT)', r.status === 200 && S?.status === 'DRAFT' && S.members >= 3, r.json?.error);
const L1 = r.data.lines.find(l => l.employee_id === E1.id);
ok('statement line = accrued gratuity at fiscal year end', L1 && near(L1.accrued, exp1, 1) && near(L1.increase, L1.accrued), JSON.stringify(L1 && { a: L1.accrued, i: L1.increase }));
r = await admin('/benefits/gratuity/statements', 'POST', { action: 'generate', fiscalYear: 2025 });
ok('one statement per year (409)', r.status === 409);
r = await admin('/benefits/gratuity/statements', 'POST', { action: 'publish', id: S.id });
ok('cannot publish before gratuity board approval', r.status === 409);
r = await admin('/benefits/gratuity/statements', 'POST', { action: 'sign', id: S.id, trusteeId: pfT.id });
ok('PF trustee cannot sign gratuity statement', r.status === 404, r.json?.error);
r = await admin('/benefits/gratuity/statements', 'POST', { action: 'sign', id: S.id, trusteeId: G3.id });
ok('trustee not authorised for statements cannot sign (403)', r.status === 403);
r = await gTrustee('/benefits/gratuity/statements', 'POST', { action: 'sign', id: S.id, comment: 'Reviewed' });
ok('gratuity chair signs via own login (1 of 2)', r.status === 200 && r.data.signatures === 1 && r.data.statement.status === 'DRAFT', r.json?.error);
r = await gTrustee('/benefits/gratuity/statements', 'POST', { action: 'sign', id: S.id });
ok('same trustee cannot sign twice (409)', r.status === 409);
r = await admin('/benefits/gratuity/statements', 'POST', { action: 'sign', id: S.id, trusteeId: G2.id });
ok('second signature approves', r.data?.statement?.status === 'APPROVED');
r = await admin('/benefits/gratuity/statements', 'POST', { action: 'publish', id: S.id });
ok('published and every member notified', r.data?.statement?.status === 'PUBLISHED' && r.data.notified === S.members, r.json?.error);
r = await admin(`/benefits/notifications?employeeId=${E1.id}`);
const n = (r.data ?? []).find(x => x.type === 'GRATUITY_YEARLY');
ok('yearly gratuity notification has amount, service, wage and resignation value', n && /FY 2025/.test(n.title) && n.message.includes(L1.accrued.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })) && /resigned/.test(n.message), n?.message);
r = await admin('/benefits/gratuity/statements', 'POST', { action: 'notify', id: S.id });
ok('notification can be re-sent', r.data?.notified === S.members);
r = await admin(`/benefits/gratuity/statements/${S.id}`, 'DELETE');
ok('published statement cannot be deleted', r.status === 409);
// Next year shows the change vs last year
await admin('/benefits/gratuity/policies/' + P1.id, 'PUT', { ...POLICY, min_signatures: 0 });
r = await admin('/benefits/gratuity/statements', 'POST', { action: 'generate', fiscalYear: 2026 });
const L1b = r.data?.lines?.find(l => l.employee_id === E1.id);
ok('FY2026 line shows previous accrued and increase', L1b && near(L1b.previous_accrued, L1.accrued) && near(L1b.increase, L1b.accrued - L1.accrued), JSON.stringify(L1b && { p: L1b.previous_accrued, i: L1b.increase }));
r = await admin('/benefits/gratuity/statements', 'POST', { action: 'publish', id: r.data.statement.id });
ok('with 0 required signatures a draft can be published directly', r.data?.statement?.status === 'PUBLISHED', r.json?.error);

/* ---------- settlement of a leaver ---------- */
const m3 = (await admin('/benefits/gratuity/members')).data.find(x => x.employee_id === E3.id);
const calc3 = (await admin(`/benefits/gratuity/calculate?employeeId=${E3.id}&asOf=2026-06-30&reason=RESIGNATION`)).data;
r = await admin(`/benefits/gratuity/members/${m3.member_id}`, 'POST', { action: 'settle', exitDate: '2026-06-30', reason: 'RESIGNATION' });
ok('settlement uses the resignation scale and closes membership', r.status === 200 && r.data.member.status === 'EXITED' && near(r.data.member.settlement_amount, calc3.amount), r.json?.error);
r = await admin('/benefits/gratuity/modifications', 'POST', { employeeId: E3.id, kind: 'AMOUNT', value: 10, reason: 'After exit' });
ok('no modifications after settlement (409)', r.status === 409);

/* ---------- combined PF + gratuity slip uses the gratuity policy ---------- */
r = await admin(`/benefits/reports/pf-gratuity?asOf=2025-12-31&employeeId=${E1.id}`);
ok('PF + gratuity slip gratuity equals the gratuity policy calculation', near(r.data?.rows?.[0]?.gratuity, exp1, 1), `${r.data?.rows?.[0]?.gratuity} vs ${exp1}`);

/* ---------- security ---------- */
r = await fetch(BASE + '/api/v1/benefits/gratuity/members');
ok('unauthenticated -> 401', r.status === 401);
const other = mk(await new SignJWT({ userId: 'x', role: 'TENANT_ADMIN', email: 'o@x', tenantId: '336eaf82-a524-4b0a-9326-7197b1e5459e' }).setProtectedHeader({ alg: 'HS256' }).setIssuedAt().setExpirationTime('10m').sign(secret));
r = await other(`/benefits/gratuity/statements/${S.id}`);
ok('other tenant cannot read the statement (404)', r.status === 404);
r = await admin('/benefits/gratuity/nope');
ok('unknown section 404', r.status === 404);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
