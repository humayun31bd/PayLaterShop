/**
 * Financial statements engine. One scoped load of posted journal lines feeds every report so the
 * numbers always tie out (cash book = cash accounts in the GL, trial balance = treeview leaves, etc.).
 *
 * Scope:
 *   - companies: the signed-in tenant and/or its child companies (tenants.parent_tenant_id = tenant).
 *   - branches:  journal_entry_lines.branch_id; "unassigned" covers lines without a branch.
 *   - period:    mode RANGE (from..to) or AS_ON (financial-year start..asOn).
 *                Opening = fiscal_year_opening_balances of the financial year + movement from the FY
 *                start up to the day before `from`. Year-end closing entries are excluded.
 */
import { rawDb } from '@/lib/db';

export type ReportKey = 'cash-book' | 'bank-book' | 'ledger' | 'general-ledger' | 'treeview-ledger' | 'receipts-payments' | 'trial-balance' | 'income-statement' | 'balance-sheet';
export const REPORT_KEYS: ReportKey[] = ['cash-book', 'bank-book', 'ledger', 'general-ledger', 'treeview-ledger', 'receipts-payments', 'trial-balance', 'income-statement', 'balance-sheet'];
export const UNASSIGNED_BRANCH = 'unassigned';

export class StatementError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

export interface StatementFilter {
  tenantId: string;              // signed-in tenant (owner of the request)
  financialYearId: string;
  mode: 'RANGE' | 'AS_ON';
  from?: string;                 // YYYY-MM-DD (RANGE)
  to?: string;                   // YYYY-MM-DD (RANGE end, or AS_ON date)
  companyIds?: string[];         // default: [tenantId]
  branchIds?: string[];          // default: all branches (no filter)
  accountId?: string;            // Ledger report: one posting account
  accountIds?: string[];         // Bank Book: chosen banks; General Ledger: chosen ledgers (empty = all)
  level?: number;                // Trial Balance / Income Statement / Balance Sheet: show accounts down to this chart level (1-5); empty = all levels
}

interface Account { id: string; tenant_id: string; code: string; name: string; type: string; level: number; parent_id: string | null; is_control: boolean; account_subtype: string | null; is_cash_nature: boolean; is_bank_nature: boolean }
interface Line { account_id: string; debit: number; credit: number; ts: number; entry_id: string; entry_number: string; description: string | null; line_description: string | null; reference_type: string | null; branch_id: string | null; tenant_id: string }

const DAY = 86400000;
const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const isDate = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s));
const dayStart = (s: string) => Date.parse(`${s}T00:00:00.000Z`);
const dayEnd = (s: string) => Date.parse(`${s}T23:59:59.999Z`);
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const ms = (v: unknown) => typeof v === 'number' ? (v > 1e12 ? v : v * 1000) : v instanceof Date ? v.getTime() : new Date(v as string).getTime();

/** Debit-nature accounts show debit - credit as a positive balance. */
const debitNature = (type: string) => type === 'ASSET' || type === 'EXPENSE';
const isCash = (a: Account) => a.is_cash_nature || a.account_subtype === 'CASH' || (/^1\.10\.01\.001(\.|$)/.test(a.code) && !a.is_bank_nature && a.account_subtype !== 'BANK');
const isBank = (a: Account) => a.is_bank_nature || a.account_subtype === 'BANK' || (/^1\.10\.01\.002(\.|$)/.test(a.code) && !a.is_cash_nature && a.account_subtype !== 'CASH');

/* ------------------------------------------------------------------ options */

