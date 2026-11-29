import { mapSeq } from '@/lib/db/async-array';
/**
 * Contributory Provident Fund reports (CPF 7-10). Same { title, columns, rows, totals } shape as reports.ts,
 * plus printable per-employee documents in `sections` with the configured trustee signatories.
 *  7 pf-slip          Employee-wise PF slip (including profit) for a period
 *  8 pf-monthly       Monthly PF statement for a month (YYYY-MM)
 *  9 pf-yearly        Yearly PF statement with profit for a fiscal year
 * 10 pf-gratuity      Employee-wise PF and gratuity combined slip as of a date
 *
 * Every report satisfies: closing = opening + own + company + profit + transfer-in + adjustments - withdrawals - forfeiture.
 */
import { rawDb } from '@/lib/db';
import { round2 } from './calc';
import { LoanError, today } from './loans';
import { ruleAsOf, vestedPercent, serviceYears, signatories, fiscalYearRange, memberOf, listDeclarations } from './pf';
import { calculate as gratuityCalc, policyAsOf as gratuityPolicyAsOf } from './gratuity';
import type { Report, ReportFilters } from './reports';

const db = () => rawDb;
const isDate = (s?: string): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
const monthEnd = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
const dayBefore = (d: string) => new Date(Date.parse(d) - 86400000).toISOString().slice(0, 10);
const sum = (rows: Record<string, unknown>[], k: string) => round2(rows.reduce((a, r) => a + (Number(r[k]) || 0), 0));

const COMP_SQL = `COALESCE(component, CASE type WHEN 'EMPLOYEE_CONTRIBUTION' THEN 'OWN' WHEN 'EMPLOYER_CONTRIBUTION' THEN 'COMPANY'
  WHEN 'INTEREST' THEN 'PROFIT_OWN' WHEN 'LOAN_DISBURSED' THEN 'LOAN' WHEN 'LOAN_REPAID' THEN 'LOAN' ELSE 'OWN' END)`;
const CREDIT = new Set(['OPENING', 'EMPLOYEE_CONTRIBUTION', 'EMPLOYER_CONTRIBUTION', 'INTEREST', 'LOAN_REPAID', 'PROFIT', 'ADJUSTMENT_CREDIT']);

interface Agg { comp: string; type: string; s: number }

/** Grouped ledger sums per employee for txn_date in [from, to] (from may be null = since the beginning). */
async function grouped(tenantId: string, from: string | null, to: string, f: ReportFilters) {
  const where = ['p.tenant_id = ?', 'p.txn_date <= ?'];
  const args: unknown[] = [tenantId, to];
  if (from) { where.push('p.txn_date >= ?'); args.push(from); }
  if (f.employeeId) { where.push('p.employee_id = ?'); args.push(f.employeeId); }
  if (f.department) { where.push('e.department_name = ?'); args.push(f.department); }
  const rows = (await db().prepare(`SELECT p.employee_id, ${COMP_SQL} comp, p.type, SUM(p.amount) s
    FROM benefit_pf_transactions p LEFT JOIN employees e ON e.id = p.employee_id WHERE ${where.join(' AND ')} GROUP BY p.employee_id, comp, p.type`).all(...args)) as Array<Agg & { employee_id: string }>;
  const map = new Map<string, Agg[]>();
  for (const r of rows) map.set(r.employee_id, [...(map.get(r.employee_id) ?? []), r]);
  return map;
}

function fold(rows: Agg[] = []) {
  const b = { OWN: 0, COMPANY: 0, PROFIT_OWN: 0, PROFIT_COMPANY: 0, loan: 0 };
  for (const r of rows) {
    const sign = CREDIT.has(r.type) ? 1 : -1;
    if (r.comp === 'LOAN') b.loan -= sign * r.s;
    else if (r.comp in b) (b as Record<string, number>)[r.comp] += sign * r.s;
  }
  const total = round2(b.OWN + b.COMPANY + b.PROFIT_OWN + b.PROFIT_COMPANY);
  const loan = round2(Math.max(0, b.loan));
  return { own: round2(b.OWN), company: round2(b.COMPANY), profit_own: round2(b.PROFIT_OWN), profit_company: round2(b.PROFIT_COMPANY), total, loan, available: round2(total - loan) };
}

