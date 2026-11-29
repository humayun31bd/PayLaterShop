/**
 * Turns every statement into printable tables. The same tables drive the on-screen view,
 * the Excel workbook and the PDF, so all three always show the same numbers.
 */
import type {
  BalanceSheetReport, BooksReport, IncomeStatementReport, ReceiptsPaymentsReport, Section, StatementKey,
  StatementResult, StatementScope, TreeNode, TreeReport, TrialBalanceReport,
} from '../../core/services/statements.service';
import { buildXlsx, downloadBlob, type XlsxRow } from '../../core/utils/xlsx.util';

export type Align = 'left' | 'right';
export interface Column { label: string; align: Align; width: number }
export type RowKind = 'normal' | 'opening' | 'subtotal' | 'total' | 'section' | 'group';
export interface Row { cells: (string | number | null)[]; kind: RowKind; indent?: number; nameCol?: number }
/** Optional grouped header row above the column labels, e.g. Opening Balance spanning Debit + Credit. */
export interface HeadGroup { label: string; span: number }
export interface Table { title: string; columns: Column[]; rows: Row[]; groups?: HeadGroup[] }
export interface ReportDoc { title: string; subtitle: string[]; tables: Table[]; summary?: { label: string; value: number; tone?: 'ok' | 'bad' }[] }

export const REPORT_TITLES: Record<StatementKey, { en: string; ar: string }> = {
  'cash-book': { en: 'Cash Book', ar: 'دفتر النقدية' },
  'bank-book': { en: 'Bank Book', ar: 'دفتر البنك' },
  ledger: { en: 'Ledger', ar: 'دفتر الأستاذ (حساب)' },
  'general-ledger': { en: 'General Ledger', ar: 'دفتر الأستاذ العام' },
  'treeview-ledger': { en: 'Treeview Ledger', ar: 'دفتر الأستاذ الشجري' },
  'receipts-payments': { en: 'Receipts & Payments', ar: 'المقبوضات والمدفوعات' },
  'trial-balance': { en: 'Trial Balance', ar: 'ميزان المراجعة' },
  'income-statement': { en: 'Income Statement', ar: 'قائمة الدخل' },
  'balance-sheet': { en: 'Balance Sheet', ar: 'الميزانية العمومية' },
};

const n = (v: unknown) => { const x = Number(v); return Number.isFinite(x) ? x : 0; };
const C = (label: string, align: Align = 'right', width = 16): Column => ({ label, align, width });
const BOOK_COLS = [C('Date', 'left', 12), C('Voucher No', 'left', 16), C('Particulars', 'left', 46), C('Debit'), C('Credit'), C('Balance')];

const LEVEL_NAMES = ['', 'Class', 'Group', 'Sub-group', 'Control', 'Ledger'];

function scopeLines(s: StatementScope, level?: number | null): string[] {
  const period = s.mode === 'AS_ON' ? `As on ${s.to}` : `From ${s.from} to ${s.to}`;
  const branches = s.branches === 'ALL' ? 'All branches' : s.branches.map(b => b.name).join(', ');
  const lv = level ? ` | Level: ${level} (${LEVEL_NAMES[level] ?? ''})` : '';
  return [s.companies.map(c => c.name).join(', '), `${period} (${s.fy.name})`, `Branches: ${branches}${s.currency ? ` | Currency: ${s.currency}` : ''}${lv}`];
}

function books(r: BooksReport): Table[] {
  return r.accounts.map(a => ({
    title: a.name,
    columns: BOOK_COLS,
    rows: [
      { kind: 'opening', cells: ['', '', 'Opening balance', null, null, n(a.opening)] },
      ...a.rows.map(x => ({ kind: 'normal' as RowKind, cells: [x.date, x.voucherNo, x.particulars, n(x.debit) || null, n(x.credit) || null, n(x.balance)] })),
      { kind: 'total', cells: ['', '', 'Total / closing balance', n(a.debit), n(a.credit), n(a.closing)] },
    ],
  }));
}

