import { handler, body, qp } from '@/lib/benefits/http';
import { LoanError } from '@/lib/benefits/loans';
import { listTrustees, saveTrustee, deleteTrustee, signatories, FUND_DOCS } from '@/lib/benefits/pf';
import {
  listPolicies, savePolicy, deletePolicy, policyAsOf, calculate, syncMembership, listMembers, enrollManual, updateMember, settleMember,
  modify, reverseModification, listModifications, listStatements, statementDetail, generateStatement, signStatement, publishStatement,
  renotify, deleteStatement, REASONS, type Reason,
} from '@/lib/benefits/gratuity';

export const dynamic = 'force-dynamic';

/**
 * Gratuity API: /api/v1/benefits/gratuity/{section}[/{id}]
 *  policies       GET list + policy in force | POST | PUT /{id} | DELETE /{id}           G1
 *  calculate      GET ?employeeId&asOf&reason                                          G1
 *  members        GET list | POST {action:'sync'} | POST enrol | PUT /{id} | POST /{id} {action:'settle'}   G4
 *  modifications  GET (?employeeId) | POST | POST /{id} {action:'reverse', reason}      G2
 *  statements     GET list | GET /{id} | POST {action: generate|sign|publish|notify} | DELETE /{id}   G3
 *  trustees       GET (?doc=) | POST | PUT /{id} | DELETE /{id}                        G5 (Gratuity Trustee Board)
 */
const sections = ['policies', 'calculate', 'members', 'modifications', 'statements', 'trustees'];

function section(p: Record<string, string | string[]>) {
  const parts = ([] as string[]).concat(p.path ?? []);
  const [name, id] = parts;
  if (!sections.includes(name)) throw new LoanError(`Unknown gratuity section '${name ?? ''}'. Use: ${sections.join(', ')}.`, 404);
  if (parts.length > 2) throw new LoanError('Not found.', 404);
  return { name, id };
}

const reasonOf = (r: unknown): Reason => {
  const v = String(r ?? 'TERMINATION').toUpperCase() as Reason;
  if (!REASONS.includes(v)) throw new LoanError(`reason must be one of ${REASONS.join(', ')}.`);
  return v;
};

export const GET = handler(async (actor, req, p) => {
  const { name, id } = section(p as Record<string, string>);
  const t = actor.tenantId;
  switch (name) {
    case 'policies': return { policies: (await listPolicies(t)), current: (await policyAsOf(t, qp(req, 'asOf'))), reasons: REASONS };
    case 'calculate': {
      const emp = qp(req, 'employeeId');
      if (!emp) throw new LoanError('employeeId is required.');
      return (await calculate(t, emp, qp(req, 'asOf'), reasonOf(qp(req, 'reason'))));
    }
    case 'members': return (await listMembers(t, qp(req, 'asOf')));
    case 'modifications': return (await listModifications(t, qp(req, 'employeeId')));
    case 'statements': return id ? (await statementDetail(t, id)) : (await listStatements(t));
    case 'trustees': return qp(req, 'doc') ? (await signatories(t, String(qp(req, 'doc')).toUpperCase(), qp(req, 'asOf'), 'GRATUITY')) : { trustees: (await listTrustees(t, 'GRATUITY')), documents: FUND_DOCS.GRATUITY };
    default: throw new LoanError('Not found.', 404);
  }
});

export const POST = handler(async (actor, req, p) => {
  const { name, id } = section(p as Record<string, string>);
  const b = await body<Record<string, unknown>>(req);
  switch (name) {
    case 'policies': return (await savePolicy(actor, b));
    case 'members': {
      if (b.action === 'sync') {
        if (!['TENANT_ADMIN', 'SUPERADMIN'].includes(String(actor.role))) throw new LoanError('Only a tenant administrator can do this.', 403, 'FORBIDDEN');
        return (await syncMembership(actor.tenantId, actor));
      }
      if (id) {
        if (b.action !== 'settle') throw new LoanError("Use { action: 'settle', exitDate, reason } to settle a member.");
        return (await settleMember(actor, id, { exitDate: b.exitDate as string | undefined, reason: String(reasonOf(b.reason)), note: b.note as string | undefined }));
      }
      return (await enrollManual(actor, { employeeId: String(b.employeeId ?? ''), joinDate: b.joinDate as string | undefined, nomineeName: b.nomineeName as string | undefined, nomineeRelation: b.nomineeRelation as string | undefined }));
    }
    case 'modifications':
      if (id) {
        if (b.action !== 'reverse') throw new LoanError("Use { action: 'reverse', reason } to reverse a modification.");
        return (await reverseModification(actor, id, String(b.reason ?? '')));
      }
      return (await modify(actor, { employeeId: String(b.employeeId ?? ''), kind: String(b.kind ?? ''), value: Number(b.value), reason: String(b.reason ?? ''), effectiveDate: b.effectiveDate as string | undefined }));
    case 'statements': {
      const action = String(b.action ?? '');
      if (action === 'generate') return (await generateStatement(actor, { fiscalYear: Number(b.fiscalYear), notes: b.notes as string | undefined }));
      const sid = id ?? String(b.id ?? '');
      if (!sid) throw new LoanError('Statement id is required.');
      if (action === 'sign') return (await signStatement(actor, sid, b.trusteeId ? String(b.trusteeId) : undefined, b.comment ? String(b.comment) : undefined));
      if (action === 'publish') return (await publishStatement(actor, sid));
      if (action === 'notify') return (await renotify(actor, sid));
      throw new LoanError('action must be generate, sign, publish or notify.');
    }
    case 'trustees': return (await saveTrustee(actor, { ...b, fund: 'GRATUITY' }));
    default: throw new LoanError('Method not allowed for this section.', 405);
  }
});

export const PUT = handler(async (actor, req, p) => {
  const { name, id } = section(p as Record<string, string>);
  const b = await body<Record<string, unknown>>(req);
  if (!id) throw new LoanError('An id is required.');
  if (name === 'policies') return (await savePolicy(actor, b, id));
  if (name === 'members') return (await updateMember(actor, id, b));
  if (name === 'trustees') return (await saveTrustee(actor, { ...b, fund: 'GRATUITY' }, id));
  throw new LoanError('Method not allowed for this section.', 405);
});

export const DELETE = handler(async (actor, _req, p) => {
  const { name, id } = section(p as Record<string, string>);
  if (!id) throw new LoanError('An id is required.');
  if (name === 'policies') return (await deletePolicy(actor, id));
  if (name === 'statements') return (await deleteStatement(actor, id));
  if (name === 'trustees') {
    const t = ((await listTrustees(actor.tenantId, 'GRATUITY')) as Array<{ id: string }>).find(x => x.id === id);
    if (!t) throw new LoanError('Gratuity trustee not found.', 404);
    return (await deleteTrustee(actor, id));
  }
  throw new LoanError('Method not allowed for this section.', 405);
});
