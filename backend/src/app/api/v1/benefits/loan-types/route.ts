import { handler, body } from '@/lib/benefits/http';
import { listLoanTypes, saveLoanType } from '@/lib/benefits/loans';

export const dynamic = 'force-dynamic';

/** GET loan types (policies). POST create a loan type (admin). */
export const GET = handler(async actor => (await listLoanTypes(actor.tenantId)));
export const POST = handler(async (actor, req) => (await saveLoanType(actor, await body(req))));
