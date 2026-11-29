import { NextResponse } from 'next/server';
import { handler, qp } from '@/lib/benefits/http';
import { REPORTS, toCsv, type ReportFilters } from '@/lib/benefits/reports';
import { PF_REPORTS } from '@/lib/benefits/reports-pf';
import { LoanError } from '@/lib/benefits/loans';

export const dynamic = 'force-dynamic';

const ALL = { ...REPORTS, ...PF_REPORTS };

/**
 * GET /benefits/reports/:report?from&to&loanType&status&employeeId&department&loanId&period&fiscalYear&asOf&reason&format=csv
 * loan reports: approval-schedule | disbursement | employee-status | pf-status
 * CPF reports:  pf-slip | pf-monthly | pf-yearly | pf-gratuity
 */
export const GET = handler(async (actor, req, p) => {
  const fn = ALL[p.report];
  if (!fn) throw new LoanError(`Unknown report '${p.report}'. Use: ${Object.keys(ALL).join(', ')}.`, 404);
  const f: ReportFilters = {
    from: qp(req, 'from'), to: qp(req, 'to'), loanType: qp(req, 'loanType'), status: qp(req, 'status'),
    employeeId: qp(req, 'employeeId'), department: qp(req, 'department'), loanId: qp(req, 'loanId'),
    period: qp(req, 'period'), fiscalYear: qp(req, 'fiscalYear'), asOf: qp(req, 'asOf'), reason: qp(req, 'reason'),
  };
  const report = await fn(actor.tenantId, f);
  if (qp(req, 'format') === 'csv') {
    return new NextResponse(toCsv(report), {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${report.key}-${new Date().toISOString().slice(0, 10)}.csv"`,
        'Cache-Control': 'no-store',
      },
    });
  }
  return report;
});
