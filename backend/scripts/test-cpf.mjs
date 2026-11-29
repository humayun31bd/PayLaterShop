// End-to-end test for the Contributory Provident Fund (CPF 1-10).
// Run ONLY against a backend started on a COPY of the DB:
//   set SQLITE_DB_PATH=<copy> && node scripts/test-cpf.mjs http://localhost:3456
import { SignJWT } from 'jose';
import Database from 'better-sqlite3';

const BASE = process.argv[2] || 'http://localhost:3456';
const DB_PATH = process.env.SQLITE_DB_PATH;
if (!/localhost|127\.0\.0\.1/.test(BASE) || !DB_PATH || /[\\/]backend[\\/]sqlite\.db$/i.test(DB_PATH)) { console.error('Run against localhost with SQLITE_DB_PATH pointing at a DB COPY.'); process.exit(2); }
const secret = new TextEncoder().encode(process.env.SESSION_SECRET || 'super-secret-key-for-local-dev-only-change-in-prod');
const TENANT = 'tenant-grocery-01';
const tok = (role, extra = {}) => new SignJWT({ userId: 'cpf-' + role, role, email: `${role.toLowerCase()}@cpf.local`, tenantId: TENANT, ...extra })
  .setProtectedHeader({ alg: 'HS256' }).setIssuedAt().setExpirationTime('30m').sign(secret);

let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? '  ' + x : ''}`); };
const mk = t => async (path, method = 'GET', body) => {
  const r = await fetch(BASE + '/api/v1' + path, { method, headers: { Authorization: `Bearer ${t}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch { /* csv */ }
  return { status: r.status, json, text, data: json?.data };
};
const near = (a, b, eps = 0.011) => Math.abs(Number(a) - Number(b)) < eps;
const r2 = n => Math.round((n + Number.EPSILON) * 100) / 100;

const admin = mk(await tok('TENANT_ADMIN'));
const cashier = mk(await tok('TENANT_USER'));
const trusteeUser = mk(await tok('PF_TRUSTEE', { email: 'chair@cpf.local' }));

const db = new Database(DB_PATH);
const emps = db.prepare(`SELECT id, first_name, email, basic_salary, COALESCE(housing_allowance,0) h, COALESCE(transport_allowance,0) t, COALESCE(other_allowance,0) o, joining_date
  FROM employees WHERE tenant_id = ? AND status = 'ACTIVE' AND basic_salary >= 5000 AND joining_date IS NOT NULL AND joining_date < strftime('%s','2023-01-01')
  ORDER BY basic_salary DESC LIMIT 4`).all(TENANT);
if (emps.length < 4) { console.error('Need >= 4 employees who joined before 2023 in the test DB'); process.exit(2); }
const [E1, E2, E3, E4] = emps;
const gross = e => r2(e.basic_salary + e.h + e.t + e.o);
const yearsAt = (e, d) => (Date.parse(d) - (e.joining_date > 1e12 ? e.joining_date : e.joining_date * 1000)) / (365.25 * 86400000);
// Clean slate for the CPF scenario on this copy (fiscal years 2024/2025 only).
db.prepare(`DELETE FROM benefit_pf_transactions WHERE tenant_id = ? AND txn_date BETWEEN '2024-01-01' AND '2025-12-31'`).run(TENANT);
db.close();

