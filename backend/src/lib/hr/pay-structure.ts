/**
 * Pay structure: Grade -> Pay Scale -> components.
 *
 * A pay scale (belongs to one grade) holds the basic salary plus a list of components:
 *   kind      ALLOWANCE | DEDUCTION
 *   code      selected from PAY_COMPONENT_OPTIONS (e.g. HOUSE_RENT, PROVIDENT_FUND); OTHER allows a custom name
 *   calcType  FIXED (amount) | PERCENT (of a base)
 *   base      BASIC | GROSS (only for PERCENT)
 *   value     amount or percentage
 *   active    inactive components are kept but ignored
 *
 * Calculation order (no circular references):
 *   1. allowances that are FIXED or % of BASIC
 *   2. allowances that are % of GROSS, where "gross" = basic + step-1 allowances
 *   3. gross salary = basic + all allowances
 *   4. deductions: FIXED, % of BASIC, or % of GROSS (gross from step 3)
 *   net = gross - deductions
 */

export type ComponentKind = 'ALLOWANCE' | 'DEDUCTION';
export type CalcType = 'FIXED' | 'PERCENT';
export type CalcBase = 'BASIC' | 'GROSS';

export interface PayComponent {
  kind: ComponentKind;
  code: string;
  name: string;
  calcType: CalcType;
  base: CalcBase;
  value: number;
  active: boolean;
}

export const PAY_COMPONENT_OPTIONS: Record<ComponentKind, { code: string; name: string }[]> = {
  ALLOWANCE: [
    { code: 'HOUSE_RENT', name: 'House Rent' },
    { code: 'TRANSPORT', name: 'Transport / Conveyance' },
    { code: 'MEDICAL', name: 'Medical' },
    { code: 'LUNCH', name: 'Lunch' },
    { code: 'HARDSHIP', name: 'Hardship' },
    { code: 'CHARGE', name: 'Charge' },
    { code: 'DISTANCE', name: 'Distance' },
    { code: 'TECHNICAL', name: 'Technical' },
    { code: 'FOOD', name: 'Food' },
    { code: 'MOBILE', name: 'Mobile' },
    { code: 'UTILITY', name: 'Utility' },
    { code: 'EDUCATION', name: 'Education' },
    { code: 'SPECIAL', name: 'Special' },
    { code: 'OTHER', name: 'Other' },
  ],
  DEDUCTION: [
    { code: 'PROVIDENT_FUND', name: 'Provident Fund' },
    { code: 'WELFARE_FUND', name: 'Staff Welfare Fund' },
    { code: 'REVENUE_STAMP', name: 'Revenue Stamp' },
    { code: 'INCOME_TAX', name: 'Income Tax' },
    { code: 'MOTORCYCLE_LOAN', name: 'Motor Cycle Loan' },
    { code: 'HOUSE_RENT_DEDUCTION', name: 'House Rent Deduction' },
    { code: 'PF_LOAN', name: 'PF Loan' },
    { code: 'GOSI', name: 'GOSI / Social Insurance' },
    { code: 'HEALTH_INSURANCE', name: 'Health Insurance' },
    { code: 'OTHER', name: 'Other' },
  ],
};

export class PayStructureError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Validate and normalise components coming from the API. Throws PayStructureError. */
export function sanitizeComponents(input: unknown): PayComponent[] {
  if (input == null) return [];
  if (!Array.isArray(input)) throw new PayStructureError('components must be a list.');
  return input.map((raw, i) => {
    const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const kind = String(o.kind || '').toUpperCase() as ComponentKind;
    if (kind !== 'ALLOWANCE' && kind !== 'DEDUCTION') throw new PayStructureError(`Row ${i + 1}: kind must be ALLOWANCE or DEDUCTION.`);
    const code = String(o.code || '').toUpperCase();
    const option = PAY_COMPONENT_OPTIONS[kind].find(x => x.code === code);
    if (!option) throw new PayStructureError(`Row ${i + 1}: choose a ${kind.toLowerCase()} from the list.`);
    const customName = String(o.name || '').trim().slice(0, 60);
    const name = code === 'OTHER' ? customName || option.name : option.name;
    const calcType = String(o.calcType || 'FIXED').toUpperCase() as CalcType;
    if (calcType !== 'FIXED' && calcType !== 'PERCENT') throw new PayStructureError(`Row ${i + 1}: calculation must be FIXED or PERCENT.`);
    const base = String(o.base || 'BASIC').toUpperCase() as CalcBase;
    if (base !== 'BASIC' && base !== 'GROSS') throw new PayStructureError(`Row ${i + 1}: base must be BASIC or GROSS.`);
    const value = Number(o.value);
    if (!Number.isFinite(value) || value < 0) throw new PayStructureError(`Row ${i + 1}: value must be zero or more.`);
    if (calcType === 'PERCENT' && value > 100) throw new PayStructureError(`Row ${i + 1}: percentage cannot exceed 100.`);
    return { kind, code, name, calcType, base: calcType === 'FIXED' ? 'BASIC' : base, value: round2(value), active: o.active !== false };
  });
}

export interface ComputedLine extends PayComponent {
  amount: number;
}

export interface PayBreakdown {
  basic: number;
  allowances: ComputedLine[];
  deductions: ComputedLine[];
  totalAllowances: number;
  gross: number;
  totalDeductions: number;
  net: number;
  /** Convenience buckets for the legacy employee/payroll columns. */
  housing: number;
  transport: number;
  otherAllowances: number;
}

export function computePay(basicSalary: number, components: PayComponent[] | null | undefined): PayBreakdown {
  const basic = round2(Math.max(0, Number(basicSalary) || 0));
  const active = (components || []).filter(c => c.active !== false);
  const amountOf = (c: PayComponent, gross: number) =>
    round2(c.calcType === 'FIXED' ? c.value : ((c.base === 'GROSS' ? gross : basic) * c.value) / 100);

  const allowanceDefs = active.filter(c => c.kind === 'ALLOWANCE');
  const firstPass = allowanceDefs.filter(c => !(c.calcType === 'PERCENT' && c.base === 'GROSS'));
  const firstTotal = firstPass.reduce((s, c) => s + amountOf(c, 0), 0);
  const allowanceGrossBase = basic + firstTotal;
  const allowances: ComputedLine[] = allowanceDefs.map(c => ({ ...c, amount: amountOf(c, allowanceGrossBase) }));
  const totalAllowances = round2(allowances.reduce((s, c) => s + c.amount, 0));
  const gross = round2(basic + totalAllowances);

  const deductions: ComputedLine[] = active.filter(c => c.kind === 'DEDUCTION').map(c => ({ ...c, amount: amountOf(c, gross) }));
  const totalDeductions = round2(deductions.reduce((s, c) => s + c.amount, 0));

  const sumCode = (code: string) => round2(allowances.filter(a => a.code === code).reduce((s, a) => s + a.amount, 0));
  const housing = sumCode('HOUSE_RENT');
  const transport = sumCode('TRANSPORT');
  return {
    basic,
    allowances,
    deductions,
    totalAllowances,
    gross,
    totalDeductions,
    net: round2(Math.max(0, gross - totalDeductions)),
    housing,
    transport,
    otherAllowances: round2(totalAllowances - housing - transport),
  };
}

/** Parse the jsonb/text column into components (tolerates legacy NULL / strings). */
export function readComponents(v: unknown): PayComponent[] {
  if (!v) return [];
  if (typeof v === 'string') {
    try { return readComponents(JSON.parse(v)); } catch { return []; }
  }
  return Array.isArray(v) ? (v as PayComponent[]) : [];
}