export async function filterOptions(tenantId: string) {
  const companies = (await rawDb.prepare(`SELECT id, name, (id = ?) AS own FROM tenants WHERE id = ? OR parent_tenant_id = ? ORDER BY (id = ?) DESC, name`)
    .all(tenantId, tenantId, tenantId, tenantId)) as Array<{ id: string; name: string; own: boolean }>;
  const ids = companies.map(c => c.id);
  const ph = ids.map(() => '?').join(',');
  const branches = (await rawDb.prepare(`SELECT id, tenant_id, name, is_main_branch FROM branches WHERE tenant_id IN (${ph}) ORDER BY is_main_branch DESC, name`)
    .all(...ids)) as Array<{ id: string; tenant_id: string; name: string; is_main_branch: boolean }>;
  const years = (await rawDb.prepare(`SELECT id, name, from_date, to_date, is_active, is_closed FROM financial_years WHERE tenant_id = ? ORDER BY from_date DESC`)
    .all(tenantId)) as Array<{ id: string; name: string; from_date: unknown; to_date: unknown; is_active: boolean; is_closed: boolean }>;
  const ledgers = (await rawDb.prepare(`SELECT id, tenant_id, code, name, type, account_subtype, is_cash_nature, is_bank_nature FROM accounts WHERE tenant_id IN (${ph}) AND is_control = false AND is_active = true ORDER BY code`)
    .all(...ids)) as Array<Account>;
  return {
    companies: companies.map(c => ({ id: c.id, name: c.name, own: !!c.own })),
    branches: branches.map(b => ({ id: b.id, companyId: b.tenant_id, name: b.name, isMain: !!b.is_main_branch })),
    financialYears: years.map(y => ({ id: y.id, name: y.name, startDate: iso(ms(y.from_date)), endDate: iso(ms(y.to_date)), isActive: !!y.is_active, isClosed: !!y.is_closed })),
    accounts: ledgers.map(a => ({ id: a.id, companyId: a.tenant_id, code: a.code, name: a.name, type: a.type, isBank: isBank(a), isCash: isCash(a) })),
    reports: REPORT_KEYS,
  };
}

/* ------------------------------------------------------------------- scope */

export interface Scope {
  fy: { id: string; name: string; start: string; end: string };
  mode: 'RANGE' | 'AS_ON';
  from: string; to: string;
  companies: Array<{ id: string; name: string }>;
  branches: Array<{ id: string; name: string }> | 'ALL';
  currency: string;
}

async function resolveScope(f: StatementFilter): Promise<{ scope: Scope; fromTs: number; toTs: number; fyStartTs: number; companyIds: string[]; branchIds: string[] | null }> {
  if (!f.financialYearId) throw new StatementError('Select a financial year first.');
  const fy = (await rawDb.prepare(`SELECT id, name, from_date, to_date FROM financial_years WHERE id = ? AND tenant_id = ?`).get(f.financialYearId, f.tenantId)) as { id: string; name: string; from_date: unknown; to_date: unknown } | undefined;
  if (!fy) throw new StatementError('Financial year not found.', 404);
  const fyStart = iso(ms(fy.from_date)), fyEnd = iso(ms(fy.to_date));

  let from: string, to: string;
  if (f.mode === 'AS_ON') {
    if (!isDate(f.to)) throw new StatementError('Choose the "as on" date.');
    from = fyStart; to = f.to;
  } else if (f.mode === 'RANGE') {
    if (!isDate(f.from) || !isDate(f.to)) throw new StatementError('Choose both From and To dates.');
    from = f.from; to = f.to;
  } else throw new StatementError('Report type must be a date range or "as on".');
  if (from > to) throw new StatementError('From date cannot be after To date.');
  if (from < fyStart || to > fyEnd) throw new StatementError(`Dates must be inside ${fy.name} (${fyStart} to ${fyEnd}).`);

  const allowed = (await rawDb.prepare(`SELECT id, name, currency_symbol FROM tenants WHERE id = ? OR parent_tenant_id = ?`).all(f.tenantId, f.tenantId)) as Array<{ id: string; name: string; currency_symbol: string | null }>;
  const wanted = f.companyIds?.length ? f.companyIds : [f.tenantId];
  const companies = wanted.map(id => allowed.find(a => a.id === id));
  if (companies.some(c => !c)) throw new StatementError('One of the selected companies is not available to you.', 403);

  let branchIds: string[] | null = null;
  let branches: Scope['branches'] = 'ALL';
  if (f.branchIds?.length) {
    const real = f.branchIds.filter(b => b !== UNASSIGNED_BRANCH);
    const ph = wanted.map(() => '?').join(',');
    const found = real.length ? (await rawDb.prepare(`SELECT id, name FROM branches WHERE tenant_id IN (${ph}) AND id IN (${real.map(() => '?').join(',')})`).all(...wanted, ...real)) as Array<{ id: string; name: string }> : [];
    if (found.length !== real.length) throw new StatementError('One of the selected branches does not belong to the selected companies.', 403);
    branchIds = f.branchIds;
    branches = [...found, ...(f.branchIds.includes(UNASSIGNED_BRANCH) ? [{ id: UNASSIGNED_BRANCH, name: 'No branch' }] : [])];
  }

  return {
    scope: { fy: { id: fy.id, name: fy.name, start: fyStart, end: fyEnd }, mode: f.mode, from, to, companies: companies.map(c => ({ id: c!.id, name: c!.name })), branches, currency: companies[0]!.currency_symbol || '' },
    fromTs: dayStart(from), toTs: dayEnd(to), fyStartTs: dayStart(fyStart), companyIds: wanted, branchIds,
  };
}