/* ---------- CPF 1 + 2: PF rules and policy rules ---------- */
let r = await cashier('/benefits/cpf/rules', 'POST', { effective_from: '2024-01-01' });
ok('non-admin cannot create PF rules (403)', r.status === 403);
r = await admin('/benefits/cpf/rules', 'POST', { effective_from: '2024-01-01', vesting: [{ years: 0, percent: 50 }, { years: 3, percent: 20 }] });
ok('decreasing vesting schedule rejected', r.status === 400 && /cannot decrease/.test(r.json?.error), r.json?.error);
r = await admin('/benefits/cpf/rules', 'POST', { effective_from: '2024-01-01', employee_rate: 20, min_employee_rate: 5, max_employee_rate: 15 });
ok('standard rate outside voluntary range rejected', r.status === 400, r.json?.error);
const RULE = {
  effective_from: '2024-01-01', eligibility_months: 3, auto_enroll: true, contribution_basis: 'GROSS', employee_rate: 10, employer_rate: 10,
  min_employee_rate: 5, max_employee_rate: 15, employer_matches_voluntary: false, max_monthly_contribution: 0,
  profit_method: 'AVERAGE_BALANCE', default_profit_rate: 8, fiscal_year_start_month: 1,
  vesting: [{ years: 0, percent: 0 }, { years: 3, percent: 50 }, { years: 5, percent: 100 }], forfeiture_to: 'FUND',
  withdrawal_max_percent: 50, loan_max_percent: 80, min_signatures: 2, notes: 'Trust deed 2024',
};
r = await admin('/benefits/cpf/rules', 'POST', RULE);
const ruleId = r.data?.id;
ok('admin creates CPF rule (GROSS basis, 10/10, voluntary 5-15, 8% profit, vesting 0/50/100)', r.status === 200 && r.data.contribution_basis === 'GROSS' && JSON.parse(r.data.vesting).length === 3, r.json?.error);
r = await admin('/benefits/cpf/rules', 'POST', RULE);
ok('duplicate effective date rejected (409)', r.status === 409);
r = await admin('/benefits/cpf/rules?asOf=2025-06-30');
ok('rule in force on 2025-06-30 is the 2024 rule', r.data?.current?.id === ruleId && r.data.rules.length >= 1);
r = await admin('/benefits/cpf/rules?asOf=2023-06-30');
ok('before any rule: legacy PF settings apply', r.data?.current?.synthesized === true);

r = await admin('/benefits/cpf/gratuity', 'PUT', { method: 'MONTHS_PER_YEAR', basis: 'BASIC', months_per_year: 1, partial_year: 'COMPLETED', min_service_years: 1, max_months: 0 });
ok('gratuity rule saved', r.status === 200 && r.data.method === 'MONTHS_PER_YEAR', r.json?.error);
r = await admin(`/benefits/cpf/gratuity?employeeId=${E1.id}&asOf=2025-12-31`);
const expGr = r2(Math.floor(yearsAt(E1, '2025-12-31')) * E1.basic_salary);
ok('gratuity = completed years x 1 month basic', near(r.data?.calculation?.amount, expGr), `${r.data?.calculation?.amount} vs ${expGr}`);

/* ---------- members ---------- */
r = await admin('/benefits/cpf/members', 'POST', { employeeId: E1.id, joinDate: '2024-01-01', employeeRate: 20 });
ok('voluntary rate outside 5-15% rejected', r.status === 400, r.json?.error);
r = await admin('/benefits/cpf/members', 'POST', { employeeId: E1.id, joinDate: '2024-01-01', employeeRate: 12, nomineeName: 'Spouse', nomineeRelation: 'Wife' });
ok('E1 enrolled with voluntary 12%', r.status === 200 && r.data.employee_rate === 12 && /^PF-\d{5}$/.test(r.data.member_no), r.json?.error);
r = await admin('/benefits/cpf/members', 'POST', { employeeId: E1.id });
ok('double enrolment rejected (409)', r.status === 409);

/* ---------- contributions under the rule (2025) ---------- */
for (let m = 1; m <= 12; m++) {
  r = await admin('/benefits/cpf/contributions', 'POST', { period: `2025-${String(m).padStart(2, '0')}` });
  if (r.status !== 200) { ok(`post contributions 2025-${m}`, false, r.json?.error); break; }
}
ok('12 months of 2025 contributions posted', r.status === 200, JSON.stringify(r.data && { e: r.data.employees, t: r.data.total }));
r = await admin('/benefits/cpf/contributions', 'POST', { period: '2025-12' });
ok('contributions idempotent per month (409)', r.status === 409);
r = await admin('/benefits/cpf/contributions', 'POST', { period: '2025-13' });
ok('invalid period rejected', r.status === 400);
const ownM = r2(gross(E1) * 0.12), compM = r2(gross(E1) * 0.10);
let b1 = (await admin(`/benefits/cpf/balance?employeeId=${E1.id}&asOf=2025-12-31`)).data;
ok('E1 own = 12 x 12% of gross, company = 12 x 10% of gross', near(b1?.OWN, ownM * 12, 0.05) && near(b1?.COMPANY, compM * 12, 0.05), JSON.stringify(b1));
r = await admin('/benefits/cpf/members');
const m2 = r.data?.find(x => x.employee_id === E2.id);
ok('eligible employees auto-enrolled by the rule', m2?.member_no && m2.member_status === 'ACTIVE', JSON.stringify(m2 && { n: m2.member_no }));
const b2before = (await admin(`/benefits/cpf/balance?employeeId=${E2.id}&asOf=2025-12-31`)).data;
ok('E2 standard 10% + 10% of gross', near(b2before?.OWN, r2(gross(E2) * 0.10) * 12, 0.05) && near(b2before?.COMPANY, r2(gross(E2) * 0.10) * 12, 0.05));

