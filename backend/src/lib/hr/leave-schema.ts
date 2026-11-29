import type { Pool } from 'pg';

/** Leave approval workflow tables (additive, hand-written like benefits/recruitment). */
export async function ensureLeaveWorkflowSchema(pool: Pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS leave_workflow_settings (
      tenant_id TEXT PRIMARY KEY,
      config TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      updated_by TEXT
    );
    CREATE TABLE IF NOT EXISTS leave_approvals (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      leave_id TEXT NOT NULL,
      step_index INTEGER NOT NULL,
      step_label TEXT NOT NULL,
      decision TEXT NOT NULL,               -- APPROVED | REJECTED
      comment TEXT,
      decided_by TEXT,
      decided_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_leave_approvals ON leave_approvals (tenant_id, leave_id);
    CREATE TABLE IF NOT EXISTS loan_workflow_settings (
      tenant_id TEXT PRIMARY KEY,
      config TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      updated_by TEXT
    );
    -- Loan approval levels built from the loan workflow store the step definition here.
    DO $$ BEGIN
      IF to_regclass('benefit_loan_approvals') IS NOT NULL THEN
        ALTER TABLE benefit_loan_approvals ADD COLUMN IF NOT EXISTS step_config TEXT;
      END IF;
    END $$;
  `);
}