async function load(f: StatementFilter) {
  const s = await resolveScope(f);
  const cph = s.companyIds.map(() => '?').join(',');
  const accounts = (await rawDb.prepare(`SELECT id, tenant_id, code, name, type, level, parent_id, is_control, account_subtype, is_cash_nature, is_bank_nature FROM accounts WHERE tenant_id IN (${cph}) ORDER BY code`)
    .all(...s.companyIds)) as Account[];

  const branchSql: string[] = [];
  const branchArgs: string[] = [];
  if (s.branchIds) {
    const real = s.branchIds.filter(b => b !== UNASSIGNED_BRANCH);
    if (real.length) { branchSql.push(`l.branch_id IN (${real.map(() => '?').join(',')})`); branchArgs.push(...real); }
    if (s.branchIds.includes(UNASSIGNED_BRANCH)) branchSql.push('l.branch_id IS NULL');
  }
  const lines = ((await rawDb.prepare(`SELECT l.account_id, l.debit, l.credit, j.entry_date, j.id AS entry_id, j.entry_number, j.description, l.description AS line_description, j.reference_type, l.branch_id, j.tenant_id
      FROM journal_entry_lines l JOIN journal_entries j ON j.id = l.journal_entry_id
      WHERE j.tenant_id IN (${cph}) AND j.status = 'POSTED' AND COALESCE(j.reference_type, '') <> 'YEAR_END_CLOSE'
        AND j.entry_date >= ?::timestamptz AND j.entry_date <= ?::timestamptz
        ${branchSql.length ? `AND (${branchSql.join(' OR ')})` : ''}
      ORDER BY j.entry_date, j.entry_number, l.created_at`)
    .all(...s.companyIds, new Date(s.fyStartTs).toISOString(), new Date(s.toTs).toISOString(), ...branchArgs)) as Array<Record<string, unknown>>)
    .map(r => ({ ...r, debit: Number(r.debit) || 0, credit: Number(r.credit) || 0, ts: ms(r.entry_date) } as unknown as Line));

  // Opening balances only exist per company; they are not branch-specific, so they apply to "all branches" only.
  const fyIds = s.companyIds.length === 1 ? [f.financialYearId] : await sameNamedYears(f.financialYearId, s.companyIds);
  const obRows = !s.branchIds && fyIds.length ? (await rawDb.prepare(`SELECT account_id, opening_debit, opening_credit FROM fiscal_year_opening_balances WHERE financial_year_id IN (${fyIds.map(() => '?').join(',')})`).all(...fyIds)) as Array<{ account_id: string; opening_debit: number; opening_credit: number }> : [];
  const ob = new Map<string, number>();
  for (const o of obRows) ob.set(o.account_id, (ob.get(o.account_id) ?? 0) + (Number(o.opening_debit) || 0) - (Number(o.opening_credit) || 0));

  return { ...s, accounts, lines, ob };
}

/** For consolidated reports use each child company's financial year covering the same start date. */
async function sameNamedYears(fyId: string, companyIds: string[]) {
  const fy = (await rawDb.prepare(`SELECT from_date FROM financial_years WHERE id = ?`).get(fyId)) as { from_date: unknown } | undefined;
  if (!fy) return [fyId];
  const start = new Date(ms(fy.from_date)).toISOString();
  const rows = (await rawDb.prepare(`SELECT id FROM financial_years WHERE tenant_id IN (${companyIds.map(() => '?').join(',')}) AND from_date <= ?::timestamptz AND to_date >= ?::timestamptz`).all(...companyIds, start, start)) as Array<{ id: string }>;
  return rows.map(r => r.id);
}

type Loaded = Awaited<ReturnType<typeof load>>;

