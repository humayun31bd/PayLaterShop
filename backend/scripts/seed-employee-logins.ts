/**
 * Create a Self-Service login for every ACTIVE employee of a tenant that has no linked login yet.
 * Email = employee email, else emp-<code>@<tenant-slug>.local. Role EMPLOYEE (Self-Service only until an admin grants more
 * in Settings > Users > Menu Access). Shared password (default Emp@12345).
 * Idempotent: employees already linked are skipped; an existing user with the same email is linked instead of duplicated.
 *
 * Run: npm run seed:employee-logins -- <tenantId | owner email> [--password=Emp@12345]
 */
import 'dotenv/config';
import { randomUUID } from 'crypto';
import bcrypt from 'bcrypt';
import { pgPool } from '../src/lib/db';

const q = (sql: string, p: unknown[] = []) => pgPool.query(sql, p);
const args = process.argv.slice(2);
const tenantArg = args.find(a => !a.startsWith('--')) ?? '';
const PASSWORD = args.find(a => a.startsWith('--password='))?.slice(11) || 'Emp@12345';

async function resolveTenant(arg: string) {
  if (arg.includes('@')) return (await q(`SELECT tenant_id id FROM users WHERE lower(email)=lower($1)`, [arg])).rows[0]?.id;
  return (await q(`SELECT id FROM tenants WHERE id=$1`, [arg])).rows[0]?.id;
}

async function main() {
  const t = await resolveTenant(tenantArg);
  if (!t) throw new Error(`Tenant not found: ${tenantArg}`);
  const emps = (await q(`SELECT id, first_name, last_name, email FROM employees
    WHERE tenant_id=$1 AND status='ACTIVE' AND user_id IS NULL ORDER BY joining_date NULLS LAST, created_at, id`, [t])).rows;
  const hash = await bcrypt.hash(PASSWORD, 10);
  let created = 0, linked = 0;
  const out: string[] = [];
  for (const [i, e] of emps.entries()) {
    const email = String(e.email || `emp-${String(i + 1).padStart(4, '0')}-${String(e.id).slice(0, 6)}@ess.local`).trim().toLowerCase();
    let u = (await q(`SELECT id, tenant_id FROM users WHERE lower(email)=$1`, [email])).rows[0];
    if (u && u.tenant_id !== t) { out.push(`skip ${e.first_name} ${e.last_name}: ${email} belongs to another tenant`); continue; }
    if (u && (await q(`SELECT 1 FROM employees WHERE user_id=$1`, [u.id])).rowCount) { out.push(`skip ${email}: already linked to another employee`); continue; }
    if (!u) {
      u = { id: randomUUID() };
      await q(`INSERT INTO users (id, tenant_id, email, password_hash, role) VALUES ($1,$2,$3,$4,'EMPLOYEE')`, [u.id, t, email, hash]);
      created++;
    } else linked++;
    await q(`UPDATE employees SET user_id=$1, updated_at=now() WHERE id=$2 AND tenant_id=$3`, [u.id, e.id, t]);
    out.push(`${e.first_name} ${e.last_name}\t${email}`);
  }
  console.log(`tenant ${t}: ${emps.length} unlinked employees; ${created} logins created, ${linked} existing users linked. Password: ${created ? PASSWORD : '(unchanged)'}`);
  console.log(out.join('\n'));
}

main().then(() => pgPool.end()).catch(async e => { console.error(e.message ?? e); await pgPool.end(); process.exit(1); });
