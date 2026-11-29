import { handler, body } from '@/lib/benefits/http';
import { bulkApprove } from '@/lib/benefits/loans';

export const dynamic = 'force-dynamic';

/** POST { loanIds: string[], comment? } approve many loans at their current level (req 10). */
export const POST = handler(async (actor, req) => {
  const b = await body<{ loanIds: string[]; comment?: string }>(req);
  return (await bulkApprove(actor, b.loanIds, b.comment));
});