/** Net (debit - credit) per account: opening (before `from`) and movement (from..to). */
function balances(d: Loaded) {
  const open = new Map<string, number>(d.ob);
  const dr = new Map<string, number>(), cr = new Map<string, number>();
  for (const l of d.lines) {
    if (l.ts < d.fromTs) open.set(l.account_id, (open.get(l.account_id) ?? 0) + l.debit - l.credit);
    else { dr.set(l.account_id, (dr.get(l.account_id) ?? 0) + l.debit); cr.set(l.account_id, (cr.get(l.account_id) ?? 0) + l.credit); }
  }
  return { open, dr, cr };
}

/* ----------------------------------------------------------------- reports */

/** Ledger / Cash Book / Bank Book / General Ledger row: Date, Voucher No, Particulars, Debit, Credit, Balance. */
export interface BookRow { date: string; voucherNo: string; particulars: string; debit: number; credit: number; balance: number }
export interface BookAccount { accountId: string; code: string; name: string; opening: number; debit: number; credit: number; closing: number; rows: BookRow[] }

/** Account books (cash, bank, or any set of accounts) with the contra accounts as particulars. */
function books(d: Loaded, pick: (a: Account) => boolean): { accounts: BookAccount[]; totals: { opening: number; debit: number; credit: number; closing: number } } {
  const chosen = d.accounts.filter(a => !a.is_control && pick(a));
  const { open } = balances(d);

  const result = chosen.map(a => {
    const opening = r2(open.get(a.id) ?? 0);
    let bal = opening, tdr = 0, tcr = 0;
    const rows: BookRow[] = [];
    for (const l of d.lines) {
      if (l.account_id !== a.id || l.ts < d.fromTs) continue;
      bal = r2(bal + l.debit - l.credit); tdr += l.debit; tcr += l.credit;
      rows.push({
        date: iso(l.ts), voucherNo: l.entry_number,
        particulars: particulars(l.description, l.line_description),
        debit: r2(l.debit), credit: r2(l.credit), balance: bal,
      });
    }
    return { accountId: a.id, code: a.code, name: a.name, opening, debit: r2(tdr), credit: r2(tcr), closing: r2(bal), rows };
  }).filter(b => b.rows.length || b.opening !== 0);
  const t = result.reduce((s, b) => ({ opening: s.opening + b.opening, debit: s.debit + b.debit, credit: s.credit + b.credit, closing: s.closing + b.closing }), { opening: 0, debit: 0, credit: 0, closing: 0 });
  return { accounts: result, totals: { opening: r2(t.opening), debit: r2(t.debit), credit: r2(t.credit), closing: r2(t.closing) } };
}

/** Particulars = voucher description + ledger line description (the line part is skipped when it repeats the voucher). */
export function particulars(voucher: string | null, line: string | null): string {
  const v = (voucher ?? '').trim(), l = (line ?? '').trim();
  if (!l || l === v) return v;
  if (!v) return l;
  return `${v} - ${l}`;
}

export interface TreeNode { id: string; code: string; name: string; type: string; level: number; isControl: boolean; opening: number; debit: number; credit: number; closing: number; children: TreeNode[] }

/** Parent of each account: parent_id, or the nearest existing ancestor by code prefix (1.10.01.001.001 -> 1.10.01.001 -> 1.10 ...). */
function parentMap(d: Loaded): Map<string, string | undefined> {
  const ids = new Set(d.accounts.map(a => a.id));
  const byCode = new Map(d.accounts.map(a => [`${a.tenant_id}|${a.code}`, a.id]));
  const out = new Map<string, string | undefined>();
  for (const a of d.accounts) {
    let pid: string | undefined = a.parent_id && ids.has(a.parent_id) ? a.parent_id : undefined;
    if (!pid) {
      const parts = a.code.split('.');
      for (let i = parts.length - 1; i > 0 && !pid; i--) pid = byCode.get(`${a.tenant_id}|${parts.slice(0, i).join('.')}`);
    }
    out.set(a.id, pid && pid !== a.id ? pid : undefined);
  }
  return out;
}

const validLevel = (level?: number) => (level && level >= 1 && level <= 5 ? Math.floor(level) : 0);

