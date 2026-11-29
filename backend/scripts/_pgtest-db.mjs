// Minimal async better-sqlite3 lookalike over pg for the legacy E2E tests.
import pg from 'pg';

function translate(sql, args) {
  let i = 0;
  const text = sql.replace(/\?/g, () => '$' + ++i);
  return { text, values: args };
}

export function pgCompatDb() {
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  pg.types.setTypeParser(20, Number);
  pg.types.setTypeParser(1700, Number);
  // mirror SQLite: timestamps come back as unix seconds
  pg.types.setTypeParser(1184, (v) => Math.floor(new Date(v).getTime() / 1000));
  const q = (sql, args) => { const t = translate(sql, args); return pool.query(t.text, t.values); };
  return {
    prepare: (sql) => ({
      get: async (...a) => (await q(sql, a)).rows[0],
      all: async (...a) => (await q(sql, a)).rows,
      run: async (...a) => ({ changes: (await q(sql, a)).rowCount }),
    }),
    close: () => pool.end(),
  };
}
