import { handler, body, qp } from '@/lib/benefits/http';
import { LoanError, addPfTransaction } from '@/lib/benefits/loans';
import { parseCsvRows } from '@/lib/benefits/csv';
import {
  listRules, saveRule, deleteRule, ruleAsOf, getGratuityRule, saveGratuityRule, computeGratuity,
  listMembers, enrollMember, updateMember, exitMember, balances, postContributions, postOpening, assertWithdrawalAllowed,
  listTrustees, saveTrustee, deleteTrustee, signatories,
  listDeclarations, declarationDetail, calculateProfit, uploadProfit, signDeclaration, postDeclaration, notifyYearly, deleteDeclaration,
  adjustBalance, modifyProfitLine, listAdjustments, fiscalYearRange, type ProfitUploadRow,
} from '@/lib/benefits/pf';

export const dynamic = 'force-dynamic';

/**
 * Contributory Provident Fund API: /api/v1/benefits/cpf/{section}[/{id}]
 *  rules          GET list + rule in force | POST create | PUT /{id} | DELETE /{id}
 *  gratuity       GET rule (+ ?employeeId= calculation) | PUT rule
 *  members        GET list with balances | POST enrol | PUT /{id} update | POST /{id} { action: 'exit' }
 *  contributions  POST { period }                         monthly contributions under the rule in force
 *  transactions   POST { employeeId, type, amount, component?, reference? }  opening / withdrawal / interest
 *  trustees       GET list (+ ?doc= signatories) | POST | PUT /{id} | DELETE /{id}
 *  profit         GET list | GET /{id} | POST { action: calculate|upload|sign|post|notify|modify, ... } | DELETE /{id}
 *  adjustments    GET (?employeeId=) | POST { employeeId, component, mode, amount, reason, date? }
 *  balance        GET ?employeeId=&asOf=
 */
const sections = ['rules', 'gratuity', 'members', 'contributions', 'transactions', 'trustees', 'profit', 'adjustments', 'balance'];

function section(p: Record<string, string | string[]>) {
  const parts = ([] as string[]).concat(p.path ?? []);
  const [name, id] = parts;
  if (!sections.includes(name)) throw new LoanError(`Unknown CPF section '${name ?? ''}'. Use: ${sections.join(', ')}.`, 404);
  if (parts.length > 2) throw new LoanError('Not found.', 404);
  return { name, id };
}

const PROFIT_MAP: Record<string, keyof ProfitUploadRow> = {
  employeeid: 'employeeId', employeeemail: 'employeeEmail', email: 'employeeEmail', employeecode: 'employeeCode', nationalid: 'employeeCode',
  memberno: 'memberNo', member: 'memberNo', profit: 'profit', totalprofit: 'profit', profitown: 'profitOwn', ownprofit: 'profitOwn',
  profitcompany: 'profitCompany', companyprofit: 'profitCompany', note: 'note', remarks: 'note',
};

export const GET = handler(async (actor, req, p) => {
  const { name, id } = section(p as Record<string, string>);
  const t = actor.tenantId;
  switch (name) {
    case 'rules': return { rules: (await listRules(t)), current: (await ruleAsOf(t, qp(req, 'asOf'))) };
    case 'gratuity': {
      const emp = qp(req, 'employeeId');
      const reason = qp(req, 'reason') === 'RESIGNATION' ? 'RESIGNATION' : 'TERMINATION';
      return { rule: (await getGratuityRule(t)), ...(emp ? { calculation: (await computeGratuity(t, emp, qp(req, 'asOf'), reason)) } : {}) };
    }
    case 'members': return (await listMembers(t));
    case 'trustees': return qp(req, 'doc') ? (await signatories(t, String(qp(req, 'doc')).toUpperCase(), qp(req, 'asOf'))) : (await listTrustees(t));
    case 'profit': {
      if (id) return (await declarationDetail(t, id));
      const y = qp(req, 'fiscalYear');
      return { declarations: (await listDeclarations(t)), ...(y && /^\d{4}$/.test(y) ? { range: (await fiscalYearRange(t, Number(y))) } : {}) };
    }
    case 'adjustments': return (await listAdjustments(t, qp(req, 'employeeId')));
    case 'balance': {
      const emp = qp(req, 'employeeId');
      if (!emp) throw new LoanError('employeeId is required.');
      return (await balances(t, emp, qp(req, 'asOf')));
    }
    default: throw new LoanError('Method not allowed for this section.', 405);
  }
});