/** Roll each account up to its ancestor at tree depth `level` (1 = top). Accounts already shallower stay themselves. */
function rollupTo(d: Loaded, level: number): (a: Account) => Account {
  if (!level) return a => a;
  const parent = parentMap(d);
  const byId = new Map(d.accounts.map(a => [a.id, a]));
  const cache = new Map<string, Account>();
  return (a: Account) => {
    const hit = cache.get(a.id); if (hit) return hit;
    const chain: Account[] = [];
    for (let cur: Account | undefined = a, guard = 0; cur && guard < 20; cur = byId.get(parent.get(cur.id) ?? ''), guard++) chain.unshift(cur);
    const pick = chain[Math.min(level, chain.length) - 1] ?? a;
    cache.set(a.id, pick);
    return pick;
  };
}

/** Collapse {code,name,amount} rows of posting accounts into their level-N parents, keeping code order. */
function groupRows(d: Loaded, level: number, rows: Array<{ acc: Account; amount: number }>) {
  const up = rollupTo(d, level);
  const m = new Map<string, { code: string; name: string; amount: number }>();
  for (const r of rows) {
    const g = up(r.acc);
    const e = m.get(g.id) ?? { code: g.code, name: g.name, amount: 0 };
    e.amount += r.amount;
    m.set(g.id, e);
  }
  return [...m.values()].map(r => ({ ...r, amount: r2(r.amount) })).filter(r => r.amount !== 0).sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }));
}

/** Chart of accounts tree with balances rolled up from posting accounts to their parents. */
function tree(d: Loaded): { roots: TreeNode[]; totals: { opening: number; debit: number; credit: number; closing: number } } {
  const { open, dr, cr } = balances(d);
  const nodes = new Map<string, TreeNode>();
  for (const a of d.accounts) nodes.set(a.id, {
    id: a.id, code: a.code, name: a.name, type: a.type, level: a.level, isControl: a.is_control,
    opening: open.get(a.id) ?? 0, debit: dr.get(a.id) ?? 0, credit: cr.get(a.id) ?? 0, closing: 0, children: [],
  });
  const roots: TreeNode[] = [];
  const parent = parentMap(d);
  for (const a of d.accounts) {
    const pid = parent.get(a.id);
    if (pid) nodes.get(pid)!.children.push(nodes.get(a.id)!); else roots.push(nodes.get(a.id)!);
  }
  const roll = (n: TreeNode) => {
    for (const c of n.children) { roll(c); n.opening += c.opening; n.debit += c.debit; n.credit += c.credit; }
    n.opening = r2(n.opening); n.debit = r2(n.debit); n.credit = r2(n.credit); n.closing = r2(n.opening + n.debit - n.credit);
  };
  roots.forEach(roll);
  // Hide branches of the tree with no balance or movement at all.
  const prune = (list: TreeNode[]): TreeNode[] => list.filter(n => { n.children = prune(n.children); return n.children.length || n.opening || n.debit || n.credit; });
  const kept = prune(roots);
  const t = kept.reduce((s, n) => ({ opening: s.opening + n.opening, debit: s.debit + n.debit, credit: s.credit + n.credit, closing: s.closing + n.closing }), { opening: 0, debit: 0, credit: 0, closing: 0 });
  return { roots: kept, totals: { opening: r2(t.opening), debit: r2(t.debit), credit: r2(t.credit), closing: r2(t.closing) } };
}

export interface TbRow { code: string; name: string; type: string; level: number; isGroup: boolean; openingDebit: number; openingCredit: number; debit: number; credit: number; closingDebit: number; closingCredit: number }

/** Trial balance as the chart-of-accounts tree (levels 1-5). Group rows carry rolled-up balances; totals sum only posting accounts.
 *  With `level`, rows below that depth are hidden (their balances are already rolled into the parent shown). */
