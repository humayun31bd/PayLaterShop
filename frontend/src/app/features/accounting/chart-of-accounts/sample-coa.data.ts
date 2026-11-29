export type SampleCoaType = 'ASSET' | 'LIABILITY' | 'EQUITY' | 'REVENUE' | 'EXPENSE';

export interface SampleCoaAccount {
  code: string;
  name: string;
  type: SampleCoaType;
  level: number;
  parentCode: string | null;
  isLeaf: boolean;
}

const CATEGORY_TYPES: Record<string, SampleCoaType> = {
  ASSETS: 'ASSET',
  LIABILITIES: 'LIABILITY',
  EQUITY: 'EQUITY',
  INCOME: 'REVENUE',
  EXPENSES: 'EXPENSE'
};

export const SAMPLE_COA_MARKDOWN = `1. ASSETS
├── 1000 CURRENT ASSETS
│   ├── 1100 CASH AND BANK
│   │   ├── 1101 Cash in Hand
│   │   ├── 1102 Bank – Operating Account
│   │   ├── 1103 Bank – Security Deposit Account
│   │   └── 1104 Petty Cash
│   ├── 1200 RECEIVABLES
│   │   ├── 1201 Tenant Rent Receivable
│   │   ├── 1202 Utility Recovery Receivable
│   │   ├── 1203 Service Charge Receivable
│   │   ├── 1204 Late Fee Receivable
│   │   └── 1205 Other Tenant Receivable
│   ├── 1300 PREPAID EXPENSES
│   │   ├── 1301 Prepaid Rent
│   │   ├── 1302 Prepaid Insurance
│   │   └── 1303 Prepaid Maintenance
│   └── 1400 OTHER CURRENT ASSETS
│       ├── 1401 Security Deposits Held
│       ├── 1402 Advance from Tenant
│       └── 1403 Tenant Credit Balance
├── 1500 FIXED ASSETS
│   ├── 1510 PROPERTY AND EQUIPMENT
│   │   ├── 1511 Land
│   │   ├── 1512 Buildings
│   │   ├── 1513 Furniture and Fixtures
│   │   ├── 1514 Office Equipment
│   │   └── 1515 Vehicles
│   └── 1590 ACCUMULATED DEPRECIATION
│       ├── 1591 Accumulated Depreciation – Buildings
│       ├── 1592 Accumulated Depreciation – Furniture and Fixtures
│       ├── 1593 Accumulated Depreciation – Office Equipment
│       └── 1594 Accumulated Depreciation – Vehicles

2. LIABILITIES
├── 2000 CURRENT LIABILITIES
│   ├── 2100 ACCOUNTS PAYABLE
│   │   ├── 2101 Vendor Payable
│   │   ├── 2102 Utility Payable
│   │   └── 2103 Maintenance Contractor Payable
│   ├── 2200 TENANT LIABILITIES
│   │   ├── 2201 Security Deposit Payable
│   │   ├── 2202 Advance Rent Received
│   │   ├── 2203 Utility Deposit Payable
│   │   └── 2204 Tenant Credit / Refund Payable
│   ├── 2300 TAXES PAYABLE
│   │   ├── 2301 VAT Payable
│   │   ├── 2302 Income Tax Payable
│   │   └── 2303 Withholding Tax Payable
│   └── 2400 ACCRUED LIABILITIES
│       ├── 2401 Accrued Salary Payable
│       ├── 2402 Accrued Utility Expense
│       └── 2403 Accrued Maintenance Expense
└── 2500 LONG-TERM LIABILITIES
    ├── 2510 LOANS
    │   ├── 2511 Property Loan Payable
    │   └── 2512 Equipment Loan Payable
    └── 2590 OTHER LONG-TERM LIABILITIES
        └── 2591 Deferred Income

3. EQUITY
└── 3000 OWNER'S EQUITY
    ├── 3100 CAPITAL ACCOUNTS
    │   ├── 3101 Owner's Capital
    │   └── 3102 Partner's Capital
    ├── 3200 RETAINED EARNINGS
    │   └── 3201 Retained Earnings
    └── 3300 OWNER'S DRAWINGS
        └── 3301 Owner's Draw

4. INCOME
├── 4000 RENTAL INCOME
│   ├── 4100 RESIDENTIAL RENT INCOME
│   │   ├── 4101 Monthly Rent Income
│   │   ├── 4102 Advance Rent Income
│   │   └── 4103 Rent Adjustment Income
│   ├── 4200 COMMERCIAL RENT INCOME
│   │   ├── 4201 Shop Rent Income
│   │   ├── 4202 Office Rent Income
│   │   └── 4203 Warehouse Rent Income
│   └── 4300 PARKING AND STORAGE INCOME
│       ├── 4301 Parking Income
│       └── 4302 Storage Income
├── 4400 SERVICE AND RECOVERY INCOME
│   ├── 4410 SERVICE CHARGE INCOME
│   │   ├── 4411 Common Area Service Charge
│   │   └── 4412 Security Service Charge
│   ├── 4420 UTILITY RECOVERY INCOME
│   │   ├── 4421 Electricity Recovery
│   │   ├── 4422 Water Recovery
│   │   ├── 4423 Gas Recovery
│   │   └── 4424 Internet / Cable Recovery
│   └── 4430 OTHER TENANT INCOME
│       ├── 4431 Late Fee Income
│       ├── 4432 Application Fee Income
│       ├── 4433 Lease / Agreement Fee Income
│       └── 4434 Laundry and Miscellaneous Income
└── 4900 OTHER INCOME
    └── 4910 MISCELLANEOUS INCOME
        ├── 4911 Interest Income
        └── 4912 Gain on Asset Disposal

5. EXPENSES
├── 5000 PROPERTY OPERATING EXPENSES
│   ├── 5100 REPAIR AND MAINTENANCE
│   │   ├── 5101 Building Repair and Maintenance
│   │   ├── 5102 Plumbing Expense
│   │   ├── 5103 Electrical Expense
│   │   ├── 5104 Painting Expense
│   │   └── 5105 Cleaning Expense
│   ├── 5200 UTILITIES EXPENSE
│   │   ├── 5201 Electricity Expense
│   │   ├── 5202 Water Expense
│   │   ├── 5203 Gas Expense
│   │   └── 5204 Internet / Cable Expense
│   ├── 5300 PROPERTY INSURANCE
│   │   └── 5301 Property Insurance Expense
│   └── 5400 PROPERTY TAXES
│       ├── 5401 Property Tax Expense
│       └── 5402 Municipal / Holding Tax Expense
├── 5500 ADMINISTRATIVE EXPENSES
│   ├── 5510 SALARIES AND WAGES
│   │   ├── 5511 Management Salary
│   │   ├── 5512 Security Guard Salary
│   │   ├── 5513 Cleaner Salary
│   │   └── 5514 Staff Benefits
│   ├── 5520 OFFICE EXPENSES
│   │   ├── 5521 Office Rent
│   │   ├── 5522 Office Supplies
│   │   ├── 5523 Communication Expense
│   │   └── 5524 Printing and Stationery
│   └── 5530 PROFESSIONAL FEES
│       ├── 5531 Legal and Professional Fees
│       ├── 5532 Accounting and Audit Fees
│       └── 5533 Property Management Fee
├── 5600 FINANCE EXPENSES
│   ├── 5610 INTEREST EXPENSES
│   │   ├── 5611 Interest on Property Loan
│   │   └── 5612 Bank Charges
│   └── 5690 OTHER FINANCE EXPENSES
│       └── 5691 Loan Processing Expense
└── 5900 OTHER EXPENSES
    └── 5910 MISCELLANEOUS EXPENSES
        ├── 5911 Bad Debt Expense
        ├── 5912 Loss on Asset Disposal
        └── 5913 Miscellaneous Expense
`;

