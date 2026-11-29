import { handler, body, qp } from '@/lib/benefits/http';
import { getPfSettings, savePfSettings, addPfTransaction, pfBalance, LoanError } from '@/lib/benefits/loans';
import { postContributions, assertWithdrawalAllowed } from '@/lib/benefits/pf';

export const dynamic = 'force-dynamic';

/** GET PF settings (and a member balance when ?employeeId=). PUT settings (admin). */
export const GET = handler(async (actor, req) => {
  const emp = qp(req, 'employeeId');
  return { settings: (await getPfSettings(actor.tenantId)), ...(emp ? { employeeId: emp, balance: (await pfBalance(actor.tenantId, emp)) } : {}) };
});
export const PUT = handler(async (actor, req) => (await savePfSettings(actor, await body(req))));

/**
 * POST { action: 'post-contributions', period: 'YYYY-MM' }  monthly employee + employer contributions
 * POST { action: 'transaction', employeeId, type, amount, reference }  opening balance / interest / withdrawal
 */
export const POST = handler(async (actor, req) => {
  const b = await body<Record<string, unknown>>(req);
  // Contributions follow the CPF rule in force (falls back to these PF settings when no rule is configured).
  if (b.action === 'post-contributions') return (await postContributions(actor, String(b.period ?? '')));
  if (b.action === 'transaction') {
    if (String(b.type ?? '').toUpperCase() === 'WITHDRAWAL') (await assertWithdrawalAllowed(actor.tenantId, String(b.employeeId ?? ''), Number(b.amount)));
    return (await addPfTransaction(actor, { employeeId: String(b.employeeId ?? ''), type: String(b.type ?? ''), amount: Number(b.amount), reference: b.reference ? String(b.reference) : undefined }));
  }
  throw new LoanError("action must be 'post-contributions' or 'transaction'.");
});
