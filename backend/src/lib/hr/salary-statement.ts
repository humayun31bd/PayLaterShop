/**
 * Monthly Salary Statement (NGO format), grouped Division > Region > Branch.
 *
 * Amounts per employee come from their pay scale components (lib/hr/pay-structure computePay), mapped to fixed
 * statement columns. Working days come from attendance in the month (PRESENT + LATE + LEAVE). Each ABSENT day
 * deducts basic / 30, as in the payroll engine. With no attendance rows the full month is paid.
 */
import { rawDb } from '@/lib/db';
import { computePay, readComponents, type PayBreakdown } from './pay-structure';
import { ensureOrgSchema } from '@/lib/org/structure';

export const EARNING_COLUMNS = [
  { key: 'basic', label: 'Basic Salary' },
  { key: 'HOUSE_RENT', label: 'House Rent Allowance' },
  { key: 'MEDICAL', label: 'Medical Allowance' },
  { key: 'TRANSPORT', label: 'Conveyance Allowance' },
  { key: 'LUNCH', label: 'Lunch Allowance' },
  { key: 'HARDSHIP', label: 'Hardship Allowance' },
  { key: 'OTHER', label: 'Other Allowance' },
  { key: 'CHARGE', label: 'Charge Allowance' },
  { key: 'DISTANCE', label: 'Distance Allowance' },
  { key: 'TECHNICAL', label: 'Technical Allowance' },
] as const;

export const DEDUCTION_COLUMNS = [
  { key: 'PROVIDENT_FUND', label: 'PF Contribution' },
  { key: 'WELFARE_FUND', label: 'Staff Welfare Fund' },
  { key: 'REVENUE_STAMP', label: 'Revenue Stamp' },
  { key: 'INCOME_TAX', label: 'Income Tax Amount' },
  { key: 'MOTORCYCLE_LOAN', label: 'Motor Cycle Loan' },
  { key: 'HOUSE_RENT_DEDUCTION', label: 'House Rent Deduction' },
  { key: 'PF_LOAN', label: 'PF Loan' },
  { key: 'ABSENT', label: 'Absent Deduction' },
] as const;

/** Allowance codes without their own column fall into "Other Allowance"; deductions into the closest bucket. */
const EARN_KEYS = new Set<string>(EARNING_COLUMNS.map(c => c.key));
const DED_KEYS = new Set<string>(DEDUCTION_COLUMNS.map(c => c.key));

