import { AnyPgColumn, pgTable, integer, text, doublePrecision, boolean, timestamp, jsonb, unique, check, uniqueIndex, index } from 'drizzle-orm/pg-core';
import { sql, relations } from 'drizzle-orm';
import { tenants, branches, counters, clients, suppliers, categories } from './schema';

// --- Accounting Module Tables ---

export const accounts = pgTable('accounts', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }).notNull(),
  code: text('code').notNull(), // e.g. 1.10.01.001.001
  name: text('name').notNull(),
  type: text('type').notNull(), // ASSET, LIABILITY, EQUITY, REVENUE, EXPENSE
  accountSubtype: text('account_subtype'), // e.g., FIXED_ASSET, INVENTORY, RECEIVABLES, PAYABLES
  level: integer('level').notNull(), // 1 to 5
  parentId: text('parent_id'), // Self-referential for tree structure
  isControl: boolean('is_control').default(false).notNull(), // True if it cannot have direct transactions
  isTransaction: boolean('is_transaction').default(false).notNull(),
  isCashNature: boolean('is_cash_nature').default(false).notNull(),
  isBankNature: boolean('is_bank_nature').default(false).notNull(),
  hasCostCenter: boolean('has_cost_center').default(false).notNull(),
  isActive: boolean('is_active').default(true).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  check('account_type_check', sql`${t.type} IN ('ASSET','LIABILITY','EQUITY','REVENUE','EXPENSE')`),
  check('account_level_check', sql`${t.level} BETWEEN 1 AND 5`),
]);

export const costCenters = pgTable('cost_centers', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }).notNull(),
  code: text('code').default('CC-001').notNull(),
  name: text('name').notNull(),
  sourceType: text('source_type').default('GENERAL').notNull(), // 'BRANCH', 'EMPLOYEE', 'SUPPLIER', 'CUSTOMER', 'DEALER', 'CAR_VEHICLE', 'GENERAL'
  sourceId: text('source_id'),
  category: text('category'),
  monthlyBudget: doublePrecision('monthly_budget').default(0).notNull(),
  isActive: boolean('is_active').default(true).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  check('cc_source_type_check', sql`${t.sourceType} IN ('BRANCH','EMPLOYEE','SUPPLIER','CUSTOMER','DEALER','CAR_VEHICLE','PROJECT','GENERAL')`),
]);

export const financialYears = pgTable('financial_years', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }).notNull(),
  name: text('name').notNull(), // e.g., 'FY2026-2027'
  fromDate: timestamp('from_date', { withTimezone: true }).notNull(),
  toDate: timestamp('to_date', { withTimezone: true }).notNull(),
  isActive: boolean('is_active').default(false).notNull(),
  isClosed: boolean('is_closed').default(false).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const financialPeriods = pgTable('financial_periods', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').notNull(),
  financialYearId: text('financial_year_id').references(() => financialYears.id, { onDelete: 'cascade' }).notNull(),
  periodNumber: integer('period_number').notNull(), // 1 to 13
  periodName: text('period_name').notNull(), // e.g., 'July 2026', 'Period 13 Closing'
  fromDate: timestamp('from_date', { withTimezone: true }).notNull(),
  toDate: timestamp('to_date', { withTimezone: true }).notNull(),
  isLocked: boolean('is_locked').default(false).notNull(),
  lockedAt: timestamp('locked_at', { withTimezone: true }),
  lockedBy: text('locked_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  check('period_num_check', sql`${t.periodNumber} BETWEEN 1 AND 13`),
]);

export const journalEntries = pgTable('journal_entries', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }).notNull(),
  entryNumber: text('entry_number').notNull(), // Unique per tenant e.g. JE-2026-0001
  referenceType: text('reference_type'), // INVOICE, PURCHASE, PAYROLL, MANUAL, etc.
  referenceId: text('reference_id'), // e.g. invoice_id or payroll_id
  entryDate: timestamp('entry_date', { withTimezone: true }).notNull(),
  description: text('description'),
  status: text('status').default('DRAFT').notNull(), // DRAFT, POSTED, VOID
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  check('je_status_check', sql`${t.status} IN ('DRAFT','POSTED','VOID')`),
]);