function trialBalance(d: Loaded, level = 0) {
  const rows: TbRow[] = [];
  const split = (n: number) => n >= 0 ? [r2(n), 0] : [0, r2(-n)];
  const posting: TbRow[] = [];
  const walk = (list: TreeNode[], depth: number) => {
    for (const n of list) {
      const [od, oc] = split(n.opening), [cd, cc] = split(n.closing);
      const cut = !!level && depth >= level;
      const row: TbRow = { code: n.code, name: n.name, type: n.type, level: depth, isGroup: n.children.length > 0 && !cut, openingDebit: od, openingCredit: oc, debit: n.debit, credit: n.credit, closingDebit: cd, closingCredit: cc };
      rows.push(row);
      if (!row.isGroup) posting.push(row); // deepest row shown on this branch carries the whole branch
      if (!cut) walk(n.children, depth + 1);
    }
  };
  walk(tree(d).roots, 1);
  const sum = (k: 'openingDebit' | 'openingCredit' | 'debit' | 'credit' | 'closingDebit' | 'closingCredit') => r2(posting.reduce((s, r) => s + r[k], 0));
  const totals = { openingDebit: sum('openingDebit'), openingCredit: sum('openingCredit'), debit: sum('debit'), credit: sum('credit'), closingDebit: sum('closingDebit'), closingCredit: sum('closingCredit') };
  return { rows, totals, balanced: Math.abs(totals.closingDebit - totals.closingCredit) < 0.01 && Math.abs(totals.debit - totals.credit) < 0.01 };
}

interface Section { key: string; label: string; rows: Array<{ code: string; name: string; amount: number }>; total: number }

/** Income statement for the period (revenue and expenses are period accounts: movement only). */
function incomeStatement(d: Loaded, level = 0) {
  const { dr, cr } = balances(d);
  const sec = (key: string, label: string, pick: (a: Account) => boolean, sign: 1 | -1): Section => {
    const raw = d.accounts.filter(a => !a.is_control && pick(a))
      .map(a => ({ acc: a, amount: sign * ((cr.get(a.id) ?? 0) - (dr.get(a.id) ?? 0)) }));
    const rows = groupRows(d, level, raw);
    return { key, label, rows, total: r2(rows.reduce((s, r) => s + r.amount, 0)) };
  };
  const other = (a: Account) => a.code.startsWith('4.20') || a.code.startsWith('4.30') || a.account_subtype === 'OTHER_INCOME';
  const cogs = (a: Account) => a.code.startsWith('5.10') || a.account_subtype === 'COGS';
  const otherExp = (a: Account) => a.code.startsWith('5.30') || a.account_subtype === 'OTHER_EXPENSE';
  const revenue = sec('revenue', 'Revenue', a => a.type === 'REVENUE' && !other(a), 1);
  const costOfSales = sec('cogs', 'Cost of sales', a => a.type === 'EXPENSE' && cogs(a), -1);
  const opex = sec('opex', 'Operating expenses', a => a.type === 'EXPENSE' && !cogs(a) && !otherExp(a), -1);
  const otherIncome = sec('other-income', 'Other income', a => a.type === 'REVENUE' && other(a), 1);
  const otherExpense = sec('other-expense', 'Other expenses', a => a.type === 'EXPENSE' && otherExp(a), -1);
  const grossProfit = r2(revenue.total - costOfSales.total);
  const operatingProfit = r2(grossProfit - opex.total);
  const netProfit = r2(operatingProfit + otherIncome.total - otherExpense.total);
  return { sections: [revenue, costOfSales, opex, otherIncome, otherExpense], grossProfit, operatingProfit, netProfit, grossMargin: revenue.total ? r2(grossProfit / revenue.total * 100) : 0 };
}

/** Balance sheet as at `to`: closing balances of permanent accounts, plus profit for the year in equity. */
function balanceSheet(d: Loaded, level = 0) {
  const { open, dr, cr } = balances(d);
  const closing = (a: Account) => (open.get(a.id) ?? 0) + (dr.get(a.id) ?? 0) - (cr.get(a.id) ?? 0);
  // Profit for the year: revenue/expense from the FY start (opening part included), so it carries into equity.
  let profit = 0;
  for (const a of d.accounts) if (!a.is_control && (a.type === 'REVENUE' || a.type === 'EXPENSE')) profit -= closing(a);
  const group = (type: string, label: string): Section => {
    const raw = d.accounts.filter(a => !a.is_control && a.type === type)
      .map(a => ({ acc: a, amount: debitNature(type) ? closing(a) : -closing(a) }));
    const rows = groupRows(d, level, raw);
    return { key: type.toLowerCase(), label, rows, total: r2(rows.reduce((s, r) => s + r.amount, 0)) };
  };
  const assets = group('ASSET', 'Assets'), liabilities = group('LIABILITY', 'Liabilities'), equity = group('EQUITY', 'Equity');
  profit = r2(profit);
  equity.rows.push({ code: '', name: 'Profit / (loss) for the year', amount: profit });
  equity.total = r2(equity.total + profit);
  const difference = r2(assets.total - liabilities.total - equity.total);
  return { assets, liabilities, equity, totalLiabilitiesAndEquity: r2(liabilities.total + equity.total), difference, balanced: Math.abs(difference) < 0.01 };
}

