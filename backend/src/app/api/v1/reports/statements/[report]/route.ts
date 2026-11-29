import { handler, qp } from '@/lib/benefits/http';
import { LoanError } from '@/lib/benefits/loans';
import { filterOptions, generate, StatementError, type ReportKey } from '@/lib/accounting/financial-statements';

export const dynamic = 'force-dynamic';

/**
 * Financial statements: /api/v1/reports/statements/{report}
 *   options                         GET filter options (financial years, companies, branches, ledger accounts)
 *   cash-book | bank-book | ledger | general-ledger | treeview-ledger |
 *   receipts-payments | trial-balance | income-statement | balance-sheet
 *     GET ?financialYearId&mode=RANGE|AS_ON&from&to&companyIds=a,b&branchIds=x,y&accountId&accountIds=p,q (bank-book banks / general-ledger ledgers)&level=1..5 (trial-balance / income-statement / balance-sheet detail level)
 */
const list = (v: string | undefined) => (v ?? '').split(',').map(s => s.trim()).filter(Boolean);

export const GET = handler(async (actor, req, p) => {
  const report = String(([] as string[]).concat(p.report ?? [])[0] ?? '');
  try {
    if (report === 'options') return await filterOptions(actor.tenantId);
    const mode = (qp(req, 'mode') ?? 'RANGE').toUpperCase();
    return await generate({
      tenantId: actor.tenantId,
      financialYearId: qp(req, 'financialYearId') ?? '',
      mode: mode === 'AS_ON' ? 'AS_ON' : mode === 'RANGE' ? 'RANGE' : (mode as 'RANGE'),
      from: qp(req, 'from'),
      to: qp(req, 'to'),
      companyIds: list(qp(req, 'companyIds')),
      branchIds: list(qp(req, 'branchIds')),
      accountId: qp(req, 'accountId'),
      accountIds: list(qp(req, 'accountIds')),
      level: Number(qp(req, 'level')) || undefined,
    }, report as ReportKey);
  } catch (e) {
    if (e instanceof StatementError) throw new LoanError(e.message, e.status);
    throw e;
  }
});
