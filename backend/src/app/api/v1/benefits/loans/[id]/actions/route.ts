import { handler, body } from '@/lib/benefits/http';
import { approve, reject, disburse, repay, settle, reschedule, modifySchedule, cancel, LoanError, type ScheduleChange } from '@/lib/benefits/loans';

export const dynamic = 'force-dynamic';

/**
 * POST /benefits/loans/:id/actions { action, ... }
 *  approve { comment }                          req 2
 *  reject { reason }                            req 2
 *  disburse { mode, reference, date }
 *  repay { amount, method, reference }          req 5
 *  settle { method, reference }                 req 4 (early full settlement)
 *  reschedule { installments, firstDueDate, reason }   req 5
 *  modify-schedule { changes: [...], reason }   req 7
 *  cancel { reason }                            req 9
 */
export const POST = handler(async (actor, req, p) => {
  const b = await body<Record<string, unknown>>(req);
  const s = (k: string) => (b[k] === undefined || b[k] === null ? undefined : String(b[k]));
  switch (String(b.action ?? '').toLowerCase()) {
    case 'approve': return (await approve(actor, p.id, s('comment')));
    case 'reject': return (await reject(actor, p.id, s('reason') ?? ''));
    case 'disburse': return (await disburse(actor, p.id, s('mode') ?? 'BANK', s('reference'), s('date')));
    case 'repay': return (await repay(actor, p.id, Number(b.amount), s('method') ?? 'CASH', s('reference')));
    case 'settle': return (await settle(actor, p.id, s('method') ?? 'CASH', s('reference')));
    case 'reschedule': return (await reschedule(actor, p.id, Number(b.installments), s('firstDueDate'), s('reason')));
    case 'modify-schedule': return (await modifySchedule(actor, p.id, b.changes as ScheduleChange[], s('reason')));
    case 'cancel': return (await cancel(actor, p.id, s('reason') ?? ''));
    default: throw new LoanError('Unknown action. Use approve, reject, disburse, repay, settle, reschedule, modify-schedule or cancel.');
  }
});