export const journalEntryLines = pgTable('journal_entry_lines', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  journalEntryId: text('journal_entry_id').references(() => journalEntries.id, { onDelete: 'cascade' }).notNull(),
  accountId: text('account_id').references(() => accounts.id).notNull(),
  debit: doublePrecision('debit').default(0).notNull(),
  credit: doublePrecision('credit').default(0).notNull(),
  description: text('description'),
  
  // Dimensions / Tags
  branchId: text('branch_id').references(() => branches.id),
  costCenterId: text('cost_center_id').references(() => costCenters.id),
  categoryId: text('category_id').references(() => categories.id), // Product Category
  supplierId: text('supplier_id').references(() => suppliers.id),
  clientId: text('client_id').references(() => clients.id),
  counterId: text('counter_id').references(() => counters.id),
  
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  check('debit_credit_check', sql`${t.debit} >= 0 AND ${t.credit} >= 0 AND (${t.debit} > 0 OR ${t.credit} > 0)`),
]);

export const journalEntriesRelations = relations(journalEntries, ({ many }) => ({
  lines: many(journalEntryLines),
}));

export const journalEntryLinesRelations = relations(journalEntryLines, ({ one }) => ({
  journalEntry: one(journalEntries, {
    fields: [journalEntryLines.journalEntryId],
    references: [journalEntries.id],
  }),
  account: one(accounts, {
    fields: [journalEntryLines.accountId],
    references: [accounts.id],
  }),
  costCenter: one(costCenters, {
    fields: [journalEntryLines.costCenterId],
    references: [costCenters.id],
  }),
}));

// --- Vouchers & Sub-Ledger Sync Tables ---

export const chequeBooks = pgTable('cheque_books', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }).notNull(),
  bankAccountId: text('bank_account_id').references(() => accounts.id).notNull(),
  chequeBookNumber: text('cheque_book_number').notNull(),
  startLeafNumber: integer('start_leaf_number').notNull(),
  endLeafNumber: integer('end_leaf_number').notNull(),
  totalLeaves: integer('total_leaves').notNull(),
  status: text('status').default('ACTIVE').notNull(), // ACTIVE, EXHAUSTED, CANCELLED
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  check('cheque_book_status_check', sql`${t.status} IN ('ACTIVE','EXHAUSTED','CANCELLED')`),
]);

export const chequeLeaves = pgTable('cheque_leaves', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }).notNull(),
  chequeBookId: text('cheque_book_id').references(() => chequeBooks.id),
  bankAccountId: text('bank_account_id').references(() => accounts.id).notNull(),
  leafNumber: text('leaf_number').notNull(),
  status: text('status').default('AVAILABLE').notNull(), // AVAILABLE, ISSUED, RECEIVED, PRESENTED, CLEARED, CANCELLED, BOUNCED
  voucherId: text('voucher_id'),
  payeeName: text('payee_name'),
  amount: doublePrecision('amount').default(0.0),
  issuedDate: timestamp('issued_date', { withTimezone: true }),
  clearedDate: timestamp('cleared_date', { withTimezone: true }),
  bouncedDate: timestamp('bounced_date', { withTimezone: true }),
  remarks: text('remarks'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  check('cheque_leaf_status_check', sql`${t.status} IN ('AVAILABLE','ISSUED','RECEIVED','PRESENTED','CLEARED','CANCELLED','BOUNCED')`),
]);

