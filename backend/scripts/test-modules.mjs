// End-to-end test for Settings > Modules & Features.
// Run against a backend started on a COPY of the DB:  node scripts/test-modules.mjs http://localhost:3456
import { SignJWT } from 'jose';

const BASE = process.argv[2] || 'http://localhost:3456';
const secret = new TextEncoder().encode(process.env.SESSION_SECRET || 'super-secret-key-for-local-dev-only-change-in-prod');
const TENANT = process.env.TEST_TENANT || 'tenant-grocery-01';

const token = (role, tenantId = TENANT) =>
  new SignJWT({ userId: 'module-test', role, email: `${role.toLowerCase()}@test.local`, tenantId })
    .setProtectedHeader({ alg: 'HS256' }).setIssuedAt().setExpirationTime('10m').sign(secret);

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => { cond ? pass++ : fail++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? '  ' + extra : ''}`); };
const call = async (tok, path, method = 'GET', body) => {
  const r = await fetch(BASE + '/api/v1' + path, {
    method,
    headers: { Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  let json = null; try { json = await r.json(); } catch { /* not json */ }
  return { status: r.status, json };
};
const sleep = ms => new Promise(r => setTimeout(r, ms));

const admin = await token('TENANT_ADMIN');
const user = await token('TENANT_USER');

// 0. Default: every module enabled (existing tenants keep all features)
let r = await call(admin, '/settings/modules');
ok('GET modules works', r.status === 200 && Array.isArray(r.json?.enabledModules), `status=${r.status}`);
const original = r.json?.enabledModules ?? [];
ok('default = all modules enabled (incl. benefits)', original.length === 6 && original.includes('benefits'), original.join(','));

const hrBefore = await call(admin, '/hr/employees');
const invBefore = await call(admin, '/invoices');
ok('HR API reachable before', hrBefore.status === 200, `status=${hrBefore.status}`);
const hrCount = Array.isArray(hrBefore.json) ? hrBefore.json.length : (hrBefore.json?.employees?.length ?? hrBefore.json?.data?.length ?? -1);

// 1. Validation + permissions
r = await call(user, '/settings/modules', 'PUT', { enabledModules: ['sales'] });
ok('non-admin cannot change modules', r.status === 403, `status=${r.status}`);
r = await call(admin, '/settings/modules', 'PUT', { enabledModules: [] });
ok('empty list rejected', r.status === 400, r.json?.error);
r = await call(admin, '/settings/modules', 'PUT', { enabledModules: ['sales', 'crm'] });
ok('unknown module rejected', r.status === 400, r.json?.error);
r = await call(admin, '/settings/modules', 'PUT', { enabledModules: 'sales' });
ok('non-array rejected', r.status === 400, r.json?.error);

// 2. "POS + Accounts only" preset
r = await call(admin, '/settings/modules', 'PUT', { enabledModules: ['sales', 'inventory', 'accounting'] });
ok('save POS + Accounts', r.status === 200 && r.json?.enabledModules?.join(',') === 'sales,inventory,accounting', JSON.stringify(r.json?.enabledModules));
await sleep(300);

for (const [path, mod] of [['/hr/employees', 'hr'], ['/hr/payroll', 'hr'], ['/procurement/bills', 'procurement'], ['/suppliers', 'procurement']]) {
  r = await call(admin, path);
  ok(`disabled ${mod}: ${path} -> 403`, r.status === 403 && r.json?.code === 'MODULE_DISABLED' && r.json?.module === mod, `status=${r.status}`);
}
for (const path of ['/invoices', '/accounting/accounts', '/settings/modules', '/settings/tenant', '/accounting/cost-centers']) {
  r = await call(admin, path);
  ok(`enabled/core: ${path} not blocked`, r.json?.code !== 'MODULE_DISABLED', `status=${r.status}`);
}

// 3. Other tenants are not affected
const other = await token('TENANT_ADMIN', '336eaf82-a524-4b0a-9326-7197b1e5459e');
r = await call(other, '/hr/employees');
ok('other tenant still has HR', r.json?.code !== 'MODULE_DISABLED', `status=${r.status}`);

// 4. Unauthenticated requests are left to each route's own auth
const anon = await fetch(BASE + '/api/v1/hr/employees');
ok('anonymous request not short-circuited by module check', anon.status !== 403 || (await anon.json().catch(() => ({}))).code !== 'MODULE_DISABLED', `status=${anon.status}`);

// 5. Re-enable everything: data is intact
r = await call(admin, '/settings/modules', 'PUT', { enabledModules: original });
ok('restore original modules', r.status === 200, JSON.stringify(r.json?.enabledModules));
await sleep(300);
const hrAfter = await call(admin, '/hr/employees');
const hrCountAfter = Array.isArray(hrAfter.json) ? hrAfter.json.length : (hrAfter.json?.employees?.length ?? hrAfter.json?.data?.length ?? -1);
ok('HR back after re-enable', hrAfter.status === 200, `status=${hrAfter.status}`);
ok('HR data intact (same employee count)', hrCountAfter === hrCount, `${hrCount} -> ${hrCountAfter}`);
const invAfter = await call(admin, '/invoices');
ok('invoices unchanged', invAfter.status === invBefore.status, `status=${invAfter.status}`);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