function treeRows(nodes: TreeNode[], depth = 0, out: Row[] = []): Row[] {
  for (const t of nodes) {
    out.push({ kind: t.children.length ? 'group' : 'normal', indent: depth, nameCol: 0, cells: [t.name, n(t.opening), n(t.debit), n(t.credit), n(t.closing)] });
    treeRows(t.children, depth + 1, out);
  }
  return out;
}

function amountSection(s: Section, label = s.label): Row[] {
  return [
    { kind: 'section', cells: [label, null] },
    ...s.rows.map(r => ({ kind: 'normal' as RowKind, indent: 1, nameCol: 0, cells: [r.name, n(r.amount)] })),
    { kind: 'subtotal', cells: [`Total ${label.toLowerCase()}`, n(s.total)] },
  ];
}

export function toDoc(key: StatementKey, r: StatementResult): ReportDoc {
  const title = REPORT_TITLES[key].en;
  const subtitle = scopeLines(r.scope, (r as { level?: number | null }).level);
  switch (key) {
    case 'cash-book': case 'bank-book': case 'ledger': case 'general-ledger': {
      const b = r as BooksReport;
      return { title, subtitle, tables: books(b), summary: [
        { label: 'Opening', value: b.totals.opening }, { label: 'Debit', value: b.totals.debit },
        { label: 'Credit', value: b.totals.credit }, { label: 'Closing', value: b.totals.closing },
      ] };
    }
    case 'treeview-ledger': {
      const t = r as TreeReport;
      return { title, subtitle, tables: [{
        title: 'Chart of accounts', columns: [C('Account Name', 'left', 50), C('Opening'), C('Debit'), C('Credit'), C('Closing')],
        rows: [...treeRows(t.roots), { kind: 'total', cells: ['Total', n(t.totals.opening), n(t.totals.debit), n(t.totals.credit), n(t.totals.closing)] }],
      }] };
    }
    case 'receipts-payments': {
      const p = r as ReceiptsPaymentsReport;
      const cols = [C('Account Name', 'left', 60), C('Amount')];
      return { title, subtitle, tables: [{
        title: 'Receipts and payments', columns: cols, rows: [
          { kind: 'opening', cells: ['Opening cash and bank balance', n(p.opening)] },
          { kind: 'section', cells: ['Receipts', null] },
          ...p.receipts.map(x => ({ kind: 'normal' as RowKind, indent: 1, nameCol: 0, cells: [x.name, n(x.amount)] })),
          { kind: 'subtotal', cells: ['Total receipts', n(p.totalReceipts)] },
          { kind: 'section', cells: ['Payments', null] },
          ...p.payments.map(x => ({ kind: 'normal' as RowKind, indent: 1, nameCol: 0, cells: [x.name, n(x.amount)] })),
          { kind: 'subtotal', cells: ['Total payments', n(p.totalPayments)] },
          { kind: 'total', cells: ['Closing cash and bank balance', n(p.closing)] },
        ],
      }], summary: [{ label: 'Opening', value: p.opening }, { label: 'Receipts', value: p.totalReceipts }, { label: 'Payments', value: p.totalPayments }, { label: 'Closing', value: p.closing }] };
    }
    case 'trial-balance': {
      const t = r as TrialBalanceReport;
      return { title, subtitle, tables: [{
        title: 'Trial balance',
        groups: [{ label: '', span: 1 }, { label: 'Opening Balance', span: 2 }, { label: 'Transaction Balance', span: 2 }, { label: 'Closing Balance', span: 2 }],
        columns: [C('Account Name', 'left', 44), C('Debit', 'right', 14), C('Credit', 'right', 14), C('Debit', 'right', 14), C('Credit', 'right', 14), C('Debit', 'right', 14), C('Credit', 'right', 14)],
        rows: [
          ...t.rows.map(x => ({ kind: (x.isGroup ? 'group' : 'normal') as RowKind, indent: Math.max(0, (x.level ?? 1) - 1), nameCol: 0, cells: [x.name, n(x.openingDebit), n(x.openingCredit), n(x.debit), n(x.credit), n(x.closingDebit), n(x.closingCredit)] })),
          { kind: 'total', cells: ['Total', n(t.totals.openingDebit), n(t.totals.openingCredit), n(t.totals.debit), n(t.totals.credit), n(t.totals.closingDebit), n(t.totals.closingCredit)] },
        ],
      }], summary: [
        { label: 'Closing debit', value: t.totals.closingDebit }, { label: 'Closing credit', value: t.totals.closingCredit },
        { label: t.balanced ? 'Balanced' : 'Difference', value: Math.round((t.totals.closingDebit - t.totals.closingCredit) * 100) / 100, tone: t.balanced ? 'ok' : 'bad' },
      ] };
    }
    case 'income-statement': {
      const i = r as IncomeStatementReport;
      const [rev, cogs, opex, oi, oe] = i.sections;
      return { title, subtitle, tables: [{
        title: 'Income statement', columns: [C('Account Name', 'left', 60), C('Amount')],
        rows: [
          ...amountSection(rev), ...amountSection(cogs),
          { kind: 'total', cells: [`Gross profit (margin ${n(i.grossMargin).toFixed(2)}%)`, n(i.grossProfit)] },
          ...amountSection(opex),
          { kind: 'total', cells: ['Operating profit', n(i.operatingProfit)] },
          ...amountSection(oi), ...amountSection(oe),
          { kind: 'total', cells: ['Net profit / (loss)', n(i.netProfit)] },
        ],
      }], summary: [{ label: 'Revenue', value: rev.total }, { label: 'Gross profit', value: i.grossProfit }, { label: 'Net profit', value: i.netProfit, tone: i.netProfit >= 0 ? 'ok' : 'bad' }] };
    }
    case 'balance-sheet': {
      const b = r as BalanceSheetReport;
      return { title, subtitle, tables: [{
        title: 'Balance sheet', columns: [C('Account Name', 'left', 60), C('Amount')],
        rows: [
          ...amountSection(b.assets),
          { kind: 'total', cells: ['Total assets', n(b.assets.total)] },
          ...amountSection(b.liabilities), ...amountSection(b.equity),
          { kind: 'total', cells: ['Total liabilities and equity', n(b.totalLiabilitiesAndEquity)] },
        ],
      }], summary: [
        { label: 'Assets', value: b.assets.total }, { label: 'Liabilities + equity', value: b.totalLiabilitiesAndEquity },
        { label: b.balanced ? 'Balanced' : 'Out of balance by', value: b.difference, tone: b.balanced ? 'ok' : 'bad' },
      ] };
    }
  }
}