/* ---------- CPF 3: trustee board and signatories ---------- */
r = await admin('/benefits/cpf/trustees', 'POST', { name: 'Bad Mail', email: 'nope' });
ok('invalid trustee email rejected', r.status === 400);
r = await admin('/benefits/cpf/trustees', 'POST', { name: 'Bad Sig', signature: 'javascript:alert(1)' });
ok('non-image signature rejected', r.status === 400);
const T1 = (await admin('/benefits/cpf/trustees', 'POST', { name: 'Amina Chair', designation: 'CFO', board_role: 'CHAIRMAN', email: 'chair@cpf.local', sign_order: 1, signature: 'data:image/png;base64,iVBORw0KGgo=' })).data;
const T2 = (await admin('/benefits/cpf/trustees', 'POST', { name: 'Omar Secretary', designation: 'HR Head', board_role: 'MEMBER_SECRETARY', sign_order: 2 })).data;
const T3 = (await admin('/benefits/cpf/trustees', 'POST', { name: 'Sara Trustee', board_role: 'EMPLOYEE_REP', sign_order: 3, sign_documents: ['SLIP'] })).data;
const T4 = (await admin('/benefits/cpf/trustees', 'POST', { name: 'Old Trustee', board_role: 'TRUSTEE', sign_order: 4, valid_to: '2023-12-31' })).data;
ok('4 trustees configured', [T1, T2, T3, T4].every(t => t?.id));
r = await admin('/benefits/cpf/trustees?doc=PROFIT&asOf=2025-12-31');
ok('PROFIT signatories = chair + secretary in order (doc + validity filters)', r.data?.map(t => t.name).join('|') === 'Amina Chair|Omar Secretary', r.data?.map(t => t.name).join('|'));
r = await admin('/benefits/cpf/trustees?doc=SLIP&asOf=2025-12-31');
ok('SLIP signatories include employee rep', r.data?.length === 3);
r = await admin(`/benefits/cpf/trustees/${T2.id}`, 'PUT', { name: 'Omar Secretary', designation: 'HR Director', board_role: 'MEMBER_SECRETARY', sign_order: 2 });
ok('trustee updated', r.data?.designation === 'HR Director');

