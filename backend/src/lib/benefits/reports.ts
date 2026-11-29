import { forEachSeq, mapSeq } from '@/lib/db/async-array';
/**
 * Staff Benefit Management: reports.
 *  1. Loan Approval & Loan Schedule report
 *  2. Loan Disbursement report
 *  3. Employee-wise Loan Status report
 *  4. PF Fund & PF Loan Status report
 * Every report returns { title, columns, rows, totals, filters } so the UI can render/export uniformly.
 */
import { rawDb } from '@/lib/db';
import { round2 } from './calc';
import { pfBalance } from './loans';

export interface ReportFilters {
  from?: string;      // YYYY-MM-DD
  to?: string;        // YYYY-MM-DD
  loanType?: string;  // id or code
  status?: string;
  employeeId?: string;
  department?: string;
  loanId?: string;
  period?: string;      // YYYY-MM (monthly PF statement)
  fiscalYear?: string;  // YYYY (yearly PF statement)
  asOf?: string;        // YYYY-MM-DD (PF + gratuity slip)
  reason?: string;      // TERMINATION | RESIGNATION (gratuity)
}

export interface Report {
  key: string;
  title: string;
  columns: { key: string; label: string; type?: 'money' | 'date' | 'text' | 'number' }[];
  rows: Record<string, unknown>[];
  totals: Record<string, number>;
  filters: ReportFilters;
  generatedAt: string;
  sections?: Record<string, unknown>;
}

const db = () => rawDb;
const isDate = (s?: string) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);
const sum = (rows: Record<string, unknown>[], k: string) => round2(rows.reduce((a, r) => a + (Number(r[k]) || 0), 0));
const name = `TRIM(COALESCE(e.first_name,'') || ' ' || COALESCE(e.last_name,''))`;

function common(where: string[], args: unknown[], f: ReportFilters, dateCol: string) {
  if (isDate(f.from)) { where.push(`substr(${dateCol},1,10) >= ?`); args.push(f.from); }
  if (isDate(f.to)) { where.push(`substr(${dateCol},1,10) <= ?`); args.push(f.to); }
  if (f.loanType) { where.push('(t.id = ? OR t.code = ?)'); args.push(f.loanType, f.loanType); }
  if (f.employeeId) { where.push('l.employee_id = ?'); args.push(f.employeeId); }
  if (f.department) { where.push('e.department_name = ?'); args.push(f.department); }
}

/* 1. Loan Approval and Loan Schedule report */
export async function approvalScheduleReport(tenantId: string, f: ReportFilters): Promise<Report> {
  const where = ['l.tenant_id = ?'];
  const args: unknown[] = [tenantId];
  common(where, args, f, 'l.applied_at');
  if (f.status && f.status !== 'ALL') { where.push('l.status = ?'); args.push(f.status); }
  if (f.loanId) { where.push('(l.id = ? OR l.loan_no = ?)'); args.push(f.loanId, f.loanId); }

  const rows = (await db().prepare(`SELECT l.id, l.loan_no, ${name} AS employee, e.department_name AS department, t.name AS loan_type,
      substr(l.applied_at,1,10) AS applied_on, l.principal, l.interest_rate, l.interest_method, l.installments, l.emi, l.total_interest,
      l.total_payable, l.status, substr(l.approved_at,1,10) AS approved_on, l.first_due_date,
      (SELECT group_concat(a.role || ':' || a.status || COALESCE(' by ' || a.acted_by, ''), ' > ') FROM (SELECT * FROM benefit_loan_approvals WHERE loan_id = l.id ORDER BY level) a) AS approval_trail,
      (SELECT MAX(due_date) FROM benefit_loan_schedule s WHERE s.loan_id = l.id AND s.status <> 'CANCELLED') AS last_due_date
    FROM benefit_loans l JOIN benefit_loan_types t ON t.id = l.loan_type_id LEFT JOIN employees e ON e.id = l.employee_id
    WHERE ${where.join(' AND ')} ORDER BY l.applied_at DESC`).all(...args)) as Record<string, unknown>[];

  // Schedule detail per loan (requested together with the approval report).
  const schedules: Record<string, unknown[]> = {};
  const schedStmt = db().prepare(`SELECT installment_no, due_date, opening_balance, principal, interest, amount, paid_amount, status
    FROM benefit_loan_schedule WHERE loan_id = ? AND status <> 'CANCELLED' ORDER BY installment_no`);
  for (const r of rows.slice(0, 200)) schedules[String(r.loan_no)] = (await schedStmt.all(r.id));

  return {
    key: 'approval-schedule',
    title: 'Loan Approval and Loan Schedule Report',
    columns: [
      { key: 'loan_no', label: 'Loan No' }, { key: 'employee', label: 'Employee' }, { key: 'department', label: 'Department' },
      { key: 'loan_type', label: 'Loan Type' }, { key: 'applied_on', label: 'Applied', type: 'date' }, { key: 'principal', label: 'Amount', type: 'money' },
      { key: 'interest_rate', label: 'Rate %', type: 'number' }, { key: 'installments', label: 'Inst.', type: 'number' },
      { key: 'emi', label: 'EMI', type: 'money' }, { key: 'total_payable', label: 'Total Payable', type: 'money' },
      { key: 'status', label: 'Status' }, { key: 'approved_on', label: 'Approved', type: 'date' },
      { key: 'first_due_date', label: 'First Due', type: 'date' }, { key: 'last_due_date', label: 'Last Due', type: 'date' },
      { key: 'approval_trail', label: 'Approval Path' },
    ],
    rows,
    totals: { count: rows.length, principal: sum(rows, 'principal'), total_interest: sum(rows, 'total_interest'), total_payable: sum(rows, 'total_payable') },
    filters: f,
    generatedAt: new Date().toISOString(),
    sections: { schedules },
  };
}

