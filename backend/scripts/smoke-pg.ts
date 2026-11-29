/**
 * Smoke test: calls every GET API route (without dynamic segments) with a valid session
 * for a real tenant, and reports any 5xx / thrown errors. Used to validate the
 * PostgreSQL migration end to end.
 *   BASE_URL=http://localhost:3123 DATABASE_URL=... npx tsx scripts/smoke-pg.ts
 */
import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { Pool } from 'pg';
import { SignJWT } from 'jose';

const BASE = process.env.BASE_URL || 'http://localhost:3123';
const secret = new TextEncoder().encode(process.env.SESSION_SECRET || 'super-secret-key-for-local-dev-only-change-in-prod');

function routes(dir: string, prefix = ''): string[] {
  const out: string[] = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name.startsWith('[')) continue; // dynamic segment: skip
      out.push(...routes(p, `${prefix}/${e.name}`));
    } else if (e.name === 'route.ts') {
      const src = fs.readFileSync(p, 'utf8');
      if (/export\s+(const|async function|function)\s+GET\b/.test(src)) out.push(prefix);
    }
  }
  return out;
}

async function main() {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const u = (await pool.query(`SELECT u.id, u.email, u.role, u.tenant_id FROM users u WHERE u.tenant_id IS NOT NULL ORDER BY (u.role = 'TENANT_ADMIN') DESC LIMIT 1`)).rows[0];
  await pool.end();
  if (!u) throw new Error('no user with tenant in DB');
  const token = await new SignJWT({ userId: u.id, role: u.role, email: u.email, tenantId: u.tenant_id })
    .setProtectedHeader({ alg: 'HS256' }).setIssuedAt().setExpirationTime('1h').sign(secret);

  const list = routes(path.join(__dirname, '..', 'src', 'app', 'api')).map((r) => `/api${r}`).sort();
  console.log(`user ${u.email} (${u.role}) tenant ${u.tenant_id}; ${list.length} GET routes`);
  const fails: string[] = [];
  const statuses: Record<string, number> = {};
  for (const r of list) {
    const t0 = Date.now();
    try {
      const res = await fetch(BASE + r, { headers: { Authorization: `Bearer ${token}`, Cookie: `session=${token}`, 'x-tenant-id': u.tenant_id } });
      statuses[res.status] = (statuses[res.status] || 0) + 1;
      if (res.status >= 500) {
        const body = (await res.text()).replace(/\s+/g, ' ').slice(0, 220);
        fails.push(`${res.status} ${r} (${Date.now() - t0}ms) ${body}`);
      }
    } catch (e) {
      fails.push(`ERR ${r} ${(e as Error).message}`);
    }
  }
  console.log('status counts', statuses);
  console.log(`${fails.length} failures`);
  for (const f of fails) console.log('  ' + f);
  process.exitCode = fails.length ? 1 : 0;
}
main().catch((e) => { console.error(e); process.exit(1); });
