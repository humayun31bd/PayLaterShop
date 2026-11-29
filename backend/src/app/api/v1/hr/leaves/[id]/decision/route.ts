import { leaveHandler } from '@/lib/hr/leave-http';
import { decide, getWorkflowState, LeaveWorkflowError } from '@/lib/hr/leave-workflow';

export const dynamic = 'force-dynamic';

/** GET workflow progress for a leave request; POST { action: 'APPROVE'|'REJECT', comment } to decide the current step. */
export const GET = leaveHandler((actor, _req, p) => getWorkflowState(actor.tenantId, p.id, actor));
export const POST = leaveHandler(async (actor, req, p) => {
  const b = (await req.json().catch(() => ({}))) as { action?: string; comment?: string };
  const action = String(b.action || '').toUpperCase();
  if (action !== 'APPROVE' && action !== 'REJECT') throw new LeaveWorkflowError('action must be APPROVE or REJECT.');
  return decide(actor, p.id, action, b.comment ?? null);
});