/* 2. Loan Disbursement report */
export async function disbursementReport(tenantId: string, f: ReportFilters): Promise<Report> {
  const where = ['l.tenant_id = ?', 'l.disbursed_at IS NOT NULL'];
  const args: unknown[] = [tenantId];
  common(where, args, f, 'l.disbursed_at');
  if (f.status && f.status !== 'ALL') { where.push('l.status = ?'); args.push(f.status); }
  const rows = (await db().prepare(`SELECT l.loan_no, ${name} AS employee, e.department_name AS department, t.name AS loan_type,
      substr(l.disbursed_at,1,10) AS disbursed_on, l.disbursement_mode AS mode, l.disbursement_ref AS reference, l.principal AS disbursed_amount,
      l.emi, l.installments, l.paid_amount, l.outstanding, l.status
    FROM benefit_loans l JOIN benefit_loan_types t ON t.id = l.loan_type_id LEFT JOIN employees e ON e.id = l.employee_id
    WHERE ${where.join(' AND ')} ORDER BY l.disbursed_at DESC`).all(...args)) as Record<string, unknown>[];

  const byType: Record<string, { count: number; amount: number }> = {};
  for (const r of rows) {
    const k = String(r.loan_type);
    byType[k] ??= { count: 0, amount: 0 };
    byType[k].count++;
    byType[k].amount = round2(byType[k].amount + Number(r.disbursed_amount));
  }
  return {
    key: 'disbursement',
    title: 'Loan Disbursement Report',
    columns: [
      { key: 'loan_no', label: 'Loan No' }, { key: 'employee', label: 'Employee' }, { key: 'department', label: 'Department' },
      { key: 'loan_type', label: 'Loan Type' }, { key: 'disbursed_on', label: 'Disbursed', type: 'date' }, { key: 'mode', label: 'Mode' },
      { key: 'reference', label: 'Reference' }, { key: 'disbursed_amount', label: 'Amount', type: 'money' },
      { key: 'emi', label: 'EMI', type: 'money' }, { key: 'paid_amount', label: 'Recovered', type: 'money' },
      { key: 'outstanding', label: 'Outstanding', type: 'money' }, { key: 'status', label: 'Status' },
    ],
    rows,
    totals: { count: rows.length, disbursed_amount: sum(rows, 'disbursed_amount'), paid_amount: sum(rows, 'paid_amount'), outstanding: sum(rows, 'outstanding') },
    filters: f,
    generatedAt: new Date().toISOString(),
    sections: { byType },
  };
}