export const vouchers = pgTable('vouchers', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }).notNull(),
  voucherNumber: text('voucher_number').notNull(),
  voucherType: text('voucher_type').notNull(), // RV, PV, JV, CV
  voucherDate: timestamp('voucher_date', { withTimezone: true }).notNull(),
  fiscalYear: text('fiscal_year').notNull(),
  periodNumber: integer('period_number').notNull(),
  fundId: text('fund_id'),
  costCenterId: text('cost_center_id').references(() => costCenters.id),
  chequeLeafId: text('cheque_leaf_id').references(() => chequeLeaves.id),
  chequeNumber: text('cheque_number'),
  narration: text('narration').notNull(),
  totalAmount: doublePrecision('total_amount').notNull(),
  status: text('status').default('DRAFT').notNull(), // DRAFT, SUBMITTED, CHECKED, APPROVED, POSTED, REJECTED, VOID
  makerId: text('maker_id').notNull(),
  checkerId: text('checker_id'),
  approverId: text('approver_id'),
  syncStatus: text('sync_status').default('PENDING').notNull(), // PENDING, SYNCED, FAILED
  syncedAt: timestamp('synced_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  check('voucher_type_check', sql`${t.voucherType} IN ('RV','PV','JV','CV')`),
  check('voucher_status_check', sql`${t.status} IN ('DRAFT','SUBMITTED','CHECKED','APPROVED','POSTED','REJECTED','VOID')`),
  check('voucher_sync_status_check', sql`${t.syncStatus} IN ('PENDING','SYNCED','FAILED')`),
]);

export const voucherLines = pgTable('voucher_lines', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  voucherId: text('voucher_id').references(() => vouchers.id, { onDelete: 'cascade' }).notNull(),
  accountId: text('account_id').references(() => accounts.id).notNull(),
  costCenterId: text('cost_center_id').references(() => costCenters.id),
  debit: doublePrecision('debit').default(0).notNull(),
  credit: doublePrecision('credit').default(0).notNull(),
  narration: text('narration'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  check('voucher_line_debit_credit_check', sql`${t.debit} >= 0 AND ${t.credit} >= 0 AND (${t.debit} > 0 OR ${t.credit} > 0)`),
]);

export const syncQueue = pgTable('sync_queue', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').notNull(),
  entityType: text('entity_type').notNull(), // VOUCHER, ACCOUNT, BUDGET
  entityId: text('entity_id').notNull(),
  action: text('action').notNull(), // INSERT, UPDATE, DELETE
  payload: text('payload').notNull(), // Encrypted/JSON string
  status: text('status').default('PENDING').notNull(), // PENDING, PROCESSING, SYNCED, FAILED
  retryCount: integer('retry_count').default(0).notNull(),
  lastError: text('last_error'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  syncedAt: timestamp('synced_at', { withTimezone: true }),
}, (t) => [
  check('sync_queue_status_check', sql`${t.status} IN ('PENDING','PROCESSING','SYNCED','FAILED')`),
]);

export const tdsVdsRates = pgTable('tds_vds_rates', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').notNull(),
  categoryName: text('category_name').notNull(), // e.g. 'Vendor Supply', 'Consultancy Fee', 'Rent'
  tdsPercentage: doublePrecision('tds_percentage').default(0.0).notNull(),
  vdsPercentage: doublePrecision('vds_percentage').default(0.0).notNull(),
  effectiveDate: timestamp('effective_date', { withTimezone: true }).notNull(),
  isActive: boolean('is_active').default(true).notNull(),
});

export const fixedAssets = pgTable('fixed_assets', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').notNull(),
  assetTag: text('asset_tag').notNull(),
  assetName: text('asset_name').notNull(),
  assetCategoryId: text('asset_category_id'),
  costCenterId: text('cost_center_id').references(() => costCenters.id),
  acquisitionDate: timestamp('acquisition_date', { withTimezone: true }).notNull(),
  purchaseCost: doublePrecision('purchase_cost').notNull(),
  salvageValue: doublePrecision('salvage_value').default(0.0).notNull(),
  usefulLifeMonths: integer('useful_life_months').notNull(),
  depreciationMethod: text('depreciation_method').default('STRAIGHT_LINE').notNull(), // STRAIGHT_LINE, REDUCING_BALANCE
  depreciationRate: doublePrecision('depreciation_rate').default(0.0).notNull(), // Percentage rate for REDUCING_BALANCE e.g. 20.0
  accumulatedDepreciation: doublePrecision('accumulated_depreciation').default(0.0).notNull(),
  bookValue: doublePrecision('book_value').notNull(),
  depreciationExpenseAccountId: text('depreciation_expense_account_id').notNull(),
  accumulatedDepreciationAccountId: text('accumulated_depreciation_account_id').notNull(),
  status: text('status').default('ACTIVE').notNull(), // ACTIVE, DISPOSED, WRITE_OFF
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  check('asset_dep_method_check', sql`${t.depreciationMethod} IN ('STRAIGHT_LINE','REDUCING_BALANCE')`),
  check('asset_status_check', sql`${t.status} IN ('ACTIVE','DISPOSED','WRITE_OFF')`),
]);

