/**
 * One-shot data copy: SQLite file -> PostgreSQL (schema must already exist).
 *
 *   SQLITE_DB_PATH=/path/sqlite.db DATABASE_URL=postgresql://... npm run db:migrate-data
 *   options:  --dry-run   only print row counts
 *             --truncate  empty target tables first (safe re-run)
 *
 * Values are converted using the *target* PostgreSQL column types:
 *   timestamptz / timestamp : SQLite unix seconds or ms, or ISO text -> Date
 *   boolean                 : 0/1 -> false/true
 *   jsonb / json            : JSON text -> parsed value
 *   numeric types           : numbers kept, numeric strings parsed
 * Row counts are verified per table after copy. Nothing is deleted from SQLite.
 */
import 'dotenv/config';
import Database from 'better-sqlite3';
import { Pool, PoolClient } from 'pg';

const DRY = process.argv.includes('--dry-run');
const TRUNCATE = process.argv.includes('--truncate');
const BATCH = 500;

type ColInfo = { name: string; type: string };

function toDate(v: unknown): Date | null {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number' || (typeof v === 'string' && /^\d+(\.\d+)?$/.test(v))) {
    const n = Number(v);
    // seconds vs milliseconds heuristic: < 1e11 is seconds (year < 5138)
    return new Date(n < 1e11 ? n * 1000 : n);
  }
  const s = String(v);
  const d = new Date(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(s) ? s.replace(' ', 'T') + (/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? '' : 'Z') : s);
  return isNaN(d.getTime()) ? null : d;
}

function convert(v: unknown, pgType: string): unknown {
  if (v === null || v === undefined) return null;
  if (pgType.startsWith('timestamp') || pgType === 'date') {
    const d = toDate(v);
    if (pgType === 'date' && d) return d.toISOString().slice(0, 10);
    return d;
  }
  if (pgType === 'boolean') {
    if (typeof v === 'string') return v === '1' || v.toLowerCase() === 'true';
    return Boolean(v);
  }
  if (pgType === 'jsonb' || pgType === 'json') {
    if (typeof v === 'string') {
      try { return JSON.stringify(JSON.parse(v)); } catch { return JSON.stringify(v); }
    }
    return JSON.stringify(v);
  }
  if (['integer', 'bigint', 'smallint'].includes(pgType)) {
    if (typeof v === 'string' && v.trim() !== '' && !isNaN(Number(v))) return Math.trunc(Number(v));
    if (typeof v === 'number') return Math.trunc(v);
    if (typeof v === 'boolean') return v ? 1 : 0;
    return v;
  }
  if (['double precision', 'real', 'numeric'].includes(pgType)) {
    if (typeof v === 'string' && v.trim() !== '' && !isNaN(Number(v))) return Number(v);
    return v;
  }
  if (pgType === 'text' || pgType.startsWith('character')) {
    if (Buffer.isBuffer(v)) return v.toString('utf8');
    return typeof v === 'string' ? v : String(v);
  }
  if (pgType === 'bytea') return Buffer.isBuffer(v) ? v : Buffer.from(String(v));
  return v;
}

async function pgColumns(client: PoolClient, table: string): Promise<Map<string, ColInfo>> {
  const r = await client.query(
    `SELECT column_name, data_type FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1`,
    [table],
  );
  return new Map(r.rows.map((x) => [x.column_name, { name: x.column_name, type: x.data_type }]));
}

