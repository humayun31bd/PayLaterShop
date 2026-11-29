import { handler, body } from '@/lib/benefits/http';
import { saveLoanType } from '@/lib/benefits/loans';

export const dynamic = 'force-dynamic';

/** PUT update a loan type (admin). Deactivate instead of delete so history stays intact. */
export const PUT = handler(async (actor, req, p) => (await saveLoanType(actor, await body(req), p.id)));
