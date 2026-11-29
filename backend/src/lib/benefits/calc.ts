/**
 * Loan calculation engine (pure functions, no DB). Requirement 3: automatic loan calculation.
 *
 * Methods:
 *  - NONE:     interest-free, principal split evenly.
 *  - FLAT:     interest = principal * rate * months/12, spread evenly.
 *  - REDUCING: standard EMI (amortised), interest on the outstanding balance each month.
 * All money is rounded to 2 decimals; the last installment absorbs rounding so totals match exactly.
 */

export type InterestMethod = 'NONE' | 'FLAT' | 'REDUCING';

export interface ScheduleLine {
  installmentNo: number;
  dueDate: string; // YYYY-MM-DD
  openingBalance: number;
  principal: number;
  interest: number;
  amount: number;
}

export interface LoanCalculation {
  principal: number;
  method: InterestMethod;
  annualRate: number;
  installments: number;
  emi: number;
  totalInterest: number;
  totalPayable: number;
  schedule: ScheduleLine[];
}

export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** Add months to a YYYY-MM-DD date, clamping to month end (Jan 31 + 1 month = Feb 28/29). */
export function addMonths(iso: string, months: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, lastDay));
  return target.toISOString().slice(0, 10);
}

/** First due date default: the 1st of next month (aligns with monthly payroll). */
export function defaultFirstDueDate(from = new Date()): string {
  return new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + 1, 1)).toISOString().slice(0, 10);
}

export function calculateLoan(
  principal: number,
  method: InterestMethod,
  annualRate: number,
  installments: number,
  firstDueDate: string
): LoanCalculation {
  if (!(principal > 0)) throw new Error('Loan amount must be greater than zero.');
  if (!Number.isInteger(installments) || installments < 1) throw new Error('Number of installments must be a whole number of at least 1.');
  const rate = method === 'NONE' ? 0 : Math.max(0, annualRate);
  const r = rate / 100 / 12;
  const schedule: ScheduleLine[] = [];
  let balance = round2(principal);

  if (method === 'REDUCING' && r > 0) {
    const emi = round2((principal * r * Math.pow(1 + r, installments)) / (Math.pow(1 + r, installments) - 1));
    for (let i = 1; i <= installments; i++) {
      const interest = round2(balance * r);
      let principalPart = round2(emi - interest);
      if (i === installments) principalPart = balance; // absorb rounding
      const amount = round2(principalPart + interest);
      schedule.push({ installmentNo: i, dueDate: addMonths(firstDueDate, i - 1), openingBalance: balance, principal: principalPart, interest, amount });
      balance = round2(balance - principalPart);
    }
  } else {
    const totalInterest = method === 'FLAT' ? round2(principal * (rate / 100) * (installments / 12)) : 0;
    const basePrincipal = round2(principal / installments);
    const baseInterest = round2(totalInterest / installments);
    let interestLeft = totalInterest;
    for (let i = 1; i <= installments; i++) {
      const last = i === installments;
      const principalPart = last ? balance : basePrincipal;
      const interest = last ? round2(interestLeft) : baseInterest;
      schedule.push({ installmentNo: i, dueDate: addMonths(firstDueDate, i - 1), openingBalance: balance, principal: principalPart, interest, amount: round2(principalPart + interest) });
      balance = round2(balance - principalPart);
      interestLeft = round2(interestLeft - interest);
    }
  }

  const totalInterest = round2(schedule.reduce((s, l) => s + l.interest, 0));
  const totalPayable = round2(schedule.reduce((s, l) => s + l.amount, 0));
  return {
    principal: round2(principal),
    method,
    annualRate: rate,
    installments,
    emi: schedule[0]?.amount ?? 0,
    totalInterest,
    totalPayable,
    schedule,
  };
}
