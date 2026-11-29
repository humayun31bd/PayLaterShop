/**
 * Async adapter that mimics the subset of the better-sqlite3 API used by the
 * Staff Benefits and Recruitment modules, backed by the shared pg Pool.
 *
 *   const r = await sqliteCompat.prepare('SELECT * FROM t WHERE id = ?').get(id)
 *   const info = await sqliteCompat.prepare('UPDATE ...').run({ id })   // info.changes
 *   await sqliteCompat.transaction(async () => { ... })()                // BEGIN/COMMIT
 *
 * Positional `?` and named `@name` / `:name` / `$name` parameters are rewritten to
 * PostgreSQL `$n` placeholders. Statements issued inside `transaction()` share one
 * client (tracked with AsyncLocalStorage), so nested helpers stay atomic.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import type { Pool, PoolClient } from 'pg';

type Params = unknown[];
type RunInfo = { changes: number; lastInsertRowid: undefined };

const txStore = new AsyncLocalStorage<PoolClient>();

/** Rewrite SQLite placeholders and a few SQLite-only constructs to PostgreSQL. */
export function translateSql(input: string, args: unknown[]): { text: string; values: Params } {
  const values: Params = [];
  const named = args.length === 1 && args[0] !== null && typeof args[0] === 'object' && !Array.isArray(args[0]) && !(args[0] instanceof Date)
    ? (args[0] as Record<string, unknown>)
    : null;
  const positional = named ? [] : args.flat();
  const namedIndex = new Map<string, number>();
  let posCursor = 0;
  let out = '';
  let i = 0;
  const n = input.length;
  while (i < n) {
    const ch = input[i];
    // Skip quoted string literals and identifiers verbatim
    if (ch === "'" || ch === '"') {
      let j = i + 1;
      while (j < n) {
        if (input[j] === ch) {
          if (input[j + 1] === ch) { j += 2; continue; }
          break;
        }
        j++;
      }
      out += input.slice(i, j + 1);
      i = j + 1;
      continue;
    }
    // Skip -- comments
    if (ch === '-' && input[i + 1] === '-') {
      const j = input.indexOf('\n', i);
      const end = j === -1 ? n : j;
      out += input.slice(i, end);
      i = end;
      continue;
    }
    if (ch === '?') {
      values.push(normalize(positional[posCursor++]));
      out += '$' + values.length;
      i++;
      continue;
    }
    if ((ch === '@' || ch === ':' || ch === '$') && /[A-Za-z_]/.test(input[i + 1] || '') && named) {
      // ':' must not be a postgres cast (::)
      if (ch === ':' && (input[i - 1] === ':' )) { out += ch; i++; continue; }
      let j = i + 1;
      while (j < n && /[A-Za-z0-9_]/.test(input[j])) j++;
      const key = input.slice(i + 1, j);
      if (!namedIndex.has(key)) {
        values.push(normalize(named[key]));
        namedIndex.set(key, values.length);
      }
      out += '$' + namedIndex.get(key);
      i = j;
      continue;
    }
    out += ch;
    i++;
  }
  // SQLite-only syntax used by these modules
  out = out
    .replace(/\bINSERT\s+OR\s+IGNORE\s+INTO\b/gi, 'INSERT INTO')
    .replace(/\bIFNULL\s*\(/gi, 'COALESCE(')
    .replace(/\bgroup_concat\s*\(\s*DISTINCT\s+([^(),]+?)\s*\)/gi, "string_agg(DISTINCT ($1)::text, ',')")
    .replace(/\bgroup_concat\s*\(/gi, 'sqlite_group_concat(')
    .replace(/\bdatetime\(\s*'now'\s*\)/gi, "to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')")
    .replace(/\bdate\(\s*'now'\s*\)/gi, "to_char(now(), 'YYYY-MM-DD')");
  if (/\bINSERT\s+OR\s+IGNORE\b/i.test(input) && !/\bON\s+CONFLICT\b/i.test(out)) {
    out = out.replace(/;?\s*$/, ' ON CONFLICT DO NOTHING');
  }
  return { text: out, values };
}

function normalize(v: unknown): unknown {
  if (v === undefined) return null;
  if (typeof v === 'boolean') return v ? 1 : 0; // these modules store flags as INTEGER 0/1
  return v;
}

export function createSqliteCompat(pool: Pool) {
  const exec = async (text: string, values: Params) => {
    const client = txStore.getStore();
    const r = await (client ? client.query(text, values) : pool.query(text, values));
    // These modules were written against SQLite, where Drizzle timestamp columns are
    // stored as unix seconds. Keep that contract for timestamptz values.
    for (const row of r.rows) {
      for (const k in row) if (row[k] instanceof Date) row[k] = Math.floor((row[k] as Date).getTime() / 1000);
    }
    return r;
  };

  const prepare = (sqlText: string) => ({
    async get<T = any>(...args: unknown[]): Promise<T | undefined> {
      const { text, values } = translateSql(sqlText, args);
      const r = await exec(text, values);
      return r.rows[0] as T | undefined;
    },
    async all<T = any>(...args: unknown[]): Promise<T[]> {
      const { text, values } = translateSql(sqlText, args);
      const r = await exec(text, values);
      return r.rows as T[];
    },
    async run(...args: unknown[]): Promise<RunInfo> {
      const { text, values } = translateSql(sqlText, args);
      const r = await exec(text, values);
      return { changes: r.rowCount ?? 0, lastInsertRowid: undefined };
    },
  });

  /** Same calling convention as better-sqlite3: transaction(fn)(...args). */
  const transaction = <A extends unknown[], R>(fn: (...args: A) => R | Promise<R>) =>
    async (...args: A): Promise<Awaited<R>> => {
      const existing = txStore.getStore();
      if (existing) {
        // Nested: use a savepoint on the same client
        const sp = 'sp_' + Math.random().toString(36).slice(2, 10);
        await existing.query(`SAVEPOINT ${sp}`);
        try {
          const res = await fn(...args);
          await existing.query(`RELEASE SAVEPOINT ${sp}`);
          return res as Awaited<R>;
        } catch (e) {
          await existing.query(`ROLLBACK TO SAVEPOINT ${sp}`);
          throw e;
        }
      }
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const res = await txStore.run(client, () => Promise.resolve(fn(...args)));
        await client.query('COMMIT');
        return res as Awaited<R>;
      } catch (e) {
        await client.query('ROLLBACK').catch(() => {});
        throw e;
      } finally {
        client.release();
      }
    };

  const execRaw = async (text: string) => { await exec(text, []); };

  return { prepare, transaction, exec: execRaw };
}

export type SqliteCompat = ReturnType<typeof createSqliteCompat>;