async function main() {
  const sqlitePath = process.env.SQLITE_DB_PATH || 'sqlite.db';
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');
  const sqlite = new Database(sqlitePath, { readonly: true, fileMustExist: true });
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const client = await pool.connect();

  const tables = ((await sqlite.prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '__drizzle%' ORDER BY name`).all()) as { name: string }[]).map((t) => t.name);
  const pgTables = new Set((await client.query(`SELECT table_name FROM information_schema.tables WHERE table_schema='public'`)).rows.map((r) => r.table_name));

  const report: { table: string; sqlite: number; pg: number | string; note?: string }[] = [];
  const missingTables: string[] = [];
  const droppedCols: Record<string, string[]> = {};
  const conflicts: string[] = [];

  try {
    if (!DRY) {
      await client.query('BEGIN');
      // Load in any order without FK violations
      await client.query(`SET session_replication_role = replica`);
      if (TRUNCATE) {
        const targets = tables.filter((t) => pgTables.has(t)).map((t) => `"${t}"`);
        if (targets.length) await client.query(`TRUNCATE ${targets.join(', ')} CASCADE`);
      }
    }

    for (const table of tables) {
      const count = ((await sqlite.prepare(`SELECT COUNT(*) AS c FROM "${table}"`).get()) as { c: number }).c;
      if (!pgTables.has(table)) {
        if (count === 0) { report.push({ table, sqlite: 0, pg: 'skipped', note: 'empty, unused table' }); continue; }
        missingTables.push(table);
        report.push({ table, sqlite: count, pg: 'MISSING', note: 'table not in PostgreSQL schema' });
        continue;
      }
      if (DRY) { report.push({ table, sqlite: count, pg: '-' }); continue; }

      const target = await pgColumns(client, table);
      const srcCols = ((await sqlite.prepare(`PRAGMA table_info("${table}")`).all()) as { name: string }[]).map((c) => c.name);
      const cols = srcCols.filter((c) => target.has(c));
      // Legacy duplicates (e.g. seller_vat vs sellerVat): map an extra column onto the target
      // column with the same normalized name, used to fill gaps in the kept column.
      const norm = (s: string) => s.replace(/_/g, '').toLowerCase();
      const twin = new Map<string, string>(); // target col -> extra source col
      for (const extra of srcCols.filter((c) => !target.has(c))) {
        const match = cols.find((c) => norm(c) === norm(extra));
        if (match) twin.set(match, extra);
      }
      const dropped = srcCols.filter((c) => !target.has(c) && ![...twin.values()].includes(c));
      if (dropped.length) droppedCols[table] = dropped;
      // Rows where the duplicate holds a different non-empty value than the kept column.
      for (const [kept, extra] of twin) {
        const diff = ((await sqlite.prepare(`SELECT COUNT(*) c FROM "${table}" WHERE "${extra}" IS NOT NULL AND "${extra}" <> '' AND "${kept}" IS NOT NULL AND "${kept}" <> '' AND "${extra}" <> "${kept}"`).get()) as { c: number }).c;
        if (diff) conflicts.push(`${table}.${kept} vs ${extra}: ${diff} rows differ (kept ${kept})`);
      }
      if (!cols.length || count === 0) { report.push({ table, sqlite: count, pg: 0 }); continue; }

      const colList = cols.map((c) => `"${c}"`).join(', ');
      const selectList = cols.map((c) => twin.has(c)
        ? `COALESCE(NULLIF("${c}", ''), "${twin.get(c)}") AS "${c}"`
        : `"${c}"`).join(', ');
      const stmt = sqlite.prepare(`SELECT ${selectList} FROM "${table}"`);
      let batch: unknown[][] = [];
      const flush = async () => {
        if (!batch.length) return;
        const values: unknown[] = [];
        const tuples = batch.map((row) => {
          const ph = row.map((v) => { values.push(v); return `$${values.length}`; });
          return `(${ph.join(', ')})`;
        });
        await client.query(`INSERT INTO "${table}" (${colList}) VALUES ${tuples.join(', ')}`, values);
        batch = [];
      };
      for (const row of stmt.iterate() as Iterable<Record<string, unknown>>) {
        batch.push(cols.map((c) => convert(row[c], target.get(c)!.type)));
        if (batch.length * cols.length >= 60000 || batch.length >= BATCH) await flush();
      }
      await flush();
      const pgCount = Number((await client.query(`SELECT COUNT(*) AS c FROM "${table}"`)).rows[0].c);
      report.push({ table, sqlite: count, pg: pgCount, note: pgCount === count ? undefined : 'COUNT MISMATCH' });
    }

    const mismatches = report.filter((r) => r.note === 'COUNT MISMATCH');
    if (!DRY) {
      if (mismatches.length) {
        await client.query('ROLLBACK');
        console.error('Row count mismatch, rolled back. Nothing was written.');
      } else {
        await client.query(`SET session_replication_role = DEFAULT`);
        await client.query('COMMIT');
      }
    }

    console.table(report);
    if (missingTables.length) console.warn('Tables in SQLite but not in PostgreSQL (NOT copied):', missingTables.join(', '));
    for (const [t, c] of Object.entries(droppedCols)) console.warn(`Columns in SQLite but not in PostgreSQL for ${t} (NOT copied): ${c.join(', ')}`);
    for (const c of conflicts) console.warn(`Duplicate column conflict: ${c}`);
    if (Object.keys(droppedCols).length) process.exitCode = 2;
    if (mismatches.length || missingTables.length) process.exitCode = 2;
    else if (!DRY && !Object.keys(droppedCols).length) console.log('All rows and columns copied and verified.');
  } catch (e) {
    if (!DRY) await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
    await pool.end();
    sqlite.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