/* 3. Employee-wise loan status report */
export async function employeeLoanStatusReport(tenantId: string, f: ReportFilters): Promise<Report> {
  const where = ['l.tenant_id = ?'];
  const args: unknown[] = [tenantId];
  common(where, args, f, 'l.applied_at');
  const today = new Date().toISOString().slice(0, 10);
  const rows = (await db().prepare(`SELECT l.employee_id, ${name} AS employee, e.department_name AS department, e.designation_name AS designation,
      COUNT(*) AS total_loans,
      SUM(CASE WHEN l.status = 'PENDING' THEN 1 ELSE 0 END) AS pending,
      SUM(CASE WHEN l.status IN ('APPROVED','DISBURSED') THEN 1 ELSE 0 END) AS running,
      SUM(CASE WHEN l.status = 'SETTLED' THEN 1 ELSE 0 END) AS settled,
      SUM(CASE WHEN l.status IN ('CANCELLED','REJECTED') THEN 1 ELSE 0 END) AS closed_other,
      ROUND(SUM(CASE WHEN l.status IN ('DISBURSED','SETTLED') THEN l.principal ELSE 0 END), 2) AS total_borrowed,
      ROUND(SUM(l.paid_amount), 2) AS total_repaid,
      ROUND(SUM(CASE WHEN l.status = 'DISBURSED' THEN l.outstanding ELSE 0 END), 2) AS outstanding,
      ROUND(SUM(CASE WHEN l.status = 'DISBURSED' THEN l.emi ELSE 0 END), 2) AS monthly_emi,
      (SELECT ROUND(COALESCE(SUM(s.amount - s.paid_amount),0),2) FROM benefit_loan_schedule s JOIN benefit_loans l2 ON l2.id = s.loan_id
        WHERE l2.employee_id = l.employee_id AND l2.tenant_id = l.tenant_id AND l2.status = 'DISBURSED' AND s.status IN ('DUE','PARTIAL') AND s.due_date < ?) AS overdue,
      group_concat(DISTINCT t.code) AS loan_types
    FROM benefit_loans l JOIN benefit_loan_types t ON t.id = l.loan_type_id LEFT JOIN employees e ON e.id = l.employee_id
    WHERE ${where.join(' AND ')} GROUP BY l.employee_id, l.tenant_id, e.id ORDER BY outstanding DESC, employee`).all(today, ...args)) as Record<string, unknown>[];

  // Per-employee loan lines (drill-down)
  const loanStmt = db().prepare(`SELECT l.loan_no, t.name AS loan_type, l.principal, l.emi, l.paid_amount, l.outstanding, l.status,
      (SELECT MIN(due_date) FROM benefit_loan_schedule s WHERE s.loan_id = l.id AND s.status IN ('DUE','PARTIAL')) AS next_due
    FROM benefit_loans l JOIN benefit_loan_types t ON t.id = l.loan_type_id WHERE l.tenant_id = ? AND l.employee_id = ? ORDER BY l.applied_at DESC`);
  const loans: Record<string, unknown[]> = {};
  for (const r of rows.slice(0, 300)) loans[String(r.employee_id)] = (await loanStmt.all(tenantId, r.employee_id));

  return {
    key: 'employee-status',
    title: 'Employee-wise Loan Status Report',
    columns: [
      { key: 'employee', label: 'Employee' }, { key: 'department', label: 'Department' }, { key: 'designation', label: 'Designation' },
      { key: 'loan_types', label: 'Loan Types' }, { key: 'total_loans', label: 'Loans', type: 'number' }, { key: 'pending', label: 'Pending', type: 'number' },
      { key: 'running', label: 'Running', type: 'number' }, { key: 'settled', label: 'Settled', type: 'number' },
      { key: 'total_borrowed', label: 'Borrowed', type: 'money' }, { key: 'total_repaid', label: 'Repaid', type: 'money' },
      { key: 'outstanding', label: 'Outstanding', type: 'money' }, { key: 'monthly_emi', label: 'Monthly EMI', type: 'money' },
      { key: 'overdue', label: 'Overdue', type: 'money' },
    ],
    rows,
    totals: { employees: rows.length, total_borrowed: sum(rows, 'total_borrowed'), total_repaid: sum(rows, 'total_repaid'), outstanding: sum(rows, 'outstanding'), overdue: sum(rows, 'overdue') },
    filters: f,
    generatedAt: new Date().toISOString(),
    sections: { loans },
  };
}