export const exchangeRates = pgTable('exchange_rates', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').notNull(),
  currencyCode: text('currency_code').notNull(), // e.g. 'USD', 'EUR', 'SAR'
  baseCurrency: text('base_currency').default('BDT').notNull(),
  exchangeRate: doublePrecision('exchange_rate').notNull(), // e.g. 118.50 BDT per 1 USD
  effectiveDate: timestamp('effective_date', { withTimezone: true }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const recurringVouchers = pgTable('recurring_vouchers', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').notNull(),
  templateName: text('template_name').notNull(),
  voucherType: text('voucher_type').notNull(),
  frequency: text('frequency').default('MONTHLY').notNull(), // MONTHLY, QUARTERLY, ANNUAL
  amount: doublePrecision('amount').notNull(),
  payloadJson: text('payload_json').notNull(), // JSON string containing lines & narration
  nextRunDate: timestamp('next_run_date', { withTimezone: true }).notNull(),
  lastRunDate: timestamp('last_run_date', { withTimezone: true }),
  totalRuns: integer('total_runs').default(0).notNull(),
  maxRuns: integer('max_runs'),
  isActive: boolean('is_active').default(true).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  check('rec_freq_check', sql`${t.frequency} IN ('MONTHLY','QUARTERLY','ANNUAL')`),
]);

export const voucherAuditComments = pgTable('voucher_audit_comments', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').notNull(),
  voucherId: text('voucher_id').references(() => vouchers.id, { onDelete: 'cascade' }).notNull(),
  auditorId: text('auditor_id').notNull(),
  auditorType: text('auditor_type').default('INTERNAL').notNull(), // INTERNAL, EXTERNAL
  queryType: text('query_type').default('OBSERVATION').notNull(), // OBSERVATION, COMPLIANCE_QUERY, DOCUMENT_REQUEST, FLAG
  commentText: text('comment_text').notNull(),
  status: text('status').default('OPEN').notNull(), // OPEN, RESPONDED, RESOLVED, CLOSED
  managementResponse: text('management_response'),
  respondedBy: text('responded_by'),
  respondedAt: timestamp('responded_at', { withTimezone: true }),
  resolvedAt: timestamp('resolved_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  check('audit_query_type_check', sql`${t.queryType} IN ('OBSERVATION','COMPLIANCE_QUERY','DOCUMENT_REQUEST','FLAG')`),
  check('audit_status_check', sql`${t.status} IN ('OPEN','RESPONDED','RESOLVED','CLOSED')`),
]);

export const chequeBooksRelations = relations(chequeBooks, ({ many, one }) => ({
  leaves: many(chequeLeaves),
  bankAccount: one(accounts, {
    fields: [chequeBooks.bankAccountId],
    references: [accounts.id],
  }),
}));

export const chequeLeavesRelations = relations(chequeLeaves, ({ one }) => ({
  chequeBook: one(chequeBooks, {
    fields: [chequeLeaves.chequeBookId],
    references: [chequeBooks.id],
  }),
  voucher: one(vouchers, {
    fields: [chequeLeaves.voucherId],
    references: [vouchers.id],
  }),
}));

export const vouchersRelations = relations(vouchers, ({ many, one }) => ({
  lines: many(voucherLines),
  auditComments: many(voucherAuditComments),
  chequeLeaf: one(chequeLeaves, {
    fields: [vouchers.chequeLeafId],
    references: [chequeLeaves.id],
  }),
}));

export const voucherLinesRelations = relations(voucherLines, ({ one }) => ({
  voucher: one(vouchers, {
    fields: [voucherLines.voucherId],
    references: [vouchers.id],
  }),
  account: one(accounts, {
    fields: [voucherLines.accountId],
    references: [accounts.id],
  }),
}));

export const accountMappings = pgTable('account_mappings', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').notNull(),
  moduleKey: text('module_key').notNull(), // 'POS', 'PURCHASE', 'TAX', 'INVENTORY'
  mappingKey: text('mapping_key').notNull(), // e.g. 'POS_CASH', 'POS_BANK', 'POS_REVENUE', 'AP_VENDORS', 'VAT_PAYABLE'
  accountId: text('account_id').references(() => accounts.id, { onDelete: 'cascade' }).notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  uniqueIndex('idx_account_mapping_tenant_key').on(t.tenantId, t.moduleKey, t.mappingKey),
]);

