import { handler, body, qp } from '@/lib/benefits/http';
import { apply, listLoans, type ApplyInput } from '@/lib/benefits/loans';

export const dynamic = 'force-dynamic';

/** GET list loans (filters: status, employeeId, loanType, q). POST apply for a loan (req 1). */
export const GET = handler(async (actor, req) =>
  (await listLoans(actor.tenantId, { status: qp(req, 'status'), employeeId: qp(req, 'employeeId'), loanType: qp(req, 'loanType'), q: qp(req, 'q') }))
);

export const POST = handler(async (actor, req) => (await apply(actor, await body<ApplyInput>(req))));