export const POST = handler(async (actor, req, p) => {
  const { name, id } = section(p as Record<string, string>);
  const b = await body<Record<string, unknown>>(req);
  switch (name) {
    case 'rules': return (await saveRule(actor, b));
    case 'members':
      if (id) {
        if (b.action !== 'exit') throw new LoanError("Use { action: 'exit', exitDate, reason } to exit a member.");
        return (await exitMember(actor, id, b.exitDate ? String(b.exitDate) : undefined, b.reason ? String(b.reason) : undefined));
      }
      return (await enrollMember(actor, {
        employeeId: String(b.employeeId ?? ''), joinDate: b.joinDate ? String(b.joinDate) : undefined,
        employeeRate: b.employeeRate as number | null | undefined, nomineeName: b.nomineeName as string | undefined,
        nomineeRelation: b.nomineeRelation as string | undefined, force: b.force === true,
      }));
    case 'contributions': return (await postContributions(actor, String(b.period ?? '')));
    case 'transactions': {
      const type = String(b.type ?? '').toUpperCase();
      const employeeId = String(b.employeeId ?? '');
      if (type === 'OPENING') return (await postOpening(actor, { employeeId, component: String(b.component ?? 'OWN'), amount: Number(b.amount), date: b.date as string | undefined, reference: b.reference as string | undefined }));
      if (type === 'WITHDRAWAL') (await assertWithdrawalAllowed(actor.tenantId, employeeId, Number(b.amount)));
      return (await addPfTransaction(actor, { employeeId, type, amount: Number(b.amount), reference: b.reference ? String(b.reference) : undefined }));
    }
    case 'trustees': return (await saveTrustee(actor, { ...b, fund: 'PF' }));
    case 'adjustments':
      return (await adjustBalance(actor, {
        employeeId: String(b.employeeId ?? ''), component: String(b.component ?? ''), mode: b.mode ? String(b.mode) : 'ADJUST',
        amount: Number(b.amount), reason: String(b.reason ?? ''), date: b.date ? String(b.date) : undefined,
      }));
    case 'profit': {
      const action = String(b.action ?? '');
      if (action === 'calculate') return (await calculateProfit(actor, { fiscalYear: Number(b.fiscalYear), rate: b.rate as number | undefined, method: b.method as string | undefined, notes: b.notes as string | undefined }));
      if (action === 'upload') {
        const rows = Array.isArray(b.rows) ? (b.rows as ProfitUploadRow[]) : parseCsvRows<ProfitUploadRow>(String(b.csv ?? ''), PROFIT_MAP);
        return (await uploadProfit(actor, { fiscalYear: Number(b.fiscalYear), rows, dryRun: b.dryRun !== false, notes: b.notes as string | undefined }));
      }
      const declId = id ?? String(b.id ?? '');
      if (!declId) throw new LoanError('Declaration id is required.');
      if (action === 'sign') return (await signDeclaration(actor, declId, b.trusteeId ? String(b.trusteeId) : undefined, b.comment ? String(b.comment) : undefined));
      if (action === 'post') return (await postDeclaration(actor, declId));
      if (action === 'notify') return (await notifyYearly(actor, declId));
      if (action === 'modify') {
        return (await modifyProfitLine(actor, declId, {
          employeeId: String(b.employeeId ?? ''), profit: b.profit as number | undefined,
          profitOwn: b.profitOwn as number | undefined, profitCompany: b.profitCompany as number | undefined, reason: String(b.reason ?? ''),
        }));
      }
      throw new LoanError("action must be calculate, upload, sign, post, notify or modify.");
    }
    default: throw new LoanError('Method not allowed for this section.', 405);
  }
});

export const PUT = handler(async (actor, req, p) => {
  const { name, id } = section(p as Record<string, string>);
  const b = await body<Record<string, unknown>>(req);
  if (name === 'gratuity') return (await saveGratuityRule(actor, b));
  if (!id) throw new LoanError('An id is required.');
  if (name === 'rules') return (await saveRule(actor, b, id));
  if (name === 'trustees') return (await saveTrustee(actor, { ...b, fund: 'PF' }, id));
  if (name === 'members') return (await updateMember(actor, id, b));
  throw new LoanError('Method not allowed for this section.', 405);
});

export const DELETE = handler(async (actor, _req, p) => {
  const { name, id } = section(p as Record<string, string>);
  if (!id) throw new LoanError('An id is required.');
  if (name === 'rules') return (await deleteRule(actor, id));
  if (name === 'trustees') {
    if (!((await listTrustees(actor.tenantId, 'PF')) as Array<{ id: string }>).some(x => x.id === id)) throw new LoanError('Trustee not found.', 404);
    return (await deleteTrustee(actor, id));
  }
  if (name === 'profit') return (await deleteDeclaration(actor, id));
  throw new LoanError('Method not allowed for this section.', 405);
});