export const accountMappingsRelations = relations(accountMappings, ({ one }) => ({
  account: one(accounts, {
    fields: [accountMappings.accountId],
    references: [accounts.id],
  }),
}));

export const chequeLeafAuditLogs = pgTable('cheque_leaf_audit_logs', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').notNull(),
  chequeLeafId: text('cheque_leaf_id').references(() => chequeLeaves.id, { onDelete: 'cascade' }).notNull(),
  actionType: text('action_type').notNull(), // CREATED, ISSUED, PDC_RECEIVED, DEPOSITED, CLEARED, BOUNCED, CANCELLED
  previousStatus: text('previous_status'),
  newStatus: text('new_status').notNull(),
  performedBy: text('performed_by').default('System / Financial Controller').notNull(),
  remarks: text('remarks'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const chequeLeafAuditLogsRelations = relations(chequeLeafAuditLogs, ({ one }) => ({
  chequeLeaf: one(chequeLeaves, {
    fields: [chequeLeafAuditLogs.chequeLeafId],
    references: [chequeLeaves.id],
  }),
}));

export const voucherEntryPolicies = pgTable('voucher_entry_policies', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').notNull().unique(),
  requireCashierApproval: boolean('require_cashier_approval').default(true).notNull(),
  posVoucherControl: text('pos_voucher_control').default('ACCOUNTANT_APPROVAL').notNull(),
  directPostSystemVouchers: boolean('direct_post_system_vouchers').default(true).notNull(),
  numberingFormula: text('numbering_formula').default('{TYPE}-{YYYY}-{MM}-{DD}-{SEQ}').notNull(),
  resetPeriod: text('reset_period').default('YEARLY').notNull(),
  pvCode: text('pv_code').default('PV').notNull(),
  rvCode: text('rv_code').default('RV').notNull(),
  cvCode: text('cv_code').default('CV').notNull(),
  jvCode: text('jv_code').default('JV').notNull(),
  seqPadding: integer('seq_padding').default(6).notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});
export const fiscalYearOpeningBalances = pgTable('fiscal_year_opening_balances', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }).notNull(),
  financialYearId: text('financial_year_id').references(() => financialYears.id, { onDelete: 'cascade' }).notNull(),
  accountId: text('account_id').references(() => accounts.id, { onDelete: 'cascade' }).notNull(),
  openingDebit: doublePrecision('opening_debit').default(0).notNull(),
  openingCredit: doublePrecision('opening_credit').default(0).notNull(),
  openingNet: doublePrecision('opening_net').default(0).notNull(),
  isGenesis: boolean('is_genesis').default(false).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  unique('uq_tenant_fy_account_ob').on(t.tenantId, t.financialYearId, t.accountId)
]);

export const fiscalYearOpeningBalancesRelations = relations(fiscalYearOpeningBalances, ({ one }) => ({
  financialYear: one(financialYears, {
    fields: [fiscalYearOpeningBalances.financialYearId],
    references: [financialYears.id],
  }),
  account: one(accounts, {
    fields: [fiscalYearOpeningBalances.accountId],
    references: [accounts.id],
  }),
}));

export const yearEndClosingAudit = pgTable('year_end_closing_audit', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }).notNull(),
  financialYearId: text('financial_year_id').references(() => financialYears.id).notNull(),
  closingJournalEntryId: text('closing_journal_entry_id').notNull(),
  netIncomeAmount: doublePrecision('net_income_amount').notNull(),
  closedByUserId: text('closed_by_user_id').notNull(),
  closedAt: timestamp('closed_at', { withTimezone: true }).defaultNow().notNull(),
});
