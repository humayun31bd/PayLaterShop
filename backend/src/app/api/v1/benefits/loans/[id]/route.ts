import { handler } from '@/lib/benefits/http';
import { loanDetail } from '@/lib/benefits/loans';

export const dynamic = 'force-dynamic';

/** GET full loan detail: loan, type, employee, approval path, schedule, payments, event timeline. */
export const GET = handler(async (actor, _req, p) => (await loanDetail(actor.tenantId, p.id)));