/** Period movements by category. */
function movements(rows: Agg[] = []) {
  const m = { own_contribution: 0, company_contribution: 0, profit_own: 0, profit_company: 0, transfer_in: 0, adjustments: 0, withdrawals: 0, forfeiture: 0, loan_taken: 0, loan_repaid: 0 };
  for (const r of rows) {
    switch (r.type) {
      case 'EMPLOYEE_CONTRIBUTION': m.own_contribution += r.s; break;
      case 'EMPLOYER_CONTRIBUTION': m.company_contribution += r.s; break;
      case 'PROFIT': case 'INTEREST': r.comp === 'PROFIT_COMPANY' ? (m.profit_company += r.s) : (m.profit_own += r.s); break;
      case 'OPENING': m.transfer_in += r.s; break;
      case 'ADJUSTMENT_CREDIT': m.adjustments += r.s; break;
      case 'ADJUSTMENT_DEBIT': m.adjustments -= r.s; break;
      case 'WITHDRAWAL': m.withdrawals += r.s; break;
      case 'FORFEITURE': m.forfeiture += r.s; break;
      case 'LOAN_DISBURSED': m.loan_taken += r.s; break;
      case 'LOAN_REPAID': m.loan_repaid += r.s; break;
    }
  }
  const out = Object.fromEntries(Object.entries(m).map(([k, v]) => [k, round2(v)])) as typeof m;
  return { ...out, profit: round2(out.profit_own + out.profit_company) };
}

interface EmpInfo { id: string; employee: string; department: string | null; designation: string | null; joining_date: number | null; basic_salary: number | null; national_id: string | null; status: string }

async function employees(tenantId: string, ids: Iterable<string>) {
  const stmt = db().prepare(`SELECT id, TRIM(COALESCE(first_name,'') || ' ' || COALESCE(last_name,'')) employee, department_name department, designation_name designation,
    joining_date, basic_salary, national_id, status FROM employees WHERE tenant_id = ? AND id = ?`);
  const out = new Map<string, EmpInfo>();
  for (const id of ids) { const e = (await stmt.get(tenantId, id)) as EmpInfo | undefined; if (e) out.set(id, e); }
  return out;
}

const joinIso = (e: EmpInfo) => (e.joining_date ? new Date(e.joining_date > 1e12 ? e.joining_date : e.joining_date * 1000).toISOString().slice(0, 10) : '');

/** Opening/movement/closing rows for every employee with PF activity up to `to`. */
async function statementRows(tenantId: string, from: string, to: string, f: ReportFilters) {
  const before = (await grouped(tenantId, null, dayBefore(from), f));
  const during = (await grouped(tenantId, from, to, f));
  const ids = new Set([...before.keys(), ...during.keys()]);
  const emps = (await employees(tenantId, ids));
  const rows = (await mapSeq([...ids].filter(id => emps.has(id)), async id => {
    const e = emps.get(id)!;
    const o = fold(before.get(id));
    const mv = movements(during.get(id));
    const c = fold([...(before.get(id) ?? []), ...(during.get(id) ?? [])]);
    const mem = (await memberOf(tenantId, id));
    return {
      employee_id: id, member_no: mem?.member_no ?? '', employee: e.employee, department: e.department ?? '', designation: e.designation ?? '',
      opening: o.total, opening_own: o.own, opening_company: o.company, opening_profit: round2(o.profit_own + o.profit_company),
      ...mv,
      closing: c.total, closing_own: c.own, closing_company: c.company, closing_profit_own: c.profit_own, closing_profit_company: c.profit_company,
      closing_profit: round2(c.profit_own + c.profit_company), loan_outstanding: c.loan, available: c.available,
      _e: e,
    };
  })).sort((a, b) => a.employee.localeCompare(b.employee));
  return rows;
}

const strip = <T extends Record<string, unknown>>(r: T) => { const { _e, ...rest } = r as T & { _e?: unknown }; void _e; return rest; };

function periodRange(f: ReportFilters): { from: string; to: string } {
  const to = isDate(f.to) ? f.to : today();
  const from = isDate(f.from) ? f.from : `${to.slice(0, 4)}-01-01`;
  if (from > to) throw new LoanError("'from' must be on or before 'to'.");
  return { from, to };
}

