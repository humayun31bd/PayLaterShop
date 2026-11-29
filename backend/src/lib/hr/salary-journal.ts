import { db, rawDb } from "@/lib/db";
import { accountMappings, accounts, vouchers, voucherLines } from "@/lib/db/accounting_schema";
import { payroll } from "@/lib/db/hr_schema";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { generateVoucherNumber } from "@/lib/accounting/voucher_number_generator";
import { checkPeriodLock } from "@/lib/accounting/period_lock";

/**
 * Salary journal: when salaries are marked PAID, one balanced JV is posted using the accounts the
 * tenant chose in Accounting > Account Mapping > Payroll & Salaries. No fallback to sample COA codes:
 * if a required mapping is missing nothing is posted and the reason is returned.
 *
 *   Dr Salary & Wages Expense          gross (net + deductions)
 *     Cr PF Payable                    provident fund withheld          (SALARY_DED_PF)
 *     Cr Income Tax Payable            tax withheld at source           (SALARY_DED_TAX)
 *     Cr Staff Loans Receivable        loan installments recovered      (SALARY_DED_LOAN)
 *     Cr Salary Advances Receivable    salary advance recovered         (SALARY_DED_ADVANCE)
 *     Cr Other Salary Deductions       welfare, stamp, absence, fines   (SALARY_DEDUCTIONS)
 *     Cr Salary Payment Bank / Cash    net pay by payment method
 * A specific deduction head that is not mapped falls back to the general SALARY_DEDUCTIONS account.
 */
export const PAYROLL_MAPPING_KEYS = ['SALARY_EXPENSE', 'SALARY_BANK', 'SALARY_CASH', 'SALARY_DEDUCTIONS', 'SALARY_DED_PF', 'SALARY_DED_TAX', 'SALARY_DED_LOAN', 'SALARY_DED_ADVANCE'] as const;
const r2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

type DedHead = 'PF' | 'TAX' | 'LOAN' | 'ADVANCE' | 'OTHER';
const HEAD_KEY: Record<DedHead, string> = { PF: 'SALARY_DED_PF', TAX: 'SALARY_DED_TAX', LOAN: 'SALARY_DED_LOAN', ADVANCE: 'SALARY_DED_ADVANCE', OTHER: 'SALARY_DEDUCTIONS' };
const HEAD_LABEL: Record<DedHead, string> = { PF: 'provident fund', TAX: 'income tax', LOAN: 'staff loan recovery', ADVANCE: 'salary advance recovery', OTHER: 'other deductions' };
const HEAD_MISSING: Record<DedHead, string> = { PF: 'PF Payable', TAX: 'Income Tax Payable', LOAN: 'Staff Loans Receivable', ADVANCE: 'Salary Advances Receivable', OTHER: 'Salary Deductions Payable' };

/** Pay-scale deduction codes by head. Anything else is OTHER. */
function headForCode(code: string): DedHead | null {
  const c = code.toUpperCase();
  if (c === 'PROVIDENT_FUND' || c === 'PF' || c === 'EPF' || c === 'CPF') return 'PF';
  if (c === 'INCOME_TAX' || c === 'TAX' || c === 'TDS' || c === 'AIT') return 'TAX';
  if (c.endsWith('_ADVANCE') || c === 'ADVANCE' || c === 'SAL_ADV') return 'ADVANCE';
  if (c.endsWith('_LOAN') || c === 'LOAN') return 'LOAN';
  return null;
}

