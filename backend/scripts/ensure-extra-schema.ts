/**
 * Creates the hand-written (non-Drizzle) tables used by Staff Benefits and Recruitment.
 * Run after `npm run db:push`:  npm run db:ensure-extra
 */
import 'dotenv/config';
import { Pool } from 'pg';
import { ensureBenefitsSchema } from '../src/lib/benefits/schema';
import { ensureLeaveWorkflowSchema } from '../src/lib/hr/leave-schema';

async function main() {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    // SQLite group_concat(expr, sep) compatibility aggregate used by benefits reports.
    await pool.query(`
      CREATE OR REPLACE FUNCTION sqlite_group_concat_sfunc(acc text, val anyelement, sep text) RETURNS text
        LANGUAGE sql IMMUTABLE AS $$ SELECT CASE WHEN val IS NULL THEN acc WHEN acc IS NULL THEN val::text ELSE acc || sep || val::text END $$;
      CREATE OR REPLACE FUNCTION sqlite_group_concat_sfunc1(acc text, val anyelement) RETURNS text
        LANGUAGE sql IMMUTABLE AS $$ SELECT CASE WHEN val IS NULL THEN acc WHEN acc IS NULL THEN val::text ELSE acc || ',' || val::text END $$;
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'sqlite_group_concat' AND pronargs = 2) THEN
          CREATE AGGREGATE sqlite_group_concat(anyelement, text) (SFUNC = sqlite_group_concat_sfunc, STYPE = text);
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'sqlite_group_concat' AND pronargs = 1) THEN
          CREATE AGGREGATE sqlite_group_concat(anyelement) (SFUNC = sqlite_group_concat_sfunc1, STYPE = text);
        END IF;
      END $$;
      -- SQLite json_extract(text, '$.a.b') compatibility (returns text; NULL on bad JSON).
      CREATE OR REPLACE FUNCTION json_extract(doc text, path text) RETURNS text
        LANGUAGE plpgsql IMMUTABLE AS $$
        BEGIN
          IF doc IS NULL OR path IS NULL THEN RETURN NULL; END IF;
          RETURN doc::jsonb #>> string_to_array(regexp_replace(path, '^[$][.]?', ''), '.');
        EXCEPTION WHEN others THEN RETURN NULL;
        END $$;
      -- SQLite round(x, n) on REAL values (Postgres only has round(numeric, int)).
      CREATE OR REPLACE FUNCTION round(x double precision, n integer) RETURNS double precision
        LANGUAGE sql IMMUTABLE AS $$ SELECT round(x::numeric, n)::double precision $$;
      -- Text holding unix seconds/ms or an ISO date -> timestamptz (for values read from JSON snapshots).
      CREATE OR REPLACE FUNCTION sqlite_ts(v text) RETURNS timestamptz
        LANGUAGE plpgsql IMMUTABLE AS $$
        BEGIN
          IF v IS NULL OR v = '' THEN RETURN NULL; END IF;
          IF v ~ '^-?[0-9]+(\.[0-9]+)?$' THEN
            RETURN to_timestamp(CASE WHEN v::double precision > 1e12 THEN v::double precision / 1000 ELSE v::double precision END);
          END IF;
          RETURN v::timestamptz;
        EXCEPTION WHEN others THEN RETURN NULL;
        END $$;
    `);
    await ensureBenefitsSchema(pool);
    await ensureLeaveWorkflowSchema(pool);
    // Pay grade -> pay scale -> employee salary linkage (idempotent; mirrors hr_schema.ts).
    await pool.query(`
      ALTER TABLE pay_grades ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true;
      ALTER TABLE pay_scales ADD COLUMN IF NOT EXISTS components jsonb NOT NULL DEFAULT '[]'::jsonb;
      ALTER TABLE pay_scales ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true;
      ALTER TABLE employees ADD COLUMN IF NOT EXISTS pay_scale_id text;
      ALTER TABLE employees ADD COLUMN IF NOT EXISTS user_id text;
      CREATE UNIQUE INDEX IF NOT EXISTS employees_tenant_user_uq ON employees (tenant_id, user_id) WHERE user_id IS NOT NULL;
      ALTER TABLE payroll ADD COLUMN IF NOT EXISTS components jsonb;
      ALTER TABLE payroll ADD COLUMN IF NOT EXISTS pay_scale_id text;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS menu_access jsonb;
      ALTER TABLE payroll ADD COLUMN IF NOT EXISTS journal_voucher_id text;
      ALTER TABLE employees ADD COLUMN IF NOT EXISTS bank_name text;
      ALTER TABLE employees ADD COLUMN IF NOT EXISTS bank_branch text;
      ALTER TABLE employees ADD COLUMN IF NOT EXISTS bank_account_no text;
      ALTER TABLE employees ADD COLUMN IF NOT EXISTS bank_routing text;
    `);
    console.log('Benefits and leave tables are ready.');
  } finally {
    await pool.end();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