/* ---------- CPF 6 prerequisites: yearly profit (calculated) ---------- */
r = await admin('/benefits/cpf/profit', 'POST', { action: 'calculate', fiscalYear: 2025 });
const D = r.data?.declaration;
ok('FY2025 profit calculated as DRAFT at rule rate 8%', r.status === 200 && D?.status === 'DRAFT' && D.rate === 8 && D.source === 'CALCULATED', r.json?.error);
const L1 = r.data?.lines?.find(l => l.employee_id === E1.id);
const expBasis = r2((ownM + compM) * 78 / 12); // month-end balances k*(own+comp), k=1..12 -> average 6.5 months
ok('E1 basis = average month-end balance, profit = 8% of it', L1 && near(L1.basis_balance, expBasis, 0.1) && near(L1.profit, r2(L1.basis_balance * 0.08)), JSON.stringify(L1 && { b: L1.basis_balance, p: L1.profit, exp: expBasis }));
ok('profit split own/company by fund share', L1 && near(L1.profit_own + L1.profit_company, L1.profit) && near(L1.profit_own / L1.profit, 12 / 22, 0.01));
r = await admin('/benefits/cpf/profit', 'POST', { action: 'calculate', fiscalYear: 2025 });
ok('second declaration for same year rejected (409)', r.status === 409);
r = await admin('/benefits/cpf/profit', 'POST', { action: 'post', id: D.id });
ok('cannot post before trustee approval', r.status === 409 && /APPROVED/.test(r.json?.error));
r = await admin('/benefits/cpf/profit', 'POST', { action: 'sign', id: D.id, trusteeId: T3.id });
ok('trustee not authorised for PROFIT cannot sign (403)', r.status === 403, r.json?.error);
r = await admin('/benefits/cpf/profit', 'POST', { action: 'sign', id: D.id, trusteeId: T4.id });
ok('expired trustee cannot sign (403)', r.status === 403, r.json?.error);
r = await trusteeUser('/benefits/cpf/profit', 'POST', { action: 'sign', id: D.id, comment: 'Checked against audited accounts' });
ok('chair signs via own PF_TRUSTEE login (1 of 2, still DRAFT)', r.status === 200 && r.data.declaration.status === 'DRAFT' && r.data.signatures === 1, r.json?.error);
r = await admin('/benefits/cpf/profit', 'POST', { action: 'sign', id: D.id, trusteeId: T1.id });
ok('same trustee cannot sign twice (409)', r.status === 409);
// Modify a DRAFT line resets signatures
r = await admin('/benefits/cpf/profit', 'POST', { action: 'modify', id: D.id, employeeId: E2.id, profit: 1000, reason: 'Board decision' });
ok('modifying a draft line resets signatures (board must re-sign)', r.status === 200 && r.data.declaration.approvals.length === 0 && r.data.lines.find(l => l.employee_id === E2.id).profit === 1000, r.json?.error);
await trusteeUser('/benefits/cpf/profit', 'POST', { action: 'sign', id: D.id });
r = await admin('/benefits/cpf/profit', 'POST', { action: 'sign', id: D.id, trusteeId: T2.id });
ok('second signature makes it APPROVED', r.data?.declaration?.status === 'APPROVED', r.json?.error);
r = await admin('/benefits/cpf/profit', 'POST', { action: 'post', id: D.id });
ok('posted: status POSTED and members notified', r.data?.declaration?.status === 'POSTED' && r.data.notified >= 2, r.json?.error);
b1 = (await admin(`/benefits/cpf/balance?employeeId=${E1.id}&asOf=2025-12-31`)).data;
ok('E1 profit credited to PROFIT_OWN/PROFIT_COMPANY on 2025-12-31', near(b1.PROFIT_OWN, L1.profit_own) && near(b1.PROFIT_COMPANY, L1.profit_company), JSON.stringify(b1));
r = await admin(`/benefits/cpf/profit/${D.id}`, 'DELETE');
ok('posted declaration cannot be deleted', r.status === 409);

/* ---------- signatures optional when the rule requires 0 ---------- */
await admin(`/benefits/cpf/rules/${ruleId}`, 'PUT', { ...RULE, min_signatures: 0 });
r = await admin('/benefits/cpf/profit', 'POST', { action: 'upload', fiscalYear: 2026, rows: [{ employeeId: E1.id, profit: 0 }], dryRun: false });
const D0 = r.data?.declaration;
r = await admin('/benefits/cpf/profit', 'POST', { action: 'post', id: D0?.id });
ok('with 0 required signatures a draft can be posted directly', r.status === 200 && r.data?.declaration?.status === 'POSTED', r.json?.error);
await admin(`/benefits/cpf/rules/${ruleId}`, 'PUT', RULE);

/* ---------- CPF 6: yearly profit + balance notification ---------- */
r = await admin(`/benefits/notifications?employeeId=${E1.id}`);
const n1 = (r.data ?? []).find(n => n.type === 'PF_YEARLY_PROFIT' && /FY 2025/.test(n.title));
ok('E1 got yearly PF profit + balance notification', n1 && /FY 2025/.test(n1.title) && n1.message.includes(L1.profit.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })) && /total/.test(n1.message), n1?.message);
ok('notification uses email channel when employee has email', !E1.email || n1?.channel === 'EMAIL');
r = await admin('/benefits/cpf/profit', 'POST', { action: 'notify', id: D.id });
ok('notification can be re-sent', r.data?.notified >= 2);