/* 7. Employee-wise PF slip (including profit) */
export async function pfSlipReport(tenantId: string, f: ReportFilters): Promise<Report> {
  const { from, to } = periodRange(f);
  const rows = (await statementRows(tenantId, from, to, f));
  const rule = (await ruleAsOf(tenantId, to));
  const slips: Record<string, unknown> = {};
  const txStmt = db().prepare(`SELECT txn_date, period, type, ${COMP_SQL} component, amount, reference FROM benefit_pf_transactions
    WHERE tenant_id = ? AND employee_id = ? AND txn_date BETWEEN ? AND ? ORDER BY txn_date, created_at`);
  const out = (await mapSeq(rows, async r => {
    const years = serviceYears(r._e as never, to);
    const pct = vestedPercent(rule, years);
    const vested = round2(r.closing_own + r.closing_profit_own + (r.closing_company + r.closing_profit_company) * pct / 100);
    const row = { ...strip(r), service_years: round2(years), vested_percent: pct, vested_amount: vested };
    if (out_limit(slips)) {
      slips[r.employee_id] = {
        ...row, joining_date: joinIso(r._e), national_id: r._e.national_id ?? '', from, to,
        transactions: ((await txStmt.all(tenantId, r.employee_id, from, to)) as Record<string, unknown>[]),
      };
    }
    return row;
  }));
  return {
    key: 'pf-slip', title: 'Employee-wise PF Slip (including Profit)',
    columns: [
      { key: 'member_no', label: 'Member No' }, { key: 'employee', label: 'Employee' }, { key: 'department', label: 'Department' },
      { key: 'opening', label: 'Opening', type: 'money' }, { key: 'own_contribution', label: 'Own Contr.', type: 'money' },
      { key: 'company_contribution', label: 'Company Contr.', type: 'money' }, { key: 'profit', label: 'Profit', type: 'money' },
      { key: 'adjustments', label: 'Adjustments', type: 'money' }, { key: 'withdrawals', label: 'Withdrawn', type: 'money' },
      { key: 'closing', label: 'Closing Fund', type: 'money' }, { key: 'loan_outstanding', label: 'PF Loan Out.', type: 'money' },
      { key: 'available', label: 'Available', type: 'money' }, { key: 'vested_percent', label: 'Vested %', type: 'number' },
      { key: 'vested_amount', label: 'Vested Amount', type: 'money' },
    ],
    rows: out,
    totals: totalsOf(out, ['opening', 'own_contribution', 'company_contribution', 'profit', 'adjustments', 'withdrawals', 'closing', 'loan_outstanding', 'available', 'vested_amount']),
    filters: { ...f, from, to }, generatedAt: new Date().toISOString(),
    sections: { slips, signatories: (await signatories(tenantId, 'SLIP', to)), period: { from, to } },
  };
}

const out_limit = (o: Record<string, unknown>) => Object.keys(o).length < 500;

function totalsOf(rows: Record<string, unknown>[], keys: string[]) {
  const t: Record<string, number> = { employees: rows.length };
  for (const k of keys) t[k] = sum(rows, k);
  return t;
}

/* 8. Monthly PF statement */
export async function pfMonthlyReport(tenantId: string, f: ReportFilters): Promise<Report> {
  const period = f.period && /^\d{4}-(0[1-9]|1[0-2])$/.test(f.period) ? f.period : today().slice(0, 7);
  const [y, m] = period.split('-').map(Number);
  const from = `${period}-01`, to = monthEnd(y, m);
  const rows = (await statementRows(tenantId, from, to, f)).map(strip);
  return {
    key: 'pf-monthly', title: `Monthly PF Statement - ${new Date(Date.UTC(y, m - 1, 1)).toLocaleString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' })}`,
    columns: [
      { key: 'member_no', label: 'Member No' }, { key: 'employee', label: 'Employee' }, { key: 'department', label: 'Department' },
      { key: 'opening', label: 'Opening', type: 'money' }, { key: 'own_contribution', label: 'Own Contr.', type: 'money' },
      { key: 'company_contribution', label: 'Company Contr.', type: 'money' }, { key: 'profit', label: 'Profit', type: 'money' },
      { key: 'transfer_in', label: 'Opening/Transfer In', type: 'money' }, { key: 'adjustments', label: 'Adjustments', type: 'money' },
      { key: 'withdrawals', label: 'Withdrawn', type: 'money' }, { key: 'forfeiture', label: 'Forfeited', type: 'money' },
      { key: 'closing', label: 'Closing Fund', type: 'money' }, { key: 'loan_taken', label: 'PF Loan Taken', type: 'money' },
      { key: 'loan_repaid', label: 'PF Loan Repaid', type: 'money' }, { key: 'loan_outstanding', label: 'PF Loan Out.', type: 'money' },
      { key: 'available', label: 'Available', type: 'money' },
    ],
    rows,
    totals: totalsOf(rows, ['opening', 'own_contribution', 'company_contribution', 'profit', 'transfer_in', 'adjustments', 'withdrawals', 'forfeiture', 'closing', 'loan_taken', 'loan_repaid', 'loan_outstanding', 'available']),
    filters: { ...f, period, from, to }, generatedAt: new Date().toISOString(),
    sections: { signatories: (await signatories(tenantId, 'STATEMENT', to)), period: { from, to, period } },
  };
}