const fileBase = (doc: ReportDoc) => `${doc.title.replace(/[^A-Za-z0-9]+/g, '-')}-${new Date().toISOString().slice(0, 10)}`;
const fmt = (v: number) => v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** One sheet per report; multi-account books stack each account's table on the same sheet. */
export function exportExcel(docs: ReportDoc[], fileName?: string): void {
  const sheets = docs.map(doc => {
    const rows: XlsxRow[] = [{ cells: [doc.title], style: 'title' }, ...doc.subtitle.map(s => ({ cells: [s] })), { cells: [] }];
    const widths: number[] = [];
    for (const t of doc.tables) {
      t.columns.forEach((c, i) => { widths[i] = Math.max(widths[i] ?? 0, c.width); });
      if (doc.tables.length > 1) rows.push({ cells: [t.title], style: 'bold' });
      if (t.groups) rows.push({ cells: t.groups.flatMap(g => [g.label, ...Array(g.span - 1).fill('')]), style: 'header' });
      rows.push({ cells: t.columns.map(c => c.label), style: 'header' });
      for (const r of t.rows) {
        const cells = r.cells.map((c, i) => i === (r.nameCol ?? 1) && r.indent && typeof c === 'string' ? '    '.repeat(r.indent) + c : c);
        rows.push({ cells, style: r.kind === 'total' || r.kind === 'subtotal' || r.kind === 'section' || r.kind === 'group' ? 'bold' : undefined });
      }
      rows.push({ cells: [] });
    }
    if (!doc.tables.length) rows.push({ cells: ['No transactions for the selected filters.'] });
    return { name: doc.title, rows, widths };
  });
  downloadBlob(buildXlsx(sheets), `${fileName ?? (docs.length === 1 ? fileBase(docs[0]) : `Financial-Statements-${new Date().toISOString().slice(0, 10)}`)}.xlsx`);
}