/* ---------- CPF 5: modify PF profit after posting ---------- */
r = await admin('/benefits/cpf/profit', 'POST', { action: 'modify', id: D.id, employeeId: E1.id, profit: r2(L1.profit + 100), reason: '' });
ok('profit modification needs a reason', r.status === 400);
r = await admin('/benefits/cpf/profit', 'POST', { action: 'modify', id: D.id, employeeId: E1.id, profitOwn: r2(L1.profit_own + 60), profitCompany: r2(L1.profit_company + 40), reason: 'Audit correction' });
const b1m = (await admin(`/benefits/cpf/balance?employeeId=${E1.id}`)).data;
ok('posted profit modified: +60 own, +40 company via audited adjustments', r.status === 200 && near(b1m.PROFIT_OWN, L1.profit_own + 60) && near(b1m.PROFIT_COMPANY, L1.profit_company + 40), r.json?.error ?? JSON.stringify(b1m));
r = await admin('/benefits/cpf/profit', 'POST', { action: 'modify', id: D.id, employeeId: E1.id, profitOwn: r2(L1.profit_own + 60), profitCompany: r2(L1.profit_company + 40), reason: 'Again' });
ok('same modification twice is a no-op (409, no double posting)', r.status === 409);
r = await admin('/benefits/cpf/profit', 'POST', { action: 'modify', id: D.id, employeeId: E1.id, profitOwn: L1.profit_own, profitCompany: L1.profit_company, reason: 'Revert' });
const b1r = (await admin(`/benefits/cpf/balance?employeeId=${E1.id}`)).data;
ok('modification can be reverted exactly', near(b1r.PROFIT_OWN, L1.profit_own) && near(b1r.PROFIT_COMPANY, L1.profit_company));

/* ---------- CPF 5: modify PF balance ---------- */
r = await admin('/benefits/cpf/adjustments', 'POST', { employeeId: E2.id, component: 'OWN', mode: 'ADJUST', amount: 250, reason: '' });
ok('balance modification needs a reason', r.status === 400);
r = await admin('/benefits/cpf/adjustments', 'POST', { employeeId: E2.id, component: 'OWN', mode: 'ADJUST', amount: 250, reason: 'Missed Feb contribution', date: '2025-12-31' });
ok('ADJUST +250 own', r.status === 200 && near(r.data.adjustment.amount, 250), r.json?.error);
const b2 = (await admin(`/benefits/cpf/balance?employeeId=${E2.id}`)).data;
r = await admin('/benefits/cpf/adjustments', 'POST', { employeeId: E2.id, component: 'COMPANY', mode: 'SET', amount: r2(b2.COMPANY - 100), reason: 'Correct employer share' });
ok('SET company balance (posts the -100 difference)', r.status === 200 && near(r.data.adjustment.amount, -100) && near(r.data.balances.COMPANY, b2.COMPANY - 100), r.json?.error);
r = await admin('/benefits/cpf/adjustments', 'POST', { employeeId: E2.id, component: 'COMPANY', mode: 'ADJUST', amount: -(b2.COMPANY + 1000), reason: 'Too much' });
ok('cannot make a component negative (409)', r.status === 409);
r = await admin('/benefits/cpf/adjustments', 'POST', { employeeId: E2.id, component: 'OWN', mode: 'ADJUST', amount: 10, reason: 'Future', date: '2099-01-01' });
ok('future-dated adjustment rejected', r.status === 400);
r = await admin(`/benefits/cpf/adjustments?employeeId=${E2.id}`);
ok('audit trail keeps previous/new values and user', r.data?.length >= 2 && r.data.every(a => a.reason && a.created_by && a.previous_value !== undefined && a.new_value !== undefined));

