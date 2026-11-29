/**
 * Staff Benefit Management: database tables (additive only, never alters existing tables).
 * Amounts are DOUBLE PRECISION in the tenant currency (same convention as the existing HR tables).
 * Dates are ISO 'YYYY-MM-DD' text, timestamps are ISO datetime text.
 */
import type { Pool } from 'pg';

export async function ensureBenefitsSchema(sqlite: Pool) {
  await sqlite.query(`
    CREATE TABLE IF NOT EXISTS benefit_loan_types (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      code TEXT NOT NULL,
      name TEXT NOT NULL,
      description TEXT,
      interest_method TEXT NOT NULL DEFAULT 'FLAT',          -- NONE | FLAT | REDUCING
      interest_rate DOUBLE PRECISION NOT NULL DEFAULT 0,                 -- annual %
      min_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
      max_amount DOUBLE PRECISION NOT NULL DEFAULT 0,                    -- 0 = no fixed cap
      max_salary_multiple DOUBLE PRECISION NOT NULL DEFAULT 0,           -- 0 = no cap, else amount <= basic * multiple
      max_installments INTEGER NOT NULL DEFAULT 12,
      min_service_months INTEGER NOT NULL DEFAULT 0,
      max_emi_percent_of_basic DOUBLE PRECISION NOT NULL DEFAULT 0,      -- 0 = no cap
      approval_path TEXT NOT NULL DEFAULT '["LINE_MANAGER","HR","FINANCE"]', -- JSON array of approval levels
      auto_approve_below DOUBLE PRECISION NOT NULL DEFAULT 0,            -- amounts below this skip approval (0 = never)
      is_pf_loan INTEGER NOT NULL DEFAULT 0,                 -- PF loan: limited by employee PF balance
      pf_max_percent DOUBLE PRECISION NOT NULL DEFAULT 80,               -- % of PF balance allowed for PF loans
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE (tenant_id, code)
    );

    CREATE TABLE IF NOT EXISTS benefit_loans (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      loan_no TEXT NOT NULL,
      employee_id TEXT NOT NULL,
      loan_type_id TEXT NOT NULL,
      principal DOUBLE PRECISION NOT NULL,
      interest_method TEXT NOT NULL,
      interest_rate DOUBLE PRECISION NOT NULL,
      installments INTEGER NOT NULL,
      emi DOUBLE PRECISION NOT NULL,
      total_interest DOUBLE PRECISION NOT NULL,
      total_payable DOUBLE PRECISION NOT NULL,
      paid_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
      outstanding DOUBLE PRECISION NOT NULL,
      first_due_date TEXT NOT NULL,
      purpose TEXT,
      status TEXT NOT NULL DEFAULT 'PENDING',  -- PENDING | APPROVED | DISBURSED | SETTLED | REJECTED | CANCELLED
      current_level INTEGER NOT NULL DEFAULT 0,
      source TEXT NOT NULL DEFAULT 'ONLINE',   -- ONLINE | UPLOAD | MIGRATED
      applied_by TEXT,
      applied_at TEXT NOT NULL,
      approved_at TEXT,
      disbursed_at TEXT,
      disbursement_mode TEXT,
      disbursement_ref TEXT,
      settled_at TEXT,
      cancelled_at TEXT,
      cancel_reason TEXT,
      reject_reason TEXT,
      reschedule_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE (tenant_id, loan_no)
    );
    CREATE INDEX IF NOT EXISTS idx_benefit_loans_emp ON benefit_loans (tenant_id, employee_id, loan_type_id, status);

    CREATE TABLE IF NOT EXISTS benefit_loan_approvals (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      loan_id TEXT NOT NULL,
      level INTEGER NOT NULL,
      role TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'WAITING',  -- WAITING | PENDING | APPROVED | REJECTED | SKIPPED
      acted_by TEXT,
      acted_at TEXT,
      comment TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_benefit_loan_approvals ON benefit_loan_approvals (tenant_id, loan_id, level);
    ALTER TABLE benefit_loan_approvals ADD COLUMN IF NOT EXISTS step_config TEXT; -- set when built from Settings > HR > Loan Approval Workflow

    CREATE TABLE IF NOT EXISTS benefit_loan_schedule (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      loan_id TEXT NOT NULL,
      installment_no INTEGER NOT NULL,
      due_date TEXT NOT NULL,
      opening_balance DOUBLE PRECISION NOT NULL,
      principal DOUBLE PRECISION NOT NULL,
      interest DOUBLE PRECISION NOT NULL,
      amount DOUBLE PRECISION NOT NULL,
      paid_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'DUE',      -- DUE | PARTIAL | PAID | SKIPPED | CANCELLED
      paid_at TEXT,
      payroll_id TEXT,
      version INTEGER NOT NULL DEFAULT 1,
      note TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_benefit_loan_schedule ON benefit_loan_schedule (tenant_id, loan_id, status);

    CREATE TABLE IF NOT EXISTS benefit_loan_payments (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      loan_id TEXT NOT NULL,
      amount DOUBLE PRECISION NOT NULL,
      method TEXT NOT NULL,                    -- PAYROLL | CASH | BANK | PF_ADJUST | SETTLEMENT
      reference TEXT,
      payroll_id TEXT,
      paid_on TEXT NOT NULL,
      created_by TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_benefit_loan_payments ON benefit_loan_payments (tenant_id, loan_id);

    CREATE TABLE IF NOT EXISTS benefit_loan_events (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      loan_id TEXT NOT NULL,
      event TEXT NOT NULL,
      actor TEXT,
      details TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_benefit_loan_events ON benefit_loan_events (tenant_id, loan_id);

    CREATE TABLE IF NOT EXISTS benefit_notifications (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      employee_id TEXT,
      loan_id TEXT,
      type TEXT NOT NULL,                      -- LOAN_SUBMITTED | LOAN_APPROVAL_REQUIRED | LOAN_APPROVED | LOAN_REJECTED | LOAN_DISBURSED | LOAN_CALCULATED | LOAN_CANCELLED | LOAN_SETTLED | LOAN_RESCHEDULED | SCHEDULE_MODIFIED
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      channel TEXT NOT NULL DEFAULT 'IN_APP',  -- IN_APP | EMAIL
      email_status TEXT,                       -- SENT | SKIPPED | FAILED
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_benefit_notifications ON benefit_notifications (tenant_id, is_read);

    CREATE TABLE IF NOT EXISTS benefit_pf_settings (
      tenant_id TEXT PRIMARY KEY,
      employee_rate DOUBLE PRECISION NOT NULL DEFAULT 10,   -- % of basic
      employer_rate DOUBLE PRECISION NOT NULL DEFAULT 10,   -- % of basic
      interest_rate DOUBLE PRECISION NOT NULL DEFAULT 0,    -- annual % credited to members
      vesting_months INTEGER NOT NULL DEFAULT 24,
      is_active INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS benefit_pf_transactions (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      employee_id TEXT NOT NULL,
      txn_date TEXT NOT NULL,
      period TEXT,                               -- YYYY-MM for monthly contributions
      type TEXT NOT NULL,                        -- OPENING | EMPLOYEE_CONTRIBUTION | EMPLOYER_CONTRIBUTION | INTEREST | WITHDRAWAL | LOAN_DISBURSED | LOAN_REPAID
      amount DOUBLE PRECISION NOT NULL,                      -- positive amounts; direction implied by type
      loan_id TEXT,
      reference TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_benefit_pf_txn ON benefit_pf_transactions (tenant_id, employee_id, type);

    -- Contributory Provident Fund: policy rules, versioned by effective date (CPF 1, 2)
    CREATE TABLE IF NOT EXISTS benefit_pf_rules (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      effective_from TEXT NOT NULL,                 -- YYYY-MM-DD; the latest rule on/before a date applies
      eligibility_months INTEGER NOT NULL DEFAULT 0, -- service months before an employee may join
      auto_enroll INTEGER NOT NULL DEFAULT 1,        -- eligible employees join automatically when contributions are posted
      contribution_basis TEXT NOT NULL DEFAULT 'BASIC', -- BASIC | GROSS (basic + allowances)
      employee_rate DOUBLE PRECISION NOT NULL DEFAULT 10,
      employer_rate DOUBLE PRECISION NOT NULL DEFAULT 10,
      min_employee_rate DOUBLE PRECISION NOT NULL DEFAULT 0,     -- voluntary range for member-specific rates
      max_employee_rate DOUBLE PRECISION NOT NULL DEFAULT 0,     -- 0 = no voluntary contribution
      employer_matches_voluntary INTEGER NOT NULL DEFAULT 0,
      max_monthly_contribution DOUBLE PRECISION NOT NULL DEFAULT 0, -- cap per side per month, 0 = none
      profit_method TEXT NOT NULL DEFAULT 'AVERAGE_BALANCE', -- AVERAGE_BALANCE | CLOSING_BALANCE | OPENING_BALANCE
      default_profit_rate DOUBLE PRECISION NOT NULL DEFAULT 0,
      fiscal_year_start_month INTEGER NOT NULL DEFAULT 1,
      vesting TEXT NOT NULL DEFAULT '[{"years":0,"percent":0},{"years":3,"percent":50},{"years":5,"percent":100}]',
      forfeiture_to TEXT NOT NULL DEFAULT 'FUND',    -- FUND | COMPANY
      withdrawal_max_percent DOUBLE PRECISION NOT NULL DEFAULT 0, -- in-service withdrawal limit, % of own fund
      loan_max_percent DOUBLE PRECISION NOT NULL DEFAULT 80,     -- informational, PF loan types keep their own limit
      min_signatures INTEGER NOT NULL DEFAULT 2,     -- trustee signatures needed to approve a profit declaration
      notes TEXT,
      updated_by TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_benefit_pf_rules ON benefit_pf_rules (tenant_id, effective_from);

    CREATE TABLE IF NOT EXISTS benefit_gratuity_rules (
      tenant_id TEXT PRIMARY KEY,
      method TEXT NOT NULL DEFAULT 'SAUDI_EOSB',     -- SAUDI_EOSB | MONTHS_PER_YEAR
      basis TEXT NOT NULL DEFAULT 'BASIC',           -- BASIC | GROSS
      months_per_year DOUBLE PRECISION NOT NULL DEFAULT 1,
      min_service_years DOUBLE PRECISION NOT NULL DEFAULT 0,
      max_months DOUBLE PRECISION NOT NULL DEFAULT 0,            -- 0 = no cap
      partial_year TEXT NOT NULL DEFAULT 'PRORATA',  -- COMPLETED | PRORATA | ROUND_6M
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS benefit_pf_members (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      employee_id TEXT NOT NULL,
      member_no TEXT NOT NULL,
      join_date TEXT NOT NULL,
      employee_rate DOUBLE PRECISION,                            -- member-specific (voluntary) rate, NULL = rule rate
      status TEXT NOT NULL DEFAULT 'ACTIVE',         -- ACTIVE | SUSPENDED | EXITED
      nominee_name TEXT,
      nominee_relation TEXT,
      exit_date TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE (tenant_id, employee_id)
    );

    -- PF Trustee Board and signatories (CPF 3)
    CREATE TABLE IF NOT EXISTS benefit_pf_trustees (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      name TEXT NOT NULL,
      designation TEXT,
      board_role TEXT NOT NULL DEFAULT 'TRUSTEE',    -- CHAIRMAN | VICE_CHAIRMAN | MEMBER_SECRETARY | TRUSTEE | EMPLOYER_REP | EMPLOYEE_REP
      employee_id TEXT,
      email TEXT,
      phone TEXT,
      signature TEXT,                                -- data:image/png;base64,... (optional)
      sign_order INTEGER NOT NULL DEFAULT 1,
      is_signatory INTEGER NOT NULL DEFAULT 1,
      sign_documents TEXT NOT NULL DEFAULT '["SLIP","STATEMENT","PROFIT","COMBINED"]',
      valid_from TEXT,
      valid_to TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    -- Yearly profit declarations and employee-wise lines (CPF 4, 6)
    CREATE TABLE IF NOT EXISTS benefit_pf_profit_declarations (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      decl_no TEXT NOT NULL,
      fiscal_year INTEGER NOT NULL,
      period_from TEXT NOT NULL,
      period_to TEXT NOT NULL,
      source TEXT NOT NULL,                          -- CALCULATED | UPLOAD
      method TEXT,
      rate DOUBLE PRECISION NOT NULL DEFAULT 0,
      total_profit DOUBLE PRECISION NOT NULL DEFAULT 0,
      members INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'DRAFT',          -- DRAFT | APPROVED | POSTED
      approvals TEXT NOT NULL DEFAULT '[]',
      notes TEXT,
      created_by TEXT,
      created_at TEXT NOT NULL,
      approved_at TEXT,
      posted_at TEXT,
      posted_by TEXT,
      notified_at TEXT,
      UNIQUE (tenant_id, fiscal_year)
    );

    CREATE TABLE IF NOT EXISTS benefit_pf_profit_lines (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      declaration_id TEXT NOT NULL,
      employee_id TEXT NOT NULL,
      basis_balance DOUBLE PRECISION NOT NULL DEFAULT 0,
      own_ratio DOUBLE PRECISION NOT NULL DEFAULT 1,
      profit DOUBLE PRECISION NOT NULL DEFAULT 0,
      profit_own DOUBLE PRECISION NOT NULL DEFAULT 0,
      profit_company DOUBLE PRECISION NOT NULL DEFAULT 0,
      adjusted DOUBLE PRECISION NOT NULL DEFAULT 0,
      note TEXT,
      UNIQUE (declaration_id, employee_id)
    );

    -- Balance / profit modifications with audit trail (CPF 5)
    CREATE TABLE IF NOT EXISTS benefit_pf_adjustments (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      employee_id TEXT NOT NULL,
      component TEXT NOT NULL,                       -- OWN | COMPANY | PROFIT_OWN | PROFIT_COMPANY
      mode TEXT NOT NULL,                            -- ADJUST | SET
      amount DOUBLE PRECISION NOT NULL,                          -- signed change actually posted
      previous_value DOUBLE PRECISION NOT NULL,
      new_value DOUBLE PRECISION NOT NULL,
      txn_date TEXT NOT NULL,
      reason TEXT NOT NULL,
      declaration_id TEXT,
      created_by TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_benefit_pf_adj ON benefit_pf_adjustments (tenant_id, employee_id);
  `);

  // Gratuity fund (G1-G5): versioned policy, membership, modifications, yearly statements.
  await sqlite.query(`
    CREATE TABLE IF NOT EXISTS benefit_gratuity_policies (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      effective_from TEXT NOT NULL,
      name TEXT,
      basis TEXT NOT NULL DEFAULT 'BASIC',               -- BASIC | GROSS (last drawn salary)
      slabs TEXT NOT NULL,                               -- JSON [{fromYears, toYears|null, monthsPerYear}]
      separation_scale TEXT NOT NULL,                    -- JSON [{reason, minYears, percent}] entitlement % by exit reason
      min_service_years DOUBLE PRECISION NOT NULL DEFAULT 0,         -- below this nothing is payable
      max_months DOUBLE PRECISION NOT NULL DEFAULT 0,                -- cap in months of wage, 0 = none
      partial_year TEXT NOT NULL DEFAULT 'PRORATA',      -- COMPLETED | PRORATA | ROUND_6M
      eligibility_months INTEGER NOT NULL DEFAULT 0,     -- HR policy: months of service before membership
      auto_enroll INTEGER NOT NULL DEFAULT 1,            -- automatic membership from HR data
      service_from TEXT NOT NULL DEFAULT 'JOINING',      -- JOINING | MEMBERSHIP: service counted from
      fiscal_year_start_month INTEGER NOT NULL DEFAULT 1,
      min_signatures INTEGER NOT NULL DEFAULT 2,         -- gratuity trustee signatures for the yearly statement (0 = none)
      notes TEXT,
      updated_by TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_benefit_gratuity_policies ON benefit_gratuity_policies (tenant_id, effective_from);

    CREATE TABLE IF NOT EXISTS benefit_gratuity_members (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      employee_id TEXT NOT NULL,
      member_no TEXT NOT NULL,
      join_date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'ACTIVE',             -- ACTIVE | EXIT_PENDING | EXITED
      source TEXT NOT NULL DEFAULT 'AUTO',               -- AUTO | MANUAL
      nominee_name TEXT,
      nominee_relation TEXT,
      exit_date TEXT,
      exit_reason TEXT,
      settlement_amount DOUBLE PRECISION,
      settlement_details TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE (tenant_id, employee_id)
    );

    CREATE TABLE IF NOT EXISTS benefit_gratuity_adjustments (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      employee_id TEXT NOT NULL,
      kind TEXT NOT NULL,                                -- AMOUNT | SERVICE_DAYS | WAGE_OVERRIDE
      value DOUBLE PRECISION NOT NULL,                               -- AMOUNT: +/- money, SERVICE_DAYS: +/- days, WAGE_OVERRIDE: wage
      effective_date TEXT NOT NULL,
      reason TEXT NOT NULL,
      previous_amount DOUBLE PRECISION NOT NULL,                     -- accrued gratuity before / after this change
      new_amount DOUBLE PRECISION NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,              -- reversed modifications are deactivated, never deleted
      reversed_by TEXT,
      created_by TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_benefit_gratuity_adj ON benefit_gratuity_adjustments (tenant_id, employee_id);

    CREATE TABLE IF NOT EXISTS benefit_gratuity_statements (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      statement_no TEXT NOT NULL,
      fiscal_year INTEGER NOT NULL,
      as_of TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'DRAFT',              -- DRAFT | APPROVED | PUBLISHED
      members INTEGER NOT NULL DEFAULT 0,
      total_accrued DOUBLE PRECISION NOT NULL DEFAULT 0,
      total_increase DOUBLE PRECISION NOT NULL DEFAULT 0,
      approvals TEXT NOT NULL DEFAULT '[]',
      notes TEXT,
      created_by TEXT,
      created_at TEXT NOT NULL,
      approved_at TEXT,
      published_at TEXT,
      published_by TEXT,
      notified_at TEXT,
      UNIQUE (tenant_id, fiscal_year)
    );

    CREATE TABLE IF NOT EXISTS benefit_gratuity_statement_lines (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      statement_id TEXT NOT NULL,
      employee_id TEXT NOT NULL,
      member_no TEXT,
      service_years DOUBLE PRECISION NOT NULL DEFAULT 0,
      counted_years DOUBLE PRECISION NOT NULL DEFAULT 0,
      wage DOUBLE PRECISION NOT NULL DEFAULT 0,
      accrued DOUBLE PRECISION NOT NULL DEFAULT 0,                   -- full entitlement (termination basis)
      vested_resignation DOUBLE PRECISION NOT NULL DEFAULT 0,        -- entitlement if the member resigned
      adjustments DOUBLE PRECISION NOT NULL DEFAULT 0,
      previous_accrued DOUBLE PRECISION NOT NULL DEFAULT 0,
      increase DOUBLE PRECISION NOT NULL DEFAULT 0,
      UNIQUE (statement_id, employee_id)
    );
  `);
    await sqlite.query("ALTER TABLE benefit_pf_trustees ADD COLUMN IF NOT EXISTS fund TEXT NOT NULL DEFAULT 'PF'");
  // Gratuity: last HR data of a member whose employee record was deleted, so they can still be listed, reported and settled.
    await sqlite.query('ALTER TABLE benefit_gratuity_members ADD COLUMN IF NOT EXISTS employee_snapshot TEXT');

  // Additive columns on our own PF ledger: fund component + profit declaration link.
    await sqlite.query('ALTER TABLE benefit_pf_transactions ADD COLUMN IF NOT EXISTS component TEXT');
  await sqlite.query('ALTER TABLE benefit_pf_transactions ADD COLUMN IF NOT EXISTS declaration_id TEXT');
  await sqlite.query('ALTER TABLE benefit_pf_transactions ADD COLUMN IF NOT EXISTS note TEXT');
}
