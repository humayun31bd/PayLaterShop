import { leaveHandler } from '@/lib/hr/leave-http';
import { LeaveWorkflowError } from '@/lib/hr/leave-workflow';
import { decideVoucher, getVoucherWorkflowState, submitForApproval } from '@/lib/accounting/voucher-workflow';

export const dynamic = 'force-dynamic';

/**
 * Voucher approval: /api/v1/accounting/journal-entries/{id}/workflow
 *   GET                                     approval levels, history, whether you can decide
 *   POST { action: SUBMIT | APPROVE | REJECT, comment }
 */
export const GET = leaveHandler((actor, _req, p) => getVoucherWorkflowState(actor.tenantId, p.id, actor));
export const POST = leaveHandler(async (actor, req, p) => {
  const b = (await req.json().catch(() => ({}))) as { action?: string; comment?: string };
  const action = String(b.action || '').toUpperCase();
  if (action === 'SUBMIT') return submitForApproval(actor, p.id);
  if (action === 'APPROVE' || action === 'REJECT') return decideVoucher(actor, p.id, action, b.comment ?? null);
  throw new LeaveWorkflowError('action must be SUBMIT, APPROVE or REJECT.');
});
