import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool, types } from 'pg';
import * as baseSchema from './schema';
import * as hrSchema from './hr_schema';
import * as accSchema from './accounting_schema';
import * as productSchema from './product_schema';
import * as posSchema from './pos_schema';
import * as deliveryOrdersSchema from './delivery_orders_schema';
import * as cloudSchema from './cloud_schema';
import { createSqliteCompat } from './sqlite-compat';

// PostgreSQL connection. Tables are created/updated by `npm run db:push` (drizzle-kit),
// not at runtime. Benefits and recruitment tables: `npm run db:ensure-extra`.
const globalForDb = globalThis as unknown as { pool: Pool | undefined };

// SQLite returned plain JS numbers for COUNT/SUM. PostgreSQL returns int8 (COUNT) and
// NUMERIC as strings by default, which would turn `a + b` into string concatenation.
// Amounts and counts in this ERP are far below Number.MAX_SAFE_INTEGER, so parse them.
types.setTypeParser(20, (v) => (v === null ? null : Number(v)) as unknown as string); // int8 / bigint
types.setTypeParser(1700, (v) => (v === null ? null : Number(v)) as unknown as string); // numeric

if (!process.env.DATABASE_URL) {
  throw new Error('DATABASE_URL is not set. Expected postgresql://user:pass@host:5432/dbname');
}

const pool =
  globalForDb.pool ??
  new Pool({
    connectionString: process.env.DATABASE_URL,
    max: Number(process.env.PG_POOL_MAX || 20),
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 5000,
  });

if (process.env.NODE_ENV !== 'production') {
  globalForDb.pool = pool;
}

const schema = { ...baseSchema, ...hrSchema, ...accSchema, ...productSchema, ...posSchema, ...deliveryOrdersSchema, ...cloudSchema };

export const db = drizzle(pool, { schema });

/** Raw pg Pool. */
export const pgPool = pool;
/** Async better-sqlite3-shaped adapter used by the benefits and recruitment modules. */
export const rawDb = createSqliteCompat(pool);
export type DbTx = Parameters<Parameters<typeof db.transaction>[0]>[0];