/* 4. PF Fund and PF Loan status report */
export async function pfStatusReport(tenantId: string, f: ReportFilters): Promise<Report> {
  const where = ['p.tenant_id = ?'];
  const args: unknown[] = [tenantId];
  if (isDate(f.to)) { where.push('p.txn_date <= ?'); args.push(f.to); }
  if (f.employeeId) { where.push('p.employee_id = ?'); args.push(f.employeeId); }
  if (f.department) { where.push('e.department_name = ?'); args.push(f.department); }
  const rows = (await db().prepare(`SELECT p.employee_id, ${name} AS employee, e.department_name AS department,
      ROUND(SUM(CASE WHEN p.type = 'OPENING' THEN p.amount ELSE 0 END),2) AS opening,
      ROUND(SUM(CASE WHEN p.type = 'EMPLOYEE_CONTRIBUTION' THEN p.amount ELSE 0 END),2) AS employee_contribution,
      ROUND(SUM(CASE WHEN p.type = 'EMPLOYER_CONTRIBUTION' THEN p.amount ELSE 0 END),2) AS employer_contribution,
      ROUND(SUM(CASE WHEN p.type = 'INTEREST' OR p.type = 'PROFIT' THEN p.amount ELSE 0 END),2) AS interest,
      ROUND(SUM(CASE WHEN p.type = 'ADJUSTMENT_CREDIT' THEN p.amount WHEN p.type = 'ADJUSTMENT_DEBIT' THEN -p.amount ELSE 0 END),2) AS adjustments,
      ROUND(SUM(CASE WHEN p.type = 'WITHDRAWAL' OR p.type = 'FORFEITURE' THEN p.amount ELSE 0 END),2) AS withdrawals,
      ROUND(SUM(CASE WHEN p.type = 'LOAN_DISBURSED' THEN p.amount ELSE 0 END),2) AS pf_loan_taken,
      ROUND(SUM(CASE WHEN p.type = 'LOAN_REPAID' THEN p.amount ELSE 0 END),2) AS pf_loan_repaid
    FROM benefit_pf_transactions p LEFT JOIN employees e ON e.id = p.employee_id
    WHERE ${where.join(' AND ')} GROUP BY p.employee_id, e.id ORDER BY employee`).all(...args)) as Record<string, number | string>[];

  const pfLoanStmt = db().prepare(`SELECT l.loan_no, l.principal, l.paid_amount, l.outstanding, l.status FROM benefit_loans l JOIN benefit_loan_types t ON t.id = l.loan_type_id
    WHERE l.tenant_id = ? AND l.employee_id = ? AND t.is_pf_loan = 1 AND l.status IN ('PENDING','APPROVED','DISBURSED') ORDER BY l.applied_at DESC LIMIT 1`);
  const out: Record<string, unknown>[] = (await mapSeq(rows, async r => {
    const credits = Number(r.opening) + Number(r.employee_contribution) + Number(r.employer_contribution) + Number(r.interest) + Number(r.adjustments) + Number(r.pf_loan_repaid);
    const debits = Number(r.withdrawals) + Number(r.pf_loan_taken);
    const loan = (await pfLoanStmt.get(tenantId, r.employee_id)) as { loan_no: string; outstanding: number; status: string } | undefined;
    return {
      ...r,
      total_fund: round2(Number(r.opening) + Number(r.employee_contribution) + Number(r.employer_contribution) + Number(r.interest) + Number(r.adjustments) - Number(r.withdrawals)),
      available_balance: round2(credits - debits),
      pf_loan_outstanding: loan?.status === 'DISBURSED' ? round2(loan.outstanding) : 0,
      pf_loan_no: loan?.loan_no ?? '',
      pf_loan_status: loan?.status ?? 'NONE',
    };
  }));
  // Sanity: available_balance must equal the live balance function used for PF loan eligibility.
  if (!f.to && out.length) (await forEachSeq(out, async r => { r.available_balance = (await pfBalance(tenantId, String(r.employee_id))); }));

  return {
    key: 'pf-status',
    title: 'PF Fund and PF Loan Status Report',
    columns: [
      { key: 'employee', label: 'Employee' }, { key: 'department', label: 'Department' }, { key: 'opening', label: 'Opening', type: 'money' },
      { key: 'employee_contribution', label: 'Own Contr.', type: 'money' }, { key: 'employer_contribution', label: 'Company Contr.', type: 'money' },
      { key: 'interest', label: 'Interest / Profit', type: 'money' }, { key: 'adjustments', label: 'Adjustments', type: 'money' }, { key: 'withdrawals', label: 'Withdrawn', type: 'money' },
      { key: 'total_fund', label: 'Total Fund', type: 'money' }, { key: 'pf_loan_taken', label: 'PF Loan Taken', type: 'money' },
      { key: 'pf_loan_repaid', label: 'PF Loan Repaid', type: 'money' }, { key: 'pf_loan_outstanding', label: 'PF Loan Outstanding', type: 'money' },
      { key: 'available_balance', label: 'Available Balance', type: 'money' }, { key: 'pf_loan_status', label: 'PF Loan Status' },
    ],
    rows: out,
    totals: {
      employees: out.length,
      total_fund: sum(out, 'total_fund'),
      employee_contribution: sum(out, 'employee_contribution'),
      employer_contribution: sum(out, 'employer_contribution'),
      pf_loan_outstanding: sum(out, 'pf_loan_outstanding'),
      available_balance: sum(out, 'available_balance'),
    },
    filters: f,
    generatedAt: new Date().toISOString(),
  };
}

export const REPORTS: Record<string, (tenantId: string, f: ReportFilters) => Report | Promise<Report>> = {
  'approval-schedule': approvalScheduleReport,
  disbursement: disbursementReport,
  'employee-status': employeeLoanStatusReport,
  'pf-status': pfStatusReport,
};

/** CSV export (Excel-friendly, UTF-8 BOM, values quoted). Guards against CSV formula injection. */
export function toCsv(r: Report): string {
  const esc = (v: unknown) => {
    let s = v === null || v === undefined ? '' : String(v);
    if (/^[=+\-@\t\r]/.test(s) && Number.isNaN(Number(s))) s = `'${s}`;
    return `"${s.replace(/"/g, '""')}"`;
  };
  const lines = [r.columns.map(c => esc(c.label)).join(',')];
  for (const row of r.rows) lines.push(r.columns.map(c => esc(row[c.key])).join(','));
  return '\ufeff' + lines.join('\r\n');
}