/* ---------- withdrawal limited by rule ---------- */
const own2 = (await admin(`/benefits/cpf/balance?employeeId=${E2.id}`)).data;
r = await admin('/benefits/cpf/transactions', 'POST', { employeeId: E2.id, type: 'WITHDRAWAL', amount: r2((own2.OWN + own2.PROFIT_OWN) * 0.6) });
ok('withdrawal above 50% of own fund rejected by rule', r.status === 409 && /50%/.test(r.json?.error), r.json?.error);
r = await admin('/benefits/pf', 'POST', { action: 'transaction', employeeId: E2.id, type: 'WITHDRAWAL', amount: r2((own2.OWN + own2.PROFIT_OWN) * 0.6) });
ok('legacy PF screen cannot bypass the withdrawal limit', r.status === 409 && /50%/.test(r.json?.error), r.json?.error);

/* ---------- PF loan limit from the rule caps the loan type ---------- */
await admin(`/benefits/cpf/rules/${ruleId}`, 'PUT', { ...RULE, loan_max_percent: 40 });
r = await admin('/benefits/loans/calculate', 'POST', { employeeId: E2.id, loanType: 'PF_LOAN', amount: 1000, installments: 12 });
const av = r.data?.pfAvailable, bal2 = (await admin(`/benefits/pf?employeeId=${E2.id}`)).data.balance;
ok('PF loan limited by the CPF rule (40% < loan type 80%)', near(av, r2(bal2 * 0.4)), `${av} vs 40% of ${bal2}`);
await admin(`/benefits/cpf/rules/${ruleId}`, 'PUT', RULE);

/* ---------- CPF 4: employee-wise profit upload (FY 2024) ---------- */
await admin('/benefits/cpf/transactions', 'POST', { employeeId: E3.id, type: 'OPENING', component: 'OWN', amount: 6000, date: '2024-01-31', reference: 'Migrated' });
await admin('/benefits/cpf/transactions', 'POST', { employeeId: E3.id, type: 'OPENING', component: 'COMPANY', amount: 4000, date: '2024-01-31', reference: 'Migrated' });
await admin('/benefits/cpf/transactions', 'POST', { employeeId: E4.id, type: 'OPENING', component: 'OWN', amount: 5000, date: '2024-02-29' });
const csv = ['Employee ID,Profit Own,Profit Company,Note', `${E3.id},300,200,Audited`, `${E4.id},250,,`, 'no-such-employee,10,5,', `${E3.id},1,1,dup`, `${E1.id},abc,,bad`].join('\r\n');
r = await admin('/benefits/cpf/profit', 'POST', { action: 'upload', fiscalYear: 2024, csv, dryRun: true });
ok('profit upload dry-run: 2 OK, 3 errors (unknown, duplicate, bad number)', r.data?.ok === 2 && r.data.failed === 3 && near(r.data.totalProfit, 750), JSON.stringify(r.data && { ok: r.data.ok, f: r.data.failed, t: r.data.totalProfit, e: r.data.results.filter(x => !x.ok).map(x => x.error) }));
ok('dry-run saved nothing', (await admin('/benefits/cpf/profit')).data.declarations.every(d => d.fiscal_year !== 2024));
r = await admin('/benefits/cpf/profit', 'POST', { action: 'upload', fiscalYear: 2024, csv, dryRun: false });
const DU = r.data?.declaration;
ok('profit upload commit creates a DRAFT FY2024 declaration (source UPLOAD)', DU?.status === 'DRAFT' && DU.source === 'UPLOAD' && near(DU.total_profit, 750) && DU.members === 2, r.json?.error);
const du = (await admin(`/benefits/cpf/profit/${DU.id}`)).data;
const l3 = du.lines.find(l => l.employee_id === E3.id), l4 = du.lines.find(l => l.employee_id === E4.id);
ok('uploaded split kept (E3 300/200); single amount split by fund share (E4 all own)', l3.profit_own === 300 && l3.profit_company === 200 && l4.profit_own === 250 && l4.profit_company === 0);
r = await admin('/benefits/cpf/profit', 'POST', { action: 'upload', fiscalYear: 2024, csv, dryRun: false });
ok('second upload for the same year rejected (409)', r.status === 409);
await trusteeUser('/benefits/cpf/profit', 'POST', { action: 'sign', id: DU.id });
await admin('/benefits/cpf/profit', 'POST', { action: 'sign', id: DU.id, trusteeId: T2.id });
r = await admin('/benefits/cpf/profit', 'POST', { action: 'post', id: DU.id });
ok('uploaded profit approved by board and posted', r.data?.declaration?.status === 'POSTED', r.json?.error);
const b3 = (await admin(`/benefits/cpf/balance?employeeId=${E3.id}&asOf=2024-12-31`)).data;
ok('E3 FY2024 closing = 6000 + 4000 + 500 profit', near(b3.total, 10500) && near(b3.PROFIT_OWN, 300) && near(b3.PROFIT_COMPANY, 200), JSON.stringify(b3));