export function parseSampleCoa(markdown: string = SAMPLE_COA_MARKDOWN): SampleCoaAccount[] {
  const lines = markdown.split('\n').map(l => l.replace(/\r$/, ''));
  const result: SampleCoaAccount[] = [];
  let currentType: SampleCoaType = 'ASSET';
  const stack: SampleCoaAccount[] = [];

  for (const line of lines) {
    const catMatch = line.match(/^\d+\.\s+(ASSETS|LIABILITIES|EQUITY|INCOME|EXPENSES)\s*$/);
    if (catMatch) {
      currentType = CATEGORY_TYPES[catMatch[1]] ?? 'ASSET';
      stack.length = 0;
      continue;
    }

    const idx = line.indexOf('── ');
    if (idx === -1) continue;

    // The box-drawing marker (├ or └) is positioned at 4-space columns per depth level.
    const markerPos = idx - 1;
    const depth = Math.max(0, Math.floor(markerPos / 4));
    const level = depth + 1;

    const rest = line.slice(idx + 3).trim();
    const m = rest.match(/^(\d+)\s+(.+)$/);
    if (!m) continue;

    const code = m[1];
    const name = m[2].trim();

    while (stack.length && stack[stack.length - 1].level >= level) {
      stack.pop();
    }
    const parentCode = stack.length ? stack[stack.length - 1].code : null;

    const account: SampleCoaAccount = { code, name, type: currentType, level, parentCode, isLeaf: true };
    result.push(account);
    stack.push(account);

    if (parentCode) {
      const parent = result.find(a => a.code === parentCode);
      if (parent) parent.isLeaf = false;
    }
  }

  return result;
}
