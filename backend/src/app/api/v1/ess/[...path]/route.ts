import { handler, body, qp } from '@/lib/benefits/http';
import { LoanError } from '@/lib/benefits/loans';
import * as ess from '@/lib/hr/ess';
import { LEAVE_TYPES } from '@/lib/hr/leave-balance';

export const dynamic = 'force-dynamic';

/**
 * Employee Self-Service: /api/v1/ess/{section}[/{id}]  (always the signed-in employee's own data)
 *  me              GET profile | PUT contact/personal details
 *  leaves          GET list | POST apply | DELETE /{id} withdraw pending
 *  leave-balances  GET (?year)
 *  notifications   GET (?unread=1) | POST { ids | 'ALL' } mark read
 *  payslips        GET list | GET /{id}
 *  benefits        GET provident fund + gratuity
 *  loans           GET list | GET /{id} | POST apply | POST /calculate preview
 *  loan-types      GET
 */
function route(p: Record<string, string | string[]>) {
  const parts = ([] as string[]).concat(p.path ?? []);
  if (parts.length > 2) throw new LoanError('Not found.', 404);
  return { name: parts[0] ?? '', id: parts[1] };
}

export const GET = handler(async (actor, req, p) => {
  const { name, id } = route(p);
  switch (name) {
    case 'me': return ess.profileView(await ess.me(actor));
    case 'leaves': return { leaves: await ess.myLeaves(actor), types: LEAVE_TYPES };
    case 'leave-balances': return ess.myLeaveBalances(actor, qp(req, 'year') ? Number(qp(req, 'year')) : undefined);
    case 'notifications': return ess.myNotifications(actor, qp(req, 'unread') === '1');
    case 'payslips': return id ? ess.myPayslip(actor, id) : ess.myPayslips(actor);
    case 'salary-slip': return ess.mySalarySlip(actor, Number(qp(req, 'year')) || undefined, Number(qp(req, 'month')) || undefined);
    case 'benefits': return ess.myBenefits(actor);
    case 'loans': return id ? ess.myLoan(actor, id) : ess.myLoans(actor);
    case 'loan-types': return ess.myLoanTypes(actor);
    default: throw new LoanError('Not found.', 404);
  }
});

export const POST = handler(async (actor, req, p) => {
  const { name, id } = route(p);
  const b = await body<Record<string, unknown>>(req);
  if (name === 'leaves' && !id) return ess.applyLeave(actor, b);
  if (name === 'notifications') return ess.markMyNotificationsRead(actor, b.ids === 'ALL' ? 'ALL' : Array.isArray(b.ids) ? b.ids.map(String) : []);
  if (name === 'loans' && id === 'calculate') return ess.previewLoan(actor, b);
  if (name === 'loans' && !id) return ess.applyMyLoan(actor, b);
  throw new LoanError('Not found.', 404);
});

export const PUT = handler(async (actor, req, p) => {
  const { name } = route(p);
  if (name !== 'me') throw new LoanError('Not found.', 404);
  return ess.updateProfile(actor, await body<Record<string, unknown>>(req));
});

export const DELETE = handler(async (actor, _req, p) => {
  const { name, id } = route(p);
  if (name === 'leaves' && id) return ess.cancelLeave(actor, id);
  throw new LoanError('Not found.', 404);
});
