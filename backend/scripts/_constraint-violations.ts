import { Pool } from 'pg';
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
(async () => {
  const fks = await pool.query(`
    select c.conname, c.conrelid::regclass::text as tbl, c.confrelid::regclass::text as ref,
      (select array_agg(a.attname order by k.n)::text[] from unnest(c.conkey) with ordinality k(attnum,n) join pg_attribute a on a.attrelid=c.conrelid and a.attnum=k.attnum) as cols,
      (select array_agg(a.attname order by k.n)::text[] from unnest(c.confkey) with ordinality k(attnum,n) join pg_attribute a on a.attrelid=c.confrelid and a.attnum=k.attnum) as rcols
    from pg_constraint c where c.contype='f' and c.connamespace='public'::regnamespace`);
  for (const f of fks.rows) {
    const join = f.cols.map((c: string, i: number) => `t."${c}" = r."${f.rcols[i]}"`).join(' and ');
    const nn = f.cols.map((c: string) => `t."${c}" is not null`).join(' and ');
    const q = `select count(*)::int n from ${f.tbl} t where ${nn} and not exists (select 1 from ${f.ref} r where ${join})`;
    const n = (await pool.query(q)).rows[0].n;
    if (n) console.log(`FK    ${f.conname}: ${n}`);
  }
  const cks = await pool.query(`select conname, conrelid::regclass::text tbl, pg_get_constraintdef(oid) def from pg_constraint where contype='c' and connamespace='public'::regnamespace`);
  for (const c of cks.rows) {
    const expr = c.def.replace(/^CHECK\s*/, '').replace(/\s*NOT VALID$/, '');
    const n = (await pool.query(`select count(*)::int n from ${c.tbl} where not coalesce(${expr}, true)`)).rows[0].n;
    if (n) console.log(`CHECK ${c.conname}: ${n}`);
  }
  console.log('done');
  await pool.end();
})();
