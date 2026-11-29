/**
 * Employee <-> login link checks against the real database (demo tenant, throwaway rows).
 * Run: npm run test:employee-user
 */
import 'dotenv/config';
import { randomUUID } from 'crypto';
import { pgPool } from '../src/lib/db';
import { resolveUserLink, employeeForUser, EmployeeUserError } from '../src/lib/hr/employee-user';

let failures = 0;
const check = (ok: unknown, msg: string) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`); if (!ok) failures++; };
const q = (sql: string, p: unknown[] = []) => pgPool.query(sql, p);
const rejects = async (p: Promise<unknown>, status: number) => {
  try { await p; return false; } catch (e) { return e instanceof EmployeeUserError && e.status === status; }
};

async function main() {
  await q(`ALTER TABLE employees ADD COLUMN IF NOT EXISTS user_id text`);
  await q(`CREATE UNIQUE INDEX IF NOT EXISTS employees_tenant_user_uq ON employees (tenant_id, user_id) WHERE user_id IS NOT NULL`);
  const admin = (await q(`SELECT id, tenant_id FROM users WHERE email = 'owner@demo-client.com'`)).rows[0];
  if (!admin) throw new Error('demo tenant admin not found');
  const tenant = admin.tenant_id as string;
  const other = (await q(`SELECT id FROM tenants WHERE id <> $1 LIMIT 1`, [tenant])).rows[0]?.id as string | undefined;

  const tag = `eu-${Date.now()}`;
  const u1 = randomUUID(), u2 = randomUUID(), uX = randomUUID();
  const e1 = randomUUID(), e2 = randomUUID();
  try {
    await q(`INSERT INTO users (id, tenant_id, email, password_hash, role) VALUES ($1,$2,$3,'x','TENANT_USER'), ($4,$2,$5,'x','TENANT_USER')`,
      [u1, tenant, `${tag}-1@example.com`, u2, `${tag}-2@example.com`]);
    if (other) await q(`INSERT INTO users (id, tenant_id, email, password_hash, role) VALUES ($1,$2,$3,'x','TENANT_USER')`, [uX, other, `${tag}-x@example.com`]);
    await q(`INSERT INTO employees (id, tenant_id, first_name, last_name, status) VALUES ($1,$3,'Link','One','ACTIVE'), ($2,$3,'Link','Two','ACTIVE')`, [e1, e2, tenant]);

    check((await resolveUserLink(tenant, e1, '')) === null, 'empty user id unlinks');
    check((await resolveUserLink(tenant, e1, u1)) === u1, 'same-tenant login accepted');
    await q(`UPDATE employees SET user_id = $1 WHERE id = $2`, [u1, e1]);
    check((await resolveUserLink(tenant, e1, u1)) === u1, 're-saving the same employee keeps its login');
    check(await rejects(resolveUserLink(tenant, e2, u1), 409), 'login already linked to another employee rejected (409)');
    check(await rejects(resolveUserLink(tenant, null, u1), 409), 'new employee cannot take a linked login (409)');
    check(await rejects(resolveUserLink(tenant, e2, randomUUID()), 400), 'unknown login rejected');
    if (other) check(await rejects(resolveUserLink(tenant, e2, uX), 400), 'login from another company rejected');
    check((await employeeForUser(tenant, u1))?.id === e1, 'employeeForUser finds the linked employee');
    check((await employeeForUser(tenant, u2)) === null, 'unlinked login has no employee');
    let dbBlocked = false;
    try { await q(`UPDATE employees SET user_id = $1 WHERE id = $2`, [u1, e2]); } catch { dbBlocked = true; }
    check(dbBlocked, 'database unique index blocks double links');
  } finally {
    await q(`DELETE FROM employees WHERE id = ANY($1)`, [[e1, e2]]);
    await q(`DELETE FROM users WHERE id = ANY($1)`, [[u1, u2, uX]]);
  }
  console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
  await pgPool.end();
  process.exit(failures ? 1 : 0);
}

main().catch(e => { console.error(e); process.exit(1); });