/* ---------- reports 7-10 ---------- */
const identity = row => near(row.closing, r2(row.opening + row.own_contribution + row.company_contribution + row.profit + row.transfer_in + row.adjustments - row.withdrawals - row.forfeiture), 0.02);
r = await admin(`/benefits/reports/pf-slip?from=2025-01-01&to=2025-12-31&employeeId=${E1.id}`);
const s1 = r.data?.rows?.[0];
ok('Report 7: PF slip for E1 includes profit and closing balance', r.status === 200 && s1 && near(s1.own_contribution, ownM * 12, 0.05) && near(s1.profit, L1.profit) && identity(s1), JSON.stringify(s1 && { o: s1.own_contribution, p: s1.profit, c: s1.closing }));
const slip = r.data?.sections?.slips?.[E1.id];
ok('Report 7: printable slip has transactions, member no, vesting and SLIP signatories', slip?.transactions?.length >= 24 && slip.member_no && slip.vested_percent >= 0 && r.data.sections.signatories.length === 3);
ok('Report 7: vested % follows the rule (>=5y 100%, >=3y 50%)', s1.vested_percent === (yearsAt(E1, '2025-12-31') >= 5 ? 100 : yearsAt(E1, '2025-12-31') >= 3 ? 50 : 0));
r = await admin('/benefits/reports/pf-monthly?period=2025-03');
const mE1 = r.data?.rows?.find(x => x.employee_id === E1.id);
ok('Report 8: monthly statement Mar-2025 (opening = 2 months, +1 month contributions)', mE1 && near(mE1.opening, (ownM + compM) * 2, 0.05) && near(mE1.own_contribution, ownM) && near(mE1.company_contribution, compM) && identity(mE1), JSON.stringify(mE1 && { o: mE1.opening, c: mE1.closing }));
ok('Report 8: every row reconciles and totals add up', r.data.rows.every(identity) && near(r.data.totals.closing, r.data.rows.reduce((a, x) => a + x.closing, 0), 0.05));
r = await admin('/benefits/reports/pf-yearly?fiscalYear=2025');
const yE1 = r.data?.rows?.find(x => x.employee_id === E1.id);
ok('Report 9: yearly statement FY2025 with profit (own + company) and declaration', yE1 && near(yE1.profit_own, L1.profit_own) && near(yE1.profit_company, L1.profit_company) && r.data.sections.declaration?.status === 'POSTED' && r.data.sections.monthly.length === 12, JSON.stringify(yE1 && { po: yE1.profit_own, pc: yE1.profit_company }));
ok('Report 9: every row reconciles (incl. adjustments)', r.data.rows.every(identity));
ok('Report 9: month-wise closing of Dec equals yearly closing', near(r.data.sections.monthly[11].closing, r.data.totals.closing, 0.05), `${r.data.sections.monthly[11].closing} vs ${r.data.totals.closing}`);
r = await admin('/benefits/reports/pf-yearly?fiscalYear=2024');
const y3 = r.data?.rows?.find(x => x.employee_id === E3.id);
ok('Report 9: FY2024 shows uploaded profit and migrated opening', y3 && near(y3.profit, 500) && near(y3.transfer_in, 10000) && near(y3.closing, 10500) && identity(y3));
r = await admin(`/benefits/reports/pf-gratuity?asOf=2025-12-31&employeeId=${E1.id}`);
const g1 = r.data?.rows?.[0];
const gCalc = (await admin(`/benefits/cpf/gratuity?employeeId=${E1.id}&asOf=2025-12-31`)).data.calculation;
ok('Report 10: PF + gratuity combined slip (gratuity matches rule)', g1 && near(g1.gratuity, gCalc.amount) && near(g1.total_benefit, g1.pf_payable + g1.gratuity), JSON.stringify(g1 && { pf: g1.pf_payable, g: g1.gratuity, t: g1.total_benefit }));
ok('Report 10: PF payable = vested share minus PF loan', g1 && near(g1.pf_payable, Math.max(0, g1.vested_amount - g1.loan_outstanding)));
ok('Report 10: COMBINED signatories and slip section', r.data.sections.signatories.length === 2 && r.data.sections.slips[E1.id]);
r = await admin('/benefits/reports/pf-yearly?fiscalYear=2025&format=csv');
ok('CSV export of yearly statement', r.status === 200 && r.text.includes('Total Profit') && r.text.split('\n').length >= 3);
r = await admin('/benefits/reports/pf-slip?from=2025-12-31&to=2025-01-01');
ok('invalid date range rejected', r.status === 400);