/* 9. Yearly PF statement with profit */
export async function pfYearlyReport(tenantId: string, f: ReportFilters): Promise<Report> {
  const year = f.fiscalYear && /^\d{4}$/.test(f.fiscalYear) ? Number(f.fiscalYear) : Number(today().slice(0, 4));
  const { from, to, startMonth } = (await fiscalYearRange(tenantId, year));
  const rows = (await statementRows(tenantId, from, to, f)).map(strip);
  const decl = ((await listDeclarations(tenantId)) as Array<{ fiscal_year: number; decl_no: string; status: string; rate: number; source: string; total_profit: number; posted_at: string | null }>).find(d => d.fiscal_year === year) ?? null;
  // Month-wise detail for a single employee (or for the fund when no employee is chosen).
  const monthly: Record<string, unknown>[] = [];
  const [fy, fm] = from.split('-').map(Number);
  for (let i = 0; i < 12; i++) {
    const mm = ((fm - 1 + i) % 12) + 1, yy = fy + Math.floor((fm - 1 + i) / 12);
    const mFrom = `${yy}-${String(mm).padStart(2, '0')}-01`, mTo = monthEnd(yy, mm);
    const mRows = (await statementRows(tenantId, mFrom, mTo, f));
    monthly.push({
      month: mFrom.slice(0, 7), opening: sum(mRows, 'opening'), own_contribution: sum(mRows, 'own_contribution'), company_contribution: sum(mRows, 'company_contribution'),
      profit: sum(mRows, 'profit'), adjustments: round2(sum(mRows, 'adjustments') + sum(mRows, 'transfer_in')), withdrawals: round2(sum(mRows, 'withdrawals') + sum(mRows, 'forfeiture')),
      closing: sum(mRows, 'closing'),
    });
  }
  return {
    key: 'pf-yearly', title: `Yearly PF Statement with Profit - FY ${year}${startMonth === 1 ? '' : `/${String(year + 1).slice(2)}`}`,
    columns: [
      { key: 'member_no', label: 'Member No' }, { key: 'employee', label: 'Employee' }, { key: 'department', label: 'Department' },
      { key: 'opening', label: 'Opening', type: 'money' }, { key: 'own_contribution', label: 'Own Contr.', type: 'money' },
      { key: 'company_contribution', label: 'Company Contr.', type: 'money' }, { key: 'profit_own', label: 'Profit (Own)', type: 'money' },
      { key: 'profit_company', label: 'Profit (Company)', type: 'money' }, { key: 'profit', label: 'Total Profit', type: 'money' },
      { key: 'adjustments', label: 'Adjustments', type: 'money' }, { key: 'withdrawals', label: 'Withdrawn', type: 'money' },
      { key: 'forfeiture', label: 'Forfeited', type: 'money' }, { key: 'closing', label: 'Closing Fund', type: 'money' },
      { key: 'loan_outstanding', label: 'PF Loan Out.', type: 'money' }, { key: 'available', label: 'Available', type: 'money' },
    ],
    rows,
    totals: totalsOf(rows, ['opening', 'own_contribution', 'company_contribution', 'profit_own', 'profit_company', 'profit', 'transfer_in', 'adjustments', 'withdrawals', 'forfeiture', 'closing', 'loan_outstanding', 'available']),
    filters: { ...f, fiscalYear: String(year), from, to }, generatedAt: new Date().toISOString(),
    sections: { declaration: decl, monthly, signatories: (await signatories(tenantId, 'STATEMENT', to)), period: { from, to, fiscalYear: year } },
  };
}