/** Receipts & payments: cash + bank movement grouped by the contra account. */
function receiptsPayments(d: Loaded) {
  const byId = new Map(d.accounts.map(a => [a.id, a]));
  const cashIds = new Set(d.accounts.filter(a => !a.is_control && (isCash(a) || isBank(a))).map(a => a.id));
  const { open } = balances(d);
  const opening = r2([...cashIds].reduce((s, id) => s + (open.get(id) ?? 0), 0));
  const byEntry = new Map<string, Line[]>();
  for (const l of d.lines) if (l.ts >= d.fromTs) { const arr = byEntry.get(l.entry_id) ?? []; arr.push(l); byEntry.set(l.entry_id, arr); }
  const rec = new Map<string, number>(), pay = new Map<string, number>();
  for (const lines of byEntry.values()) {
    const cashNet = lines.filter(l => cashIds.has(l.account_id)).reduce((s, l) => s + l.debit - l.credit, 0);
    if (Math.abs(cashNet) < 0.005) continue; // transfers between cash and bank net to zero
    const others = lines.filter(l => !cashIds.has(l.account_id));
    const weight = others.reduce((s, l) => s + Math.abs(l.debit - l.credit), 0) || 1;
    for (const o of others) {
      const share = Math.abs(cashNet) * Math.abs(o.debit - o.credit) / weight;
      const target = cashNet > 0 ? rec : pay;
      target.set(o.account_id, (target.get(o.account_id) ?? 0) + share);
    }
  }
  const list = (m: Map<string, number>) => [...m.entries()].map(([id, v]) => ({ code: byId.get(id)?.code ?? '', name: byId.get(id)?.name ?? 'Unknown', amount: r2(v) }))
    .filter(r => r.amount !== 0).sort((a, b) => a.code.localeCompare(b.code));
  const receipts = list(rec), payments = list(pay);
  const totalReceipts = r2(receipts.reduce((s, r) => s + r.amount, 0));
  const totalPayments = r2(payments.reduce((s, r) => s + r.amount, 0));
  return { opening, receipts, totalReceipts, payments, totalPayments, closing: r2(opening + totalReceipts - totalPayments) };
}

/* --------------------------------------------------------------------- api */

export async function generate(f: StatementFilter, report: ReportKey) {
  if (!REPORT_KEYS.includes(report)) throw new StatementError(`Unknown report "${report}".`, 404);
  const d = await load(f);
  const head = { report, scope: d.scope, generatedAt: new Date().toISOString() };
  const only = f.accountIds?.length ? new Set(f.accountIds) : null;
  const picked = (a: Account) => !only || only.has(a.id);
  const lv = validLevel(f.level);
  switch (report) {
    case 'cash-book': return { ...head, ...books(d, isCash) };
    case 'bank-book': return { ...head, ...books(d, a => isBank(a) && picked(a)) };
    case 'ledger': {
      if (!f.accountId) throw new StatementError('Choose a ledger account.');
      const acc = d.accounts.find(a => a.id === f.accountId);
      if (!acc) throw new StatementError('Ledger account not found in the selected companies.', 404);
      if (acc.is_control) throw new StatementError('Choose a posting account, not a group (control) account.');
      const b = books(d, a => a.id === acc.id);
      // Always show the account, even with no movement in the period.
      if (!b.accounts.length) b.accounts.push({ accountId: acc.id, code: acc.code, name: acc.name, opening: 0, debit: 0, credit: 0, closing: 0, rows: [] });
      return { ...head, ...b };
    }
    case 'general-ledger': return { ...head, ...books(d, picked) };
    case 'treeview-ledger': return { ...head, ...tree(d) };
    case 'receipts-payments': return { ...head, ...receiptsPayments(d) };
    case 'trial-balance': return { ...head, level: lv || null, ...trialBalance(d, lv) };
    case 'income-statement': return { ...head, level: lv || null, ...incomeStatement(d, lv) };
    case 'balance-sheet': return { ...head, level: lv || null, ...balanceSheet(d, lv) };
  }
}

export const _internal = { isCash, isBank, DAY };