/* ---------- exit with vesting / forfeiture ---------- */
const mem3 = (await admin('/benefits/cpf/members')).data.find(x => x.employee_id === E3.id);
const before3 = (await admin(`/benefits/cpf/balance?employeeId=${E3.id}`)).data;
r = await admin(`/benefits/cpf/members/${mem3.member_id}`, 'POST', { action: 'exit', exitDate: '2025-12-31', reason: 'Resigned' });
const pct3 = yearsAt(E3, '2025-12-31') >= 5 ? 100 : yearsAt(E3, '2025-12-31') >= 3 ? 50 : 0;
ok('exit forfeits the unvested company share per vesting rule', r.status === 200 && r.data.vestedPercent === pct3 && near(r.data.forfeited, r2((before3.COMPANY + before3.PROFIT_COMPANY) * (100 - pct3) / 100), 0.02), JSON.stringify(r.data ?? r.json));
r = await admin('/benefits/cpf/contributions', 'POST', { period: '2026-01' });
ok('exited member gets no further contributions', r.status === 200 && r.data.skipped.some(s => s.employeeId === E3.id && /exited/.test(s.reason)), JSON.stringify(r.data?.skipped?.slice(0, 3)));

/* ---------- integration with the existing PF / loan features ---------- */
const legacy = (await admin(`/benefits/pf?employeeId=${E1.id}`)).data;
const live = (await admin(`/benefits/cpf/balance?employeeId=${E1.id}`)).data;
ok('legacy PF balance (used by PF loans) equals CPF available balance', near(legacy.balance, live.available), `${legacy.balance} vs ${live.available}`);
r = await admin('/benefits/reports/pf-status');
const st1 = r.data?.rows?.find(x => x.employee_id === E1.id);
ok('existing PF status report includes profit and adjustments', st1 && near(st1.available_balance, live.available) && near(st1.total_fund, live.total), JSON.stringify(st1 && { a: st1.available_balance, t: st1.total_fund, live }));

/* ---------- security ---------- */
r = await fetch(BASE + '/api/v1/benefits/cpf/members');
ok('unauthenticated -> 401', r.status === 401);
r = await cashier('/benefits/cpf/adjustments', 'POST', { employeeId: E1.id, component: 'OWN', amount: 1, reason: 'hack' });
ok('non-admin cannot modify balances (403)', r.status === 403);
const other = mk(await new SignJWT({ userId: 'x', role: 'TENANT_ADMIN', email: 'o@x', tenantId: '336eaf82-a524-4b0a-9326-7197b1e5459e' }).setProtectedHeader({ alg: 'HS256' }).setIssuedAt().setExpirationTime('10m').sign(secret));
r = await other(`/benefits/cpf/profit/${D.id}`);
ok('other tenant cannot read the declaration (404)', r.status === 404);
r = await admin('/benefits/cpf/nope');
ok('unknown CPF section 404', r.status === 404);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