/** Split one payroll record's total deductions into PF / tax / loan / advance / other, always summing to the total. */
async function splitDeductions(tenantId: string, rec: any): Promise<Record<DedHead, number>> {
  const out: Record<DedHead, number> = { PF: 0, TAX: 0, LOAN: 0, ADVANCE: 0, OTHER: 0 };
  const total = r2(rec.deductions);
  if (total <= 0) return out;
  for (const c of (Array.isArray(rec.components) ? rec.components : []) as any[]) {
    if (String(c?.kind).toUpperCase() !== 'DEDUCTION' || c?.active === false) continue;
    const h = headForCode(String(c.code || ''));
    if (h) out[h] += Number(c.amount) || 0;
  }
  // Loan installments (legacy + Staff Benefit loans). Salary-advance type repayments booked against this payroll go to ADVANCE.
  const loanDed = r2(rec.loanDeduction);
  if (loanDed > 0) {
    let adv = 0;
    try {
      const r = (await rawDb.prepare(`SELECT COALESCE(SUM(p.amount), 0) a FROM benefit_loan_payments p JOIN benefit_loans l ON l.id = p.loan_id
        JOIN benefit_loan_types t ON t.id = l.loan_type_id WHERE p.tenant_id = ? AND p.payroll_id = ? AND t.code = 'SAL_ADV'`).get(tenantId, rec.id)) as { a: number } | undefined;
      adv = Math.min(loanDed, r2(r?.a ?? 0));
    } catch { adv = 0; }
    out.ADVANCE += adv;
    out.LOAN += loanDed - adv;
  }
  for (const k of Object.keys(out) as DedHead[]) out[k] = r2(out[k]);
  // Never split more than was actually deducted; the remainder is OTHER.
  let named = r2(out.PF + out.TAX + out.LOAN + out.ADVANCE);
  if (named > total) { const f = total / named; for (const k of ['PF', 'TAX', 'LOAN', 'ADVANCE'] as DedHead[]) out[k] = r2(out[k] * f); named = r2(out.PF + out.TAX + out.LOAN + out.ADVANCE); }
  out.OTHER = r2(total - named);
  return out;
}

export interface SalaryJournalResult { posted: boolean; voucherId?: string; voucherNumber?: string; records: number; gross: number; net: number; deductions: number; reason?: string }

async function mapped(tenantId: string): Promise<Record<string, string>> {
  const rows = await db.select({ key: accountMappings.mappingKey, accountId: accountMappings.accountId })
    .from(accountMappings).innerJoin(accounts, eq(accounts.id, accountMappings.accountId))
    .where(and(eq(accountMappings.tenantId, tenantId), eq(accountMappings.moduleKey, 'PAYROLL'), eq(accounts.tenantId, tenantId), eq(accounts.isActive, true)));
  return Object.fromEntries(rows.map(r => [r.key, r.accountId]));
}

