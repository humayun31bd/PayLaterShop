export type AccountType = 'ASSET' | 'LIABILITY' | 'EQUITY' | 'REVENUE' | 'EXPENSE';

/**
 * Balance-sheet accounts (Assets / Liabilities / Equity) carry forward their
 * closing balance into the next fiscal year's opening trial balance.
 * Revenue / Expense (P&L) accounts reset to zero at each new year.
 */
export function isBalanceSheetAccount(type: AccountType): boolean {
  return type === 'ASSET' || type === 'LIABILITY' || type === 'EQUITY';
}

export interface Account {
  id: string;
  code: string;
  name: string;
  type: AccountType;
  level: number;
  parentId?: string | null;
  accountSubtype?: string | null;
  isControl: boolean;
  isTransaction: boolean;
  isCashNature: boolean;
  isBankNature: boolean;
  hasCostCenter: boolean;
  isActive: boolean;
  children?: Account[];
}

export interface JournalEntryLine {
  id?: string;
  accountId: string;
  accountCode?: string;
  accountName?: string;
  debit: number;
  credit: number;
  description?: string;
  branchId?: string | null;
  costCenterId?: string | null;
  costCenterName?: string | null;
  costCenterCode?: string | null;
  costCenterRef?: string | null;
}

export type VoucherType = 'JV' | 'PV' | 'RV' | 'CV';
export type VoucherStatus = 'DRAFT' | 'POSTED' | 'CHECKED' | 'APPROVED' | 'REJECTED';

export interface JournalEntry {
  id: string;
  entryNumber: string;
  voucherNumber?: string;
  voucherType?: VoucherType;
  entryDate: string;
  voucherDate?: string;
  description?: string;
  narration?: string;
  status: VoucherStatus;
  branchId?: string | null;
  chequeNumber?: string | null;
  payeeName?: string | null;
  fiscalYear?: string | null;
  periodNumber?: number | null;
  totalAmount?: number;
  lines: JournalEntryLine[];
  createdAt?: string;
  updatedAt?: string;
}

export interface LedgerBalance {
  accountId: string;
  accountCode: string;
  accountName: string;
  accountType: AccountType;
  totalDebit: number;
  totalCredit: number;
  balance: number;
  /** Opening balance = last year's closing balance (balance-sheet accounts only). */
  openingBalance?: number;
}

export type ChequeBookStatus = 'ACTIVE' | 'EXHAUSTED' | 'CANCELLED';

export interface ChequeBook {
  id: string;
  tenantId: string;
  bankAccountId: string;
  chequeBookNumber: string;
  startLeafNumber: number;
  endLeafNumber: number;
  totalLeaves: number;
  status: ChequeBookStatus;
  createdAt: string;
  bankAccountName?: string;
  bankAccountCode?: string;
  availableLeavesCount?: number;
  usedLeavesCount?: number;
  issuedLeavesCount?: number;
  clearedLeavesCount?: number;
  bouncedLeavesCount?: number;
}

export type ChequeLeafStatus = 'AVAILABLE' | 'ISSUED' | 'RECEIVED' | 'PRESENTED' | 'CLEARED' | 'CANCELLED' | 'BOUNCED';

export interface ChequeLeaf {
  id: string;
  tenantId: string;
  chequeBookId?: string | null;
  bankAccountId: string;
  leafNumber: string;
  status: ChequeLeafStatus;
  voucherId?: string | null;
  payeeName?: string | null;
  amount?: number;
  issuedDate?: string | null;
  clearedDate?: string | null;
  bouncedDate?: string | null;
  remarks?: string | null;
  createdAt: string;
  bankAccountName?: string;
  chequeBookNumber?: string;
  pdcCategory?: 'RECEIVED_PDC' | 'ISSUED_PDC' | string;
  maturityAlert?: 'OVERDUE' | 'DUE_TODAY' | 'DUE_THIS_WEEK' | 'FUTURE' | string;
}

export interface ChequeAuditLog {
  id: string;
  tenantId: string;
  chequeLeafId: string;
  actionType: string;
  previousStatus?: string;
  newStatus: string;
  performedBy: string;
  remarks?: string;
  createdAt: string;
}

export interface PdcSummary {
  totalReceivedCount: number;
  totalIssuedCount: number;
  overdueCount: number;
  dueTodayCount: number;
  dueThisWeekCount: number;
}

export interface AccountMapping {
  id?: string;
  moduleKey: string;
  mappingKey: string;
  accountId: string;
  account?: Account;
}

export interface SystemMappingDefinition {
  moduleKey: 'POS' | 'PURCHASE' | 'TAX' | 'INVENTORY' | 'PAYROLL';
  mappingKey: string;
  label: string;
  description: string;
  requiredType: AccountType;
  defaultCodeHint: string;
}

