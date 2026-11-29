import { AnyPgColumn, pgTable, integer, text, doublePrecision, boolean, timestamp, jsonb, unique, check, uniqueIndex, index } from 'drizzle-orm/pg-core';

// Cloud Centralized Voucher Ledger Schema (SQLite compatible)

export const cloudVouchers = pgTable('cloud_vouchers', {
  id: text('id').primaryKey(),
  tenantId: text('tenant_id').notNull(),
  branchId: text('branch_id'),
  voucherNumber: text('voucher_number').notNull(),
  voucherType: text('voucher_type').notNull(),
  voucherDate: timestamp('voucher_date', { withTimezone: true }).notNull(),
  fiscalYear: text('fiscal_year').notNull(),
  periodNumber: integer('period_number').notNull(),
  fundId: text('fund_id'),
  costCenterId: text('cost_center_id'),
  narration: text('narration').notNull(),
  totalAmount: doublePrecision('total_amount').notNull(),
  status: text('status').notNull(),
  makerId: text('maker_id').notNull(),
  checkerId: text('checker_id'),
  approverId: text('approver_id'),
  localDeviceId: text('local_device_id'),
  syncedAt: timestamp('synced_at', { withTimezone: true }).defaultNow(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const cloudGlLedger = pgTable('cloud_gl_ledger', {
  id: text('id').primaryKey(),
  tenantId: text('tenant_id').notNull(),
  voucherId: text('voucher_id').references(() => cloudVouchers.id).notNull(),
  voucherNumber: text('voucher_number').notNull(),
  voucherDate: timestamp('voucher_date', { withTimezone: true }).notNull(),
  accountId: text('account_id').notNull(),
  costCenterId: text('cost_center_id'),
  fundId: text('fund_id'),
  debitAmount: doublePrecision('debit_amount').notNull(),
  creditAmount: doublePrecision('credit_amount').notNull(),
  postedAt: timestamp('posted_at', { withTimezone: true }).defaultNow(),
  fiscalYear: text('fiscal_year').notNull(),
  periodNumber: integer('period_number').notNull(),
});

// Client Hosted Websites Schema
export const clientWebsites = pgTable('client_websites', {
  id: text('id').primaryKey(),
  tenantId: text('tenant_id').notNull(),
  clientId: text('client_id'),
  domainName: text('domain_name').notNull().unique(),
  appType: text('app_type').notNull(), // 'nextjs', 'laravel', 'static'
  appPort: integer('app_port'),
  documentRoot: text('document_root'),
  phpVersion: text('php_version'),
  status: text('status').default('pending').notNull(), // 'pending', 'active', 'error'
  sslActive: boolean('ssl_active').default(false).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

// Client Onboarding & Self-Service Subscriptions Schema
export const onboardingSubscriptions = pgTable('onboarding_subscriptions', {
  id: text('id').primaryKey(),
  companyName: text('company_name').notNull(),
  email: text('email').notNull(),
  passwordHash: text('password_hash').notNull(),
  subdomain: text('subdomain').notNull().unique(),
  packagePlan: text('package_plan').notNull(), // 'basic', 'standard', 'premium', 'free'
  billingCycle: text('billing_cycle').default('annual').notNull(),
  paymentStatus: text('payment_status').default('pending').notNull(), // 'pending', 'paid'
  emailVerified: boolean('email_verified').default(false).notNull(),
  verificationToken: text('verification_token'),
  vpsProvisioned: boolean('vps_provisioned').default(false).notNull(),
  clientUrl: text('client_url'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});



