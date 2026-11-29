import { PayBreakdown, PayComponent, PayComputedLine } from '../../../core/services/hr.service';

/**
 * Client-side mirror of backend lib/hr/pay-structure.ts computePay(), used for the live
 * preview while editing a pay scale. The server recalculates on save.
 */
export function computePayPreview(basicSalary: number, components: PayComponent[]): PayBreakdown {
  const r2 = (n: number) => Math.round(n * 100) / 100;
  const basic = r2(Math.max(0, Number(basicSalary) || 0));
  const active = components.filter(c => c.active !== false);
  const amountOf = (c: PayComponent, gross: number) =>
    r2(c.calcType === 'FIXED' ? Number(c.value) || 0 : ((c.base === 'GROSS' ? gross : basic) * (Number(c.value) || 0)) / 100);

  const allowDefs = active.filter(c => c.kind === 'ALLOWANCE');
  const first = allowDefs.filter(c => !(c.calcType === 'PERCENT' && c.base === 'GROSS')).reduce((s, c) => s + amountOf(c, 0), 0);
  const allowances: PayComputedLine[] = allowDefs.map(c => ({ ...c, amount: amountOf(c, basic + first) }));
  const totalAllowances = r2(allowances.reduce((s, c) => s + c.amount, 0));
  const gross = r2(basic + totalAllowances);
  const deductions: PayComputedLine[] = active.filter(c => c.kind === 'DEDUCTION').map(c => ({ ...c, amount: amountOf(c, gross) }));
  const totalDeductions = r2(deductions.reduce((s, c) => s + c.amount, 0));
  return { basic, allowances, deductions, totalAllowances, gross, totalDeductions, net: r2(Math.max(0, gross - totalDeductions)) };
}
