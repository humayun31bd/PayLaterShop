/**
 * Seed the last 30 calendar days of attendance for every ACTIVE employee of a tenant
 * (or only the zone seed staff with --zones). Weekly off = the employee's off day (default Friday).
 *
 * Pattern per employee (deterministic, so re-runs give the same data):
 *   ~86% PRESENT (check-in 08:45-09:10, check-out 17:00-17:45 Asia/Dhaka)
 *   ~8%  LATE    (check-in 09:16-10:05)
 *   ~4%  LEAVE   (approved leave day, no punches)
 *   ~2%  ABSENT
 * Fridays are weekly off (no row). Days before the joining date are skipped.
 * Idempotent: existing rows for the same employee + day are replaced.
 *
 * Run: npm run seed:attendance -- <tenantId | owner email> [--days=30] [--from=YYYY-MM-DD --to=YYYY-MM-DD] [--zones]
 */
import 'dotenv/config';
import { randomUUID } from 'crypto';
import { pgPool } from '../src/lib/db';

const q = (sql: string, p: unknown[] = []) => pgPool.query(sql, p);
const args = process.argv.slice(2);
const tenantArg = args.find(a => !a.startsWith('--')) ?? '';
const DAYS = Number(args.find(a => a.startsWith('--days='))?.slice(7) ?? 30);
const ONLY_ZONES = args.includes('--zones');
const FROM = args.find(a => a.startsWith('--from='))?.slice(7);
const TO = args.find(a => a.startsWith('--to='))?.slice(5);
if ((FROM || TO) && !(/^\d{4}-\d{2}-\d{2}$/.test(FROM ?? '') && /^\d{4}-\d{2}-\d{2}$/.test(TO ?? '') && FROM! <= TO!)) throw new Error('Use --from=YYYY-MM-DD --to=YYYY-MM-DD together.');
const DHAKA_OFFSET_MIN = 6 * 60; // UTC+6

/** Small deterministic hash -> [0,1). */
function rand(seed: string) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619); }
  return ((h >>> 0) % 100000) / 100000;
}

/** Dhaka local wall time on a given YYYY-MM-DD -> UTC Date. */
function dhaka(day: string, minutes: number) {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 0, 0) + (minutes - DHAKA_OFFSET_MIN) * 60000);
}

async function resolveTenant(arg: string) {
  if (arg.includes('@')) return (await q(`SELECT tenant_id id FROM users WHERE lower(email)=lower($1)`, [arg])).rows[0]?.id;
  if (arg) return (await q(`SELECT id FROM tenants WHERE id=$1`, [arg])).rows[0]?.id;
  return (await q(`SELECT tenant_id id FROM users WHERE email='owner@demo-client.com'`)).rows[0]?.id;
}

async function main() {
  const t = await resolveTenant(tenantArg);
  if (!t) throw new Error(`Tenant not found: ${tenantArg || 'demo'}`);
  const emps = (await q(`SELECT id, first_name, last_name, joining_date, off_day FROM employees
    WHERE tenant_id=$1 AND status='ACTIVE' ${ONLY_ZONES ? `AND email ~ '\\.(nz|sz)@'` : ''} ORDER BY first_name`, [t])).rows;
  if (!emps.length) throw new Error('No active employees.');

  // Explicit --from=YYYY-MM-DD --to=YYYY-MM-DD, else the last N calendar days in Dhaka, ending yesterday.
  const days: string[] = [];
  if (FROM && TO) {
    for (let d = Date.parse(FROM + 'T00:00:00Z'); d <= Date.parse(TO + 'T00:00:00Z'); d += 86400000) days.push(new Date(d).toISOString().slice(0, 10));
  } else {
    const todayDhaka = new Date(Date.now() + DHAKA_OFFSET_MIN * 60000);
    for (let i = DAYS; i >= 1; i--) days.push(new Date(Date.UTC(todayDhaka.getUTCFullYear(), todayDhaka.getUTCMonth(), todayDhaka.getUTCDate() - i)).toISOString().slice(0, 10));
  }
  const from = dhaka(days[0], 0), to = dhaka(days[days.length - 1], 24 * 60 - 1);

  const counts = { PRESENT: 0, LATE: 0, LEAVE: 0, ABSENT: 0, off: 0 };
  const client = await pgPool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`DELETE FROM attendance WHERE tenant_id=$1 AND employee_id = ANY($2) AND date BETWEEN $3 AND $4`, [t, emps.map(e => e.id), from, to]);
    for (const e of emps) {
      const joined = e.joining_date ? new Date(e.joining_date).toISOString().slice(0, 10) : '1900-01-01';
      const off = String(e.off_day || 'Friday').toLowerCase();
      for (const day of days) {
        if (day < joined) continue;
        const dow = new Date(day + 'T00:00:00Z').toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' }).toLowerCase();
        if (dow === off) { counts.off++; continue; }
        const r = rand(`${e.id}|${day}`);
        const status = r < 0.02 ? 'ABSENT' : r < 0.06 ? 'LEAVE' : r < 0.14 ? 'LATE' : 'PRESENT';
        let checkIn: Date | null = null, checkOut: Date | null = null, notes: string | null = null;
        const jitter = rand(`${day}|${e.id}|t`);
        if (status === 'PRESENT') { checkIn = dhaka(day, 8 * 60 + 45 + Math.floor(jitter * 25)); checkOut = dhaka(day, 17 * 60 + Math.floor(rand(`${e.id}${day}o`) * 45)); }
        if (status === 'LATE') { checkIn = dhaka(day, 9 * 60 + 16 + Math.floor(jitter * 50)); checkOut = dhaka(day, 17 * 60 + 15 + Math.floor(rand(`${e.id}${day}o`) * 45)); notes = 'Late arrival'; }
        if (status === 'LEAVE') notes = jitter < 0.5 ? 'Casual leave' : 'Sick leave';
        if (status === 'ABSENT') notes = 'Absent without notice';
        await client.query(`INSERT INTO attendance (id, tenant_id, employee_id, date, check_in, check_out, status, notes) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
          [randomUUID(), t, e.id, dhaka(day, 9 * 60), checkIn, checkOut, status, notes]);
        counts[status as keyof typeof counts]++;
      }
    }
    await client.query('COMMIT');
  } catch (err) { await client.query('ROLLBACK'); throw err; } finally { client.release(); }

  const total = counts.PRESENT + counts.LATE + counts.LEAVE + counts.ABSENT;
  console.log(`tenant ${t}: ${emps.length} employees, ${days[0]} .. ${days[days.length - 1]} (${days.length} days)`);
  console.log(`  ${total} records: present ${counts.PRESENT}, late ${counts.LATE}, leave ${counts.LEAVE}, absent ${counts.ABSENT}; weekly-off days skipped ${counts.off}`);
}

main().then(() => pgPool.end()).catch(async e => { console.error(e.message ?? e); await pgPool.end(); process.exit(1); });