/* 10. Employee-wise PF and gratuity combined slip */
export async function pfGratuityReport(tenantId: string, f: ReportFilters): Promise<Report> {
  const asOf = isDate(f.asOf) ? f.asOf : isDate(f.to) ? f.to : today();
  const reason = String(f.reason ?? 'TERMINATION').toUpperCase() === 'RESIGNATION' ? 'RESIGNATION' : 'TERMINATION';
  const where = ["e.tenant_id = ?", "e.status = 'ACTIVE'"];
  const args: unknown[] = [tenantId];
  if (f.employeeId) { where.splice(1, 1); where.push('e.id = ?'); args.push(f.employeeId); }
  if (f.department) { where.push('e.department_name = ?'); args.push(f.department); }
  const ids = ((await db().prepare(`SELECT e.id FROM employees e WHERE ${where.join(' AND ')}`).all(...args)) as { id: string }[]).map(r => r.id);
  const bal = (await grouped(tenantId, null, asOf, f));
  const emps = (await employees(tenantId, ids));
  const rule = (await ruleAsOf(tenantId, asOf));
  const slips: Record<string, unknown> = {};
  const rows = (await mapSeq(ids.filter(id => emps.has(id)), async id => {
    const e = emps.get(id)!;
    const b = fold(bal.get(id));
    const forfeited = round2((bal.get(id) ?? []).filter(r => r.type === 'FORFEITURE').reduce((a, r) => a + r.s, 0));
    const years = serviceYears(e as never, asOf);
    const pct = vestedPercent(rule, years);
    const vested = round2(b.own + b.profit_own + (b.company + b.profit_company) * pct / 100);
    const pfPayable = round2(Math.max(0, vested - b.loan));
    // Gratuity follows the Gratuity Policy (Gratuity module), which falls back to the PF Rules page gratuity rule.
    const gp = (await gratuityPolicyAsOf(tenantId, asOf));
    let g: { method: string; basis: string; wage: number; countedYears: number; amount: number };
    try {
      const c = (await gratuityCalc(tenantId, id, asOf, reason));
      g = { method: gp.synthesized ? gp.name ?? 'Default' : `Policy from ${gp.effective_from}`, basis: c.basis, wage: c.wage, countedYears: c.countedYears, amount: c.amount };
    } catch { g = { method: 'Policy', basis: gp.basis, wage: 0, countedYears: 0, amount: 0 }; }
    const mem = (await memberOf(tenantId, id));
    const row = {
      employee_id: id, member_no: mem?.member_no ?? '', employee: e.employee, department: e.department ?? '', designation: e.designation ?? '',
      joining_date: joinIso(e), service_years: round2(years), own: b.own, company: b.company, profit: round2(b.profit_own + b.profit_company),
      pf_total: b.total, forfeited, vested_percent: pct, vested_amount: vested, loan_outstanding: b.loan, pf_payable: pfPayable,
      gratuity_wage: g.wage, gratuity_years: g.countedYears, gratuity: g.amount, total_benefit: round2(pfPayable + g.amount),
    };
    if (out_limit(slips)) slips[id] = { ...row, national_id: e.national_id ?? '', asOf, reason, gratuityMethod: g.method, gratuityBasis: g.basis, profitOwn: b.profit_own, profitCompany: b.profit_company };
    return row;
  })).sort((a, b) => a.employee.localeCompare(b.employee));
  return {
    key: 'pf-gratuity', title: 'Employee-wise PF and Gratuity Combined Slip',
    columns: [
      { key: 'member_no', label: 'Member No' }, { key: 'employee', label: 'Employee' }, { key: 'department', label: 'Department' },
      { key: 'service_years', label: 'Service (yrs)', type: 'number' }, { key: 'own', label: 'Own Contr.', type: 'money' },
      { key: 'company', label: 'Company Contr.', type: 'money' }, { key: 'profit', label: 'Profit', type: 'money' },
      { key: 'pf_total', label: 'PF Total', type: 'money' }, { key: 'vested_percent', label: 'Vested %', type: 'number' },
      { key: 'loan_outstanding', label: 'PF Loan Out.', type: 'money' }, { key: 'pf_payable', label: 'PF Payable', type: 'money' },
      { key: 'gratuity', label: 'Gratuity', type: 'money' }, { key: 'total_benefit', label: 'Total Benefit', type: 'money' },
    ],
    rows,
    totals: totalsOf(rows, ['own', 'company', 'profit', 'pf_total', 'vested_amount', 'loan_outstanding', 'pf_payable', 'gratuity', 'total_benefit']),
    filters: { ...f, asOf, reason }, generatedAt: new Date().toISOString(),
    sections: { slips, signatories: (await signatories(tenantId, 'COMBINED', asOf)), asOf, reason },
  };
}

export const PF_REPORTS: Record<string, (tenantId: string, f: ReportFilters) => Report | Promise<Report>> = {
  'pf-slip': pfSlipReport,
  'pf-monthly': pfMonthlyReport,
  'pf-yearly': pfYearlyReport,
  'pf-gratuity': pfGratuityReport,
};