export interface StatementLine {
  sl: number;
  employeeId: string;
  code: string;
  name: string;
  division: string;
  region: string;
  branch: string;
  department: string;
  grade: string;
  designation: string;
  joinDate: string | null;
  workingDays: number;
  presentDays: number;
  absentDays: number;
  earnings: Record<string, number>;
  deductions: Record<string, number>;
  gross: number;
  totalDeductions: number;
  net: number;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

function bucket(b: PayBreakdown) {
  const earnings: Record<string, number> = Object.fromEntries(EARNING_COLUMNS.map(c => [c.key, 0]));
  const deductions: Record<string, number> = Object.fromEntries(DEDUCTION_COLUMNS.map(c => [c.key, 0]));
  earnings.basic = b.basic;
  for (const a of b.allowances) earnings[EARN_KEYS.has(a.code) ? a.code : 'OTHER'] += a.amount;
  for (const d of b.deductions) {
    const k = DED_KEYS.has(d.code) ? d.code : d.code === 'GOSI' || d.code === 'HEALTH_INSURANCE' ? 'WELFARE_FUND' : 'MOTORCYCLE_LOAN';
    deductions[k] += d.amount;
  }
  return { earnings, deductions };
}

export async function salaryStatement(tenantId: string, opts: { year: number; month: number; divisionId?: string; regionId?: string; branchId?: string; employeeId?: string }) {
  await ensureOrgSchema();
  const { year, month } = opts;
  if (!(year >= 2000 && year <= 2100 && month >= 1 && month <= 12)) throw new Error('Choose a valid month.');
  const start = new Date(Date.UTC(year, month - 1, 1, -6));          // Dhaka month start in UTC
  const end = new Date(Date.UTC(year, month, 1, -6));
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();

  const where = ['e.tenant_id = ?', "e.status = 'ACTIVE'", '(e.joining_date IS NULL OR e.joining_date < ?)'];
  const args: unknown[] = [tenantId, end];
  if (opts.divisionId) { where.push('d.id = ?'); args.push(opts.divisionId); }
  if (opts.regionId) { where.push('r.id = ?'); args.push(opts.regionId); }
  if (opts.branchId) { where.push('b.id = ?'); args.push(opts.branchId); }
  if (opts.employeeId) { where.push('e.id = ?'); args.push(opts.employeeId); }

  const rows = await rawDb.prepare(`SELECT e.id, e.first_name, e.last_name, e.department_name, e.designation_name, e.pay_grade, e.joining_date,
      e.basic_salary, e.housing_allowance, e.transport_allowance, e.other_allowance, s.basic_salary AS scale_basic, s.components,
      b.id AS branch_id, b.name AS branch_name, r.name AS region_name, d.name AS division_name,
      (SELECT COUNT(*) FROM employees x WHERE x.tenant_id = e.tenant_id AND (COALESCE(x.joining_date, x.created_at), x.id) <= (COALESCE(e.joining_date, e.created_at), e.id)) AS seq
    FROM employees e
    LEFT JOIN pay_scales s ON s.id = e.pay_scale_id AND s.tenant_id = e.tenant_id
    LEFT JOIN branches b ON b.id = e.branch_id
    LEFT JOIN org_branch_regions m ON m.tenant_id = e.tenant_id AND m.branch_id = e.branch_id
    LEFT JOIN org_regions r ON r.id = m.region_id
    LEFT JOIN org_divisions d ON d.id = r.division_id
    WHERE ${where.join(' AND ')}
    ORDER BY d.name NULLS LAST, r.name NULLS LAST, b.name NULLS LAST, s.basic_salary DESC NULLS LAST, e.first_name`).all(...args) as any[];

  const att = await rawDb.prepare(`SELECT employee_id, status, COUNT(*) n FROM attendance WHERE tenant_id = ? AND date >= ? AND date < ? GROUP BY employee_id, status`)
    .all(tenantId, start, end) as Array<{ employee_id: string; status: string; n: number }>;
  const attBy = new Map<string, Record<string, number>>();
  for (const a of att) { const m = attBy.get(a.employee_id) ?? {}; m[a.status] = Number(a.n); attBy.set(a.employee_id, m); }

  const lines: StatementLine[] = rows.map((e, i) => {
    const comps = readComponents(e.components);
    const b = comps.length
      ? computePay(Number(e.scale_basic ?? e.basic_salary) || 0, comps)
      : computePay(Number(e.basic_salary) || 0, [
          { kind: 'ALLOWANCE', code: 'HOUSE_RENT', name: 'House Rent', calcType: 'FIXED', base: 'BASIC', value: Number(e.housing_allowance) || 0, active: true },
          { kind: 'ALLOWANCE', code: 'TRANSPORT', name: 'Conveyance', calcType: 'FIXED', base: 'BASIC', value: Number(e.transport_allowance) || 0, active: true },
          { kind: 'ALLOWANCE', code: 'OTHER', name: 'Other', calcType: 'FIXED', base: 'BASIC', value: Number(e.other_allowance) || 0, active: true },
        ]);
    const { earnings, deductions } = bucket(b);
    const a = attBy.get(e.id);
    const absent = a?.ABSENT ?? 0;
    const present = a ? (a.PRESENT ?? 0) + (a.LATE ?? 0) : 0;
    const workingDays = a ? present + (a.LEAVE ?? 0) : daysInMonth;
    deductions.ABSENT = r2((b.basic / 30) * absent);
    for (const k of Object.keys(earnings)) earnings[k] = r2(earnings[k]);
    for (const k of Object.keys(deductions)) deductions[k] = r2(deductions[k]);
    const gross = r2(Object.values(earnings).reduce((s, v) => s + v, 0));
    const totalDeductions = r2(Object.values(deductions).reduce((s, v) => s + v, 0));
    const jd = e.joining_date ? new Date(e.joining_date) : null;
    return {
      sl: i + 1, employeeId: e.id, code: `EMP-${String(Number(e.seq)).padStart(4, '0')}`,
      name: `${e.first_name ?? ''} ${e.last_name ?? ''}`.trim(),
      division: e.division_name ?? 'Unassigned', region: e.region_name ?? 'Unassigned', branch: e.branch_name ?? 'No branch',
      department: e.department_name ?? '', grade: e.pay_grade ?? '', designation: e.designation_name ?? '',
      joinDate: jd && !isNaN(jd.getTime()) ? jd.toISOString().slice(0, 10) : null,
      workingDays, presentDays: a ? present : daysInMonth, absentDays: absent,
      earnings, deductions, gross, totalDeductions, net: r2(Math.max(0, gross - totalDeductions)),
    };
  });

  const total = (ls: StatementLine[]) => ({
    count: ls.length,
    earnings: Object.fromEntries(EARNING_COLUMNS.map(c => [c.key, r2(ls.reduce((s, l) => s + l.earnings[c.key], 0))])),
    deductions: Object.fromEntries(DEDUCTION_COLUMNS.map(c => [c.key, r2(ls.reduce((s, l) => s + l.deductions[c.key], 0))])),
    gross: r2(ls.reduce((s, l) => s + l.gross, 0)),
    totalDeductions: r2(ls.reduce((s, l) => s + l.totalDeductions, 0)),
    net: r2(ls.reduce((s, l) => s + l.net, 0)),
  });

  // Groups: Division > Region > Branch (sorted as queried)
  const groups: Array<{ division: string; region: string; branch: string; lines: StatementLine[]; total: ReturnType<typeof total> }> = [];
  for (const l of lines) {
    const g = groups[groups.length - 1];
    if (g && g.division === l.division && g.region === l.region && g.branch === l.branch) g.lines.push(l);
    else groups.push({ division: l.division, region: l.region, branch: l.branch, lines: [l], total: total([]) });
  }
  for (const g of groups) g.total = total(g.lines);

  return {
    year, month, daysInMonth,
    columns: { earnings: EARNING_COLUMNS, deductions: DEDUCTION_COLUMNS },
    groups,
    grandTotal: total(lines),
  };
}