/** PDF via jsPDF + AutoTable, loaded only in the browser when the user exports. */
export async function exportPdf(docs: ReportDoc[], fileName?: string): Promise<void> {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const wide = docs.some(d => d.tables.some(t => t.columns.length > 6));
  const pdf = new jsPDF({ orientation: wide ? 'landscape' : 'portrait', unit: 'pt', format: 'a4' });
  const pageW = pdf.internal.pageSize.getWidth();
  docs.forEach((doc, di) => {
    if (di > 0) pdf.addPage();
    let y = 40;
    pdf.setFont('helvetica', 'bold'); pdf.setFontSize(15); pdf.text(doc.title, 40, y); y += 16;
    pdf.setFont('helvetica', 'normal'); pdf.setFontSize(9); pdf.setTextColor(71, 85, 105);
    for (const s of doc.subtitle) { pdf.text(s, 40, y, { maxWidth: pageW - 80 }); y += 12; }
    pdf.setTextColor(15, 23, 42);
    if (!doc.tables.length) { pdf.text('No transactions for the selected filters.', 40, y + 14); return; }
    for (const t of doc.tables) {
      if (doc.tables.length > 1) {
        y += 10; pdf.setFont('helvetica', 'bold'); pdf.setFontSize(10); pdf.text(t.title, 40, y); pdf.setFont('helvetica', 'normal');
      }
      autoTable(pdf, {
        startY: y + 6,
        head: [
          ...(t.groups ? [t.groups.map(g => ({ content: g.label, colSpan: g.span, styles: { halign: 'center' as const } }))] : []),
          t.columns.map(c => c.label),
        ],
        body: t.rows.map(r => r.cells.map((c, i) => typeof c === 'number' ? fmt(c) : `${i === (r.nameCol ?? 1) && r.indent ? '   '.repeat(r.indent) : ''}${c ?? ''}`)),
        styles: { fontSize: 8, cellPadding: 3, overflow: 'linebreak' },
        headStyles: { fillColor: [30, 64, 175], textColor: 255 },
        columnStyles: Object.fromEntries(t.columns.map((c, i) => [i, { halign: c.align }])),
        margin: { left: 40, right: 40 },
        didParseCell: data => {
          if (data.section !== 'body') return;
          const kind = t.rows[data.row.index]?.kind;
          if (kind === 'total' || kind === 'subtotal' || kind === 'section' || kind === 'group' || kind === 'opening') data.cell.styles.fontStyle = 'bold';
          if (kind === 'total') data.cell.styles.fillColor = [241, 245, 249];
        },
      });
      y = (pdf as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 8;
    }
  });
  const pages = pdf.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    pdf.setPage(p); pdf.setFontSize(8); pdf.setTextColor(100, 116, 139);
    pdf.text(`Page ${p} of ${pages}`, pageW - 40, pdf.internal.pageSize.getHeight() - 20, { align: 'right' });
  }
  pdf.save(`${fileName ?? (docs.length === 1 ? fileBase(docs[0]) : `Financial-Statements-${new Date().toISOString().slice(0, 10)}`)}.pdf`);
}
