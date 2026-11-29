import { handler, body, qp } from '@/lib/benefits/http';
import { listNotifications, markNotificationsRead } from '@/lib/benefits/loans';

export const dynamic = 'force-dynamic';

/** GET notifications (employeeId, loanId, unread=1). POST { ids: string[] | 'ALL' } mark as read (req 8). */
export const GET = handler(async (actor, req) =>
  (await listNotifications(actor.tenantId, { employeeId: qp(req, 'employeeId'), loanId: qp(req, 'loanId'), unreadOnly: qp(req, 'unread') === '1' }))
);
export const POST = handler(async (actor, req) => {
  const b = await body<{ ids: string[] | 'ALL' }>(req);
  return { updated: (await markNotificationsRead(actor.tenantId, b.ids === 'ALL' ? 'ALL' : Array.isArray(b.ids) ? b.ids : [])) };
});
