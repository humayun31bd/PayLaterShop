import { handler, body } from '@/lib/benefits/http';
import { evaluateApplication, type ApplyInput } from '@/lib/benefits/loans';

export const dynamic = 'force-dynamic';

/** POST preview: policy check + automatic calculation and schedule, without saving (req 1, 3, 11). */
export const POST = handler(async (actor, req) => {
  const ev = (await evaluateApplication(actor.tenantId, await body<ApplyInput>(req)));
  return {
    eligible: ev.eligible,
    violations: ev.violations,
    openLoanBlocked: ev.openLoanBlocked,
    basicSalary: ev.basicSalary,
    serviceMonths: ev.serviceMonths,
    pfAvailable: ev.pfAvailable,
    loanType: { id: ev.type.id, code: ev.type.code, name: ev.type.name, interestMethod: ev.type.interest_method, interestRate: ev.type.interest_rate, maxInstallments: ev.type.max_installments },
    calculation: ev.calc,
  };
});