export async function postSalaryJournal(tenantId: string, payrollIds: string[], makerId: string): Promise<SalaryJournalResult> {
  const empty = { posted: false, records: 0, gross: 0, net: 0, deductions: 0 };
  if (!payrollIds.length) return { ...empty, reason: 'No paid salaries to post.' };
  const recs = await db.select().from(payroll).where(and(eq(payroll.tenantId, tenantId), inArray(payroll.id, payrollIds), eq(payroll.status, 'PAID'), isNull(payroll.journalVoucherId)));
  if (!recs.length) return { ...empty, reason: 'Already posted to accounts.' };

  const m = await mapped(tenantId);
  const missing: string[] = [];
  if (!m.SALARY_EXPENSE) missing.push('Salary & Wages Expense');
  const needsCash = recs.some(r => (r.paymentMethod || '').toUpperCase() === 'CASH');
  const needsBank = recs.some(r => (r.paymentMethod || '').toUpperCase() !== 'CASH');
  const cashAcc = m.SALARY_CASH || m.SALARY_BANK;
  if (needsBank && !m.SALARY_BANK) missing.push('Salary Payment Bank');
  if (needsCash && !cashAcc) missing.push('Salary Payment Cash');
  const totalDed = r2(recs.reduce((s, r) => s + (Number(r.deductions) || 0), 0));
  const heads: Record<DedHead, number> = { PF: 0, TAX: 0, LOAN: 0, ADVANCE: 0, OTHER: 0 };
  for (const r of recs) { const s = await splitDeductions(tenantId, r); for (const k of Object.keys(heads) as DedHead[]) heads[k] += s[k]; }
  for (const k of Object.keys(heads) as DedHead[]) heads[k] = r2(heads[k]);
  heads.OTHER = r2(totalDed - heads.PF - heads.TAX - heads.LOAN - heads.ADVANCE); // absorb rounding
  const headAcc = (h: DedHead) => m[HEAD_KEY[h]] || m.SALARY_DEDUCTIONS;
  for (const h of Object.keys(heads) as DedHead[]) if (heads[h] > 0 && !headAcc(h)) missing.push(HEAD_MISSING[h]);
  if (missing.length) return { ...empty, records: recs.length, reason: `Not posted to accounts: map ${missing.join(', ')} in Accounting > Account Mapping > Payroll & Salaries.` };

  let bank = 0, cash = 0;
  for (const r of recs) { const n = r2(r.netSalary); if ((r.paymentMethod || '').toUpperCase() === 'CASH') cash += n; else bank += n; }
  bank = r2(bank); cash = r2(cash);
  const net = r2(bank + cash), gross = r2(net + totalDed);
  if (gross <= 0) return { ...empty, records: recs.length, reason: 'Nothing to post (zero salary).' };

  const date = new Date();
  const lock = await checkPeriodLock(tenantId, date);
  if (lock.isLocked) return { ...empty, records: recs.length, reason: `Not posted: ${lock.reason}` };

  const periods = [...new Set(recs.map(r => `${String(r.month).padStart(2, '0')}/${r.year}`))].join(', ');
  const label = `Salary ${periods} (${recs.length} employee${recs.length > 1 ? 's' : ''})`;
  const lines: Array<{ accountId: string; debit: number; credit: number; narration: string }> = [
    { accountId: m.SALARY_EXPENSE, debit: gross, credit: 0, narration: `${label}: gross salary` },
  ];
  // Same account for several heads (fallback) is merged into one line.
  const dedLines = new Map<string, { amount: number; parts: string[] }>();
  for (const h of ['PF', 'TAX', 'LOAN', 'ADVANCE', 'OTHER'] as DedHead[]) {
    if (heads[h] <= 0) continue;
    const acc = headAcc(h)!; const e = dedLines.get(acc) ?? { amount: 0, parts: [] };
    e.amount = r2(e.amount + heads[h]); e.parts.push(HEAD_LABEL[h]); dedLines.set(acc, e);
  }
  for (const [accountId, e] of dedLines) lines.push({ accountId, debit: 0, credit: e.amount, narration: `${label}: ${e.parts.join(', ')} withheld` });
  if (bank > 0) lines.push({ accountId: m.SALARY_BANK, debit: 0, credit: bank, narration: `${label}: net pay by bank` });
  if (cash > 0) lines.push({ accountId: cashAcc!, debit: 0, credit: cash, narration: `${label}: net pay in cash` });

  return db.transaction(async (tx) => {
    const { voucherNumber } = await generateVoucherNumber({ tenantId, voucherType: 'JV', date, tx });
    const y = date.getFullYear();
    const [v] = await tx.insert(vouchers).values({
      tenantId, voucherNumber, voucherType: 'JV', voucherDate: date, fiscalYear: `${y}-${y + 1}`, periodNumber: date.getMonth() + 1,
      narration: `Payroll journal: ${label}`, totalAmount: gross, status: 'APPROVED', makerId, checkerId: 'payroll-auto', approverId: 'payroll-auto', syncStatus: 'PENDING',
    }).returning();
    await tx.insert(voucherLines).values(lines.map(l => ({ voucherId: v.id, ...l })));
    await tx.update(payroll).set({ journalVoucherId: v.id }).where(and(eq(payroll.tenantId, tenantId), inArray(payroll.id, recs.map(r => r.id)), isNull(payroll.journalVoucherId)));
    return { posted: true, voucherId: v.id, voucherNumber, records: recs.length, gross, net, deductions: totalDed };
  });
}