export const SYSTEM_MAPPING_DEFINITIONS: SystemMappingDefinition[] = [
  // Payroll: posted automatically when salaries are marked PAID (one journal per month).
  { moduleKey: 'PAYROLL', mappingKey: 'SALARY_EXPENSE', label: 'Salary & Wages Expense', description: 'Debited with gross pay (basic + allowances + overtime) of every paid salary.', requiredType: 'EXPENSE', defaultCodeHint: '5.20.03' },
  { moduleKey: 'PAYROLL', mappingKey: 'SALARY_BANK', label: 'Salary Payment Bank', description: 'Credited with net pay for employees paid by BANK / mobile banking.', requiredType: 'ASSET', defaultCodeHint: '1.10.01.002' },
  { moduleKey: 'PAYROLL', mappingKey: 'SALARY_CASH', label: 'Salary Payment Cash', description: 'Credited with net pay for employees paid in CASH. Falls back to the bank account if not set.', requiredType: 'ASSET', defaultCodeHint: '1.10.01.001' },
  { moduleKey: 'PAYROLL', mappingKey: 'SALARY_DEDUCTIONS', label: 'Other Salary Deductions Payable', description: 'Credited with deductions that have no own account below (welfare fund, revenue stamp, absence, fines). Also the fallback for any unmapped head.', requiredType: 'LIABILITY', defaultCodeHint: '2.10' },
  { moduleKey: 'PAYROLL', mappingKey: 'SALARY_DED_PF', label: 'PF Payable', description: 'Credited with provident fund deducted from salary until it is remitted to the PF trust.', requiredType: 'LIABILITY', defaultCodeHint: '2.10.04' },
  { moduleKey: 'PAYROLL', mappingKey: 'SALARY_DED_TAX', label: 'Income Tax Payable (TDS)', description: 'Credited with income tax withheld from salary until it is deposited with the tax authority.', requiredType: 'LIABILITY', defaultCodeHint: '2.10.03' },
  { moduleKey: 'PAYROLL', mappingKey: 'SALARY_DED_LOAN', label: 'Staff Loans Receivable', description: 'Credited with staff loan installments (house, vehicle, personal, PF loan) recovered from salary.', requiredType: 'ASSET', defaultCodeHint: '1.10.04' },
  { moduleKey: 'PAYROLL', mappingKey: 'SALARY_DED_ADVANCE', label: 'Salary Advances Receivable', description: 'Credited with salary advance installments recovered from salary.', requiredType: 'ASSET', defaultCodeHint: '1.10.04' },
  // POS & Retail Sales Module
  {
    moduleKey: 'POS',
    mappingKey: 'POS_CASH',
    label: 'POS Cash Register Account',
    description: 'Receives daily cash collected at checkout counters and POS cash floats.',
    requiredType: 'ASSET',
    defaultCodeHint: '1.10.01'
  },
  {
    moduleKey: 'POS',
    mappingKey: 'POS_BANK',
    label: 'POS Card & Merchant Settlement Bank',
    description: 'Receives debit/credit card swipe payments and POS digital merchant settlements.',
    requiredType: 'ASSET',
    defaultCodeHint: '1.10.02'
  },
  {
    moduleKey: 'POS',
    mappingKey: 'POS_REVENUE',
    label: 'POS Sales Revenue Account',
    description: 'Credits retail grocery product sales income for every completed POS invoice.',
    requiredType: 'REVENUE',
    defaultCodeHint: '4.10.01'
  },
  {
    moduleKey: 'POS',
    mappingKey: 'POS_RECEIVABLE',
    label: 'POS Corporate Customer AR Account',
    description: 'Accounts Receivable control account for credit sales to corporate accounts.',
    requiredType: 'ASSET',
    defaultCodeHint: '1.20.02'
  },

  // Purchasing & AP Module
  {
    moduleKey: 'PURCHASE',
    mappingKey: 'PURCHASE_AP',
    label: 'Accounts Payable (AP - Trade Vendors)',
    description: 'Credits wholesale supplier bills and distributor trade accounts payable.',
    requiredType: 'LIABILITY',
    defaultCodeHint: '2.10.01'
  },
  {
    moduleKey: 'PURCHASE',
    mappingKey: 'PURCHASE_COGS',
    label: 'Cost of Goods Sold (COGS - Purchases)',
    description: 'Debits cost of stock purchased from agricultural suppliers & wholesalers.',
    requiredType: 'EXPENSE',
    defaultCodeHint: '5.10.01'
  },

  // Tax & Regulatory Compliance
  {
    moduleKey: 'TAX',
    mappingKey: 'VAT_PAYABLE',
    label: 'NBR VAT Output / VDS Payable',
    description: 'Holds NBR Bangladesh 7.5%/15% VAT collected and VDS deducted at source.',
    requiredType: 'LIABILITY',
    defaultCodeHint: '2.10.03'
  },
  {
    moduleKey: 'TAX',
    mappingKey: 'TDS_PAYABLE',
    label: 'NBR Income Tax TDS Payable (Sec 52)',
    description: 'Holds NBR Bangladesh withholding tax (TDS) deducted from supplier bills.',
    requiredType: 'LIABILITY',
    defaultCodeHint: '2.10.02'
  },

  // Inventory & Asset Management
  {
    moduleKey: 'INVENTORY',
    mappingKey: 'INVENTORY_ASSET',
    label: 'Inventory Asset Stock Account',
    description: 'Controls valuation of store inventory (Produce, Frozen, Dry & Packaged goods).',
    requiredType: 'ASSET',
    defaultCodeHint: '1.20.01'
  }
];

export interface VoucherPolicySettings {
  requireCashierApproval: boolean;
  posVoucherControl: 'DIRECT_POST' | 'ACCOUNTANT_APPROVAL';
  directPostSystemVouchers: boolean;
  pvCode: string;
  rvCode: string;
  cvCode: string;
  jvCode: string;
  numberingFormula: string;
  resetPeriod: 'YEARLY' | 'QUARTERLY' | 'MONTHLY' | 'NEVER';
  seqPadding: number;
}

export interface AccountingCostCenter {
  id: string;
  code: string;
  name: string;
  sourceType: string;
  sourceId?: string | null;
  category?: string | null;
  monthlyBudget: number;
  isActive: boolean;
}

export interface AccountingBranch {
  id: string;
  name: string;
  isMainBranch?: boolean;
}
