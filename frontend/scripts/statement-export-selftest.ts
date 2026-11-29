// Smoke test: every report shape -> ReportDoc -> PDF bytes and XLSX (run with tsx).
import { toDoc } from '../src/app/features/reports/statement-docs';
import type { StatementKey, StatementResult } from '../src/app/core/services/statements.service';
import { buildXlsx } from '../src/app/core/utils/xlsx.util';
import { writeFileSync } from 'node:fs';

const scope = { fy: { id: 'f', name: 'FY 2026', start: '2026-01-01', end: '2026-12-31' }, mode: 'RANGE' as const, from: '2026-01-01', to: '2026-03-31', companies: [{ id: 'c', name: 'Demo Co' }], branches: 'ALL' as const, currency: 'SAR' };
const head = (report: StatementKey) => ({ report, scope, generatedAt: '' });
const book = { accounts: [{ accountId: 'a', code: '1.10.01.001', name: 'Cash', opening: 100, debit: 50, credit: 20, closing: 130, rows: [{ date: '2026-01-02', voucherNo: 'JV-1', particulars: 'Sale - cash', debit: 50, credit: 0, balance: 150 }, { date: '2026-01-03', voucherNo: 'JV-2', particulars: 'Rent', debit: 0, credit: 20, balance: 130 }] }], totals: { opening: 100, debit: 50, credit: 20, closing: 130 } };
const sec = (key: string, label: string, amount: number) => ({ key, label, rows: [{ code: '9', name: label + ' acct', amount }], total: amount });
const samples: Record<StatementKey, unknown> = {
  'cash-book': book, 'bank-book': book, ledger: book, 'general-ledger': book,
  'treeview-ledger': { roots: [{ id: '1', code: '1', name: 'Assets', type: 'ASSET', level: 1, isControl: true, opening: 1, debit: 2, credit: 3, closing: 0, children: [{ id: '2', code: '1.1', name: 'Cash', type: 'ASSET', level: 2, isControl: false, opening: 1, debit: 2, credit: 3, closing: 0, children: [] }] }], totals: { opening: 1, debit: 2, credit: 3, closing: 0 } },
  'receipts-payments': { opening: 100, receipts: [{ code: '4', name: 'Sales', amount: 50 }], totalReceipts: 50, payments: [{ code: '5', name: 'Rent', amount: 20 }], totalPayments: 20, closing: 130 },
  'trial-balance': { rows: [{ code: '1', name: 'Cash', type: 'ASSET', openingDebit: 1, openingCredit: 0, debit: 2, credit: 0, closingDebit: 3, closingCredit: 0 }], totals: { openingDebit: 1, openingCredit: 0, debit: 2, credit: 0, closingDebit: 3, closingCredit: 0 }, balanced: false },
  'income-statement': { sections: [sec('revenue', 'Revenue', 100), sec('cogs', 'Cost of sales', 40), sec('opex', 'Operating expenses', 10), sec('other-income', 'Other income', 0), sec('other-expense', 'Other expenses', 0)], grossProfit: 60, operatingProfit: 50, netProfit: 50, grossMargin: 60 },
  'balance-sheet': { assets: sec('asset', 'Assets', 100), liabilities: sec('liability', 'Liabilities', 40), equity: sec('equity', 'Equity', 60), totalLiabilitiesAndEquity: 100, difference: 0, balanced: true },
};

(async () => {
  const { jsPDF } = await import('jspdf');
  const { autoTable } = await import('jspdf-autotable');
  const docs = (Object.keys(samples) as StatementKey[]).map(k => toDoc(k, { ...head(k), ...(samples[k] as object) } as StatementResult));
  let fail = 0;
  for (const d of docs) {
    const widths = new Set(d.tables.flatMap(t => t.rows.map(r => r.cells.length === t.columns.length)));
    if (widths.has(false)) { fail++; console.log('FAIL column count', d.title); }
  }
  const books = docs.slice(0, 4);
  for (const b of books) if (b.tables[0].columns.map(c => c.label).join('|') !== 'Date|Voucher No|Particulars|Debit|Credit|Balance') { fail++; console.log('FAIL book cols', b.title); }
  const pdf = new jsPDF({ unit: 'pt', format: 'a4' });
  for (const d of docs) for (const t of d.tables) autoTable(pdf, { head: [t.columns.map(c => c.label)], body: t.rows.map(r => r.cells.map(c => String(c ?? ''))) });
  const out = pdf.output('arraybuffer');
  writeFileSync('E:/zt.pdf', Buffer.from(out));
  writeFileSync('E:/zt-all.xlsx', buildXlsx(docs.map(d => ({ name: d.title, rows: d.tables.flatMap(t => [{ cells: t.columns.map(c => c.label), style: 'header' as const }, ...t.rows.map(r => ({ cells: r.cells }))]) }))));
  console.log('docs', docs.length, 'pdf bytes', out.byteLength, 'pages', pdf.getNumberOfPages());
  console.log(fail ? `FAILED ${fail}` : 'ALL PASSED');
  process.exit(fail ? 1 : 0);
})();
