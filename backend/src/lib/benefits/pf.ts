import { forEachSeq, mapSeq } from '@/lib/db/async-array';
/**
 * Contributory Provident Fund (CPF) on top of the Staff Benefits PF ledger (benefit_pf_transactions).
 *
 * Requirement map (see docs/contributory-provident-fund.md):
 *  1 PF rules            contribution rules: eligibility, auto-enrolment, basis, employee/employer rates, voluntary range, caps
 *  2 Policy rules        fund rules: profit method, fiscal year, vesting + forfeiture, withdrawal limit, signatures; gratuity rules
 *  3 Trustee board       trustees + signatories (order, documents they sign, validity), sign profit declarations
 *  4 Profit upload       employee-wise profit CSV (dry-run + commit) or calculated distribution, as a DRAFT declaration
 *  5 Modify              adjust/set PF balance components and modify profit lines, always with reason + audit trail
 *  6 Yearly notification profit + PF balance notification (in-app + email) when a declaration is posted, re-sendable
 *  7-10 Reports          see reports-pf.ts
 *
 * Fund components: OWN (employee), COMPANY (employer), PROFIT_OWN, PROFIT_COMPANY. PF loans are tracked as LOAN movements
 * and reduce the available balance, exactly like pfBalance() used by PF loan eligibility.
 */
import { randomUUID } from 'crypto';
import { rawDb } from '@/lib/db';
import { round2 } from './calc';
import {
  LoanError, type Actor, tx, nowIso, today, requireAdmin, getEmployee, serviceMonths, escapeHtml, queueEmail,
  getPfSettings, type EmployeeRow,
} from './loans';

const db = () => rawDb;
const isDate = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
const isPeriod = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
const monthEnd = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10); // m = 1..12
const dayBefore = (d: string) => new Date(Date.parse(d) - 86400000).toISOString().slice(0, 10);

export const COMPONENTS = ['OWN', 'COMPANY', 'PROFIT_OWN', 'PROFIT_COMPANY'] as const;
export type Component = (typeof COMPONENTS)[number];
const CREDIT = new Set(['OPENING', 'EMPLOYEE_CONTRIBUTION', 'EMPLOYER_CONTRIBUTION', 'INTEREST', 'LOAN_REPAID', 'PROFIT', 'ADJUSTMENT_CREDIT']);
const DEBIT = new Set(['WITHDRAWAL', 'LOAN_DISBURSED', 'ADJUSTMENT_DEBIT', 'FORFEITURE']);

/** SQL expression giving the fund component of a ledger row (legacy rows have no component). */
const COMP_SQL = `COALESCE(component, CASE type WHEN 'EMPLOYEE_CONTRIBUTION' THEN 'OWN' WHEN 'EMPLOYER_CONTRIBUTION' THEN 'COMPANY'
  WHEN 'INTEREST' THEN 'PROFIT_OWN' WHEN 'LOAN_DISBURSED' THEN 'LOAN' WHEN 'LOAN_REPAID' THEN 'LOAN' ELSE 'OWN' END)`;

/* ================================================================ rules (1, 2) */

export interface PfRule {
  id: string; tenant_id: string; effective_from: string; eligibility_months: number; auto_enroll: number;
  contribution_basis: 'BASIC' | 'GROSS'; employee_rate: number; employer_rate: number; min_employee_rate: number;
  max_employee_rate: number; employer_matches_voluntary: number; max_monthly_contribution: number;
  profit_method: 'AVERAGE_BALANCE' | 'CLOSING_BALANCE' | 'OPENING_BALANCE'; default_profit_rate: number;
  fiscal_year_start_month: number; vesting: string; forfeiture_to: 'FUND' | 'COMPANY'; withdrawal_max_percent: number;
  loan_max_percent: number; min_signatures: number; notes: string | null; updated_by: string | null;
  created_at: string; updated_at: string; synthesized?: boolean;
}

export interface VestingStep { years: number; percent: number }

export async function listRules(tenantId: string): Promise<PfRule[]> {
  return (await db().prepare('SELECT * FROM benefit_pf_rules WHERE tenant_id = ? ORDER BY effective_from DESC, created_at DESC').all(tenantId)) as PfRule[];
}

/** Rule in force on a date. Without any configured rule, the legacy PF settings apply (all active staff, basic salary). */
export async function ruleAsOf(tenantId: string, date = today()): Promise<PfRule> {
  const r = (await db().prepare('SELECT * FROM benefit_pf_rules WHERE tenant_id = ? AND effective_from <= ? ORDER BY effective_from DESC, created_at DESC LIMIT 1')
    .get(tenantId, date)) as PfRule | undefined;
  if (r) return r;
  const s = (await getPfSettings(tenantId)) as { employee_rate: number; employer_rate: number; interest_rate: number };
  return {
    id: '', tenant_id: tenantId, effective_from: '1900-01-01', eligibility_months: 0, auto_enroll: 1, contribution_basis: 'BASIC',
    employee_rate: Number(s.employee_rate), employer_rate: Number(s.employer_rate), min_employee_rate: 0, max_employee_rate: 0,
    employer_matches_voluntary: 0, max_monthly_contribution: 0, profit_method: 'AVERAGE_BALANCE', default_profit_rate: Number(s.interest_rate) || 0,
    fiscal_year_start_month: 1, vesting: '[{"years":0,"percent":100}]', forfeiture_to: 'FUND', withdrawal_max_percent: 0, loan_max_percent: 80,
    min_signatures: 0, notes: 'Legacy PF settings (no CPF rule configured yet)', updated_by: null, created_at: '', updated_at: '', synthesized: true,
  };
}

export function parseVesting(json: string): VestingStep[] {
  try {
    const v = JSON.parse(json) as VestingStep[];
    return Array.isArray(v) ? v.map(s => ({ years: Number(s.years), percent: Number(s.percent) })).sort((a, b) => a.years - b.years) : [];
  } catch { return []; }
}

/** Vested % of the company share after `years` of service. */
export function vestedPercent(rule: PfRule, years: number): number {
  let pct = 0;
  for (const s of parseVesting(rule.vesting)) if (years + 1e-9 >= s.years) pct = s.percent;
  return pct;
}

export async function saveRule(actor: Actor, input: Record<string, unknown>, id?: string): Promise<PfRule> {
  requireAdmin(actor);
  const num = (k: string, d: number, min = 0, max = 100) => {
    const v = input[k] === undefined || input[k] === null || input[k] === '' ? d : Number(input[k]);
    if (!Number.isFinite(v) || v < min || v > max) throw new LoanError(`'${k}' must be between ${min} and ${max}.`);
    return v;
  };
  const pick = <T extends string>(k: string, allowed: readonly T[], d: T): T => {
    const v = String(input[k] ?? d).toUpperCase() as T;
    if (!allowed.includes(v)) throw new LoanError(`'${k}' must be one of ${allowed.join(', ')}.`);
    return v;
  };
  const effective = String(input.effective_from ?? today());
  if (!isDate(effective)) throw new LoanError('effective_from must be a valid date (YYYY-MM-DD).');
  const steps = typeof input.vesting === 'string' ? parseVesting(input.vesting) : Array.isArray(input.vesting) ? (input.vesting as VestingStep[]).map(s => ({ years: Number(s.years), percent: Number(s.percent) })) : parseVesting('[{"years":0,"percent":0},{"years":3,"percent":50},{"years":5,"percent":100}]');
  if (!steps.length) throw new LoanError('Vesting schedule needs at least one step.');
  steps.sort((a, b) => a.years - b.years);
  steps.forEach((s, i) => {
    if (!Number.isFinite(s.years) || s.years < 0 || !Number.isFinite(s.percent) || s.percent < 0 || s.percent > 100) throw new LoanError('Vesting steps need years >= 0 and percent 0-100.');
    if (i && s.percent < steps[i - 1].percent) throw new LoanError('Vesting percent cannot decrease with more years of service.');
    if (i && s.years === steps[i - 1].years) throw new LoanError('Vesting steps must have different years.');
  });
  const row = {
    tenant_id: actor.tenantId, effective_from: effective,
    eligibility_months: Math.floor(num('eligibility_months', 0, 0, 600)),
    auto_enroll: input.auto_enroll === false || input.auto_enroll === 0 ? 0 : 1,
    contribution_basis: pick('contribution_basis', ['BASIC', 'GROSS'] as const, 'BASIC'),
    employee_rate: num('employee_rate', 10), employer_rate: num('employer_rate', 10),
    min_employee_rate: num('min_employee_rate', 0), max_employee_rate: num('max_employee_rate', 0),
    employer_matches_voluntary: input.employer_matches_voluntary ? 1 : 0,
    max_monthly_contribution: num('max_monthly_contribution', 0, 0, 1e9),
    profit_method: pick('profit_method', ['AVERAGE_BALANCE', 'CLOSING_BALANCE', 'OPENING_BALANCE'] as const, 'AVERAGE_BALANCE'),
    default_profit_rate: num('default_profit_rate', 0),
    fiscal_year_start_month: Math.floor(num('fiscal_year_start_month', 1, 1, 12)),
    vesting: JSON.stringify(steps),
    forfeiture_to: pick('forfeiture_to', ['FUND', 'COMPANY'] as const, 'FUND'),
    withdrawal_max_percent: num('withdrawal_max_percent', 0), loan_max_percent: num('loan_max_percent', 80),
    min_signatures: Math.floor(num('min_signatures', 2, 0, 20)), // 0 = profit can be posted without board signatures
    notes: input.notes ? String(input.notes).slice(0, 2000) : null, updated_by: actor.email ?? actor.userId ?? null, now: nowIso(),
  };
  if (row.max_employee_rate && row.max_employee_rate < row.min_employee_rate) throw new LoanError('Maximum voluntary rate must be at least the minimum rate.');
  if (row.max_employee_rate && (row.employee_rate < row.min_employee_rate || row.employee_rate > row.max_employee_rate)) {
    throw new LoanError('Standard employee rate must lie inside the voluntary min-max range.');
  }
  if (id) {
    const res = (await db().prepare(`UPDATE benefit_pf_rules SET effective_from=@effective_from, eligibility_months=@eligibility_months, auto_enroll=@auto_enroll,
      contribution_basis=@contribution_basis, employee_rate=@employee_rate, employer_rate=@employer_rate, min_employee_rate=@min_employee_rate,
      max_employee_rate=@max_employee_rate, employer_matches_voluntary=@employer_matches_voluntary, max_monthly_contribution=@max_monthly_contribution,
      profit_method=@profit_method, default_profit_rate=@default_profit_rate, fiscal_year_start_month=@fiscal_year_start_month, vesting=@vesting,
      forfeiture_to=@forfeiture_to, withdrawal_max_percent=@withdrawal_max_percent, loan_max_percent=@loan_max_percent, min_signatures=@min_signatures,
      notes=@notes, updated_by=@updated_by, updated_at=@now WHERE id=@id AND tenant_id=@tenant_id`).run({ ...row, id }));
    if (!res.changes) throw new LoanError('PF rule not found.', 404);
    return (await db().prepare('SELECT * FROM benefit_pf_rules WHERE id = ?').get(id)) as PfRule;
  }
  const dup = (await db().prepare('SELECT id FROM benefit_pf_rules WHERE tenant_id = ? AND effective_from = ?').get(actor.tenantId, effective));
  if (dup) throw new LoanError(`A PF rule effective ${effective} already exists. Edit it instead.`, 409);
  const newId = randomUUID();
  (await db().prepare(`INSERT INTO benefit_pf_rules (id, tenant_id, effective_from, eligibility_months, auto_enroll, contribution_basis, employee_rate, employer_rate,
    min_employee_rate, max_employee_rate, employer_matches_voluntary, max_monthly_contribution, profit_method, default_profit_rate, fiscal_year_start_month,
    vesting, forfeiture_to, withdrawal_max_percent, loan_max_percent, min_signatures, notes, updated_by, created_at, updated_at)
    VALUES (@id,@tenant_id,@effective_from,@eligibility_months,@auto_enroll,@contribution_basis,@employee_rate,@employer_rate,@min_employee_rate,
    @max_employee_rate,@employer_matches_voluntary,@max_monthly_contribution,@profit_method,@default_profit_rate,@fiscal_year_start_month,@vesting,
    @forfeiture_to,@withdrawal_max_percent,@loan_max_percent,@min_signatures,@notes,@updated_by,@now,@now)`).run({ ...row, id: newId }));
  return (await db().prepare('SELECT * FROM benefit_pf_rules WHERE id = ?').get(newId)) as PfRule;
}

export async function deleteRule(actor: Actor, id: string) {
  requireAdmin(actor);
  const res = (await db().prepare('DELETE FROM benefit_pf_rules WHERE id = ? AND tenant_id = ?').run(id, actor.tenantId));
  if (!res.changes) throw new LoanError('PF rule not found.', 404);
  return { deleted: true };
}

/* ------------------------------------------------------------- gratuity rules */

export interface GratuityRule { method: 'SAUDI_EOSB' | 'MONTHS_PER_YEAR'; basis: 'BASIC' | 'GROSS'; months_per_year: number; min_service_years: number; max_months: number; partial_year: 'COMPLETED' | 'PRORATA' | 'ROUND_6M' }

export async function getGratuityRule(tenantId: string): Promise<GratuityRule> {
  const r = (await db().prepare('SELECT * FROM benefit_gratuity_rules WHERE tenant_id = ?').get(tenantId)) as GratuityRule | undefined;
  return r ?? { method: 'SAUDI_EOSB', basis: 'BASIC', months_per_year: 1, min_service_years: 0, max_months: 0, partial_year: 'PRORATA' };
}

export async function saveGratuityRule(actor: Actor, input: Record<string, unknown>): Promise<GratuityRule> {
  requireAdmin(actor);
  const method = String(input.method ?? 'SAUDI_EOSB').toUpperCase();
  const basis = String(input.basis ?? 'BASIC').toUpperCase();
  const partial = String(input.partial_year ?? 'PRORATA').toUpperCase();
  if (!['SAUDI_EOSB', 'MONTHS_PER_YEAR'].includes(method)) throw new LoanError('method must be SAUDI_EOSB or MONTHS_PER_YEAR.');
  if (!['BASIC', 'GROSS'].includes(basis)) throw new LoanError('basis must be BASIC or GROSS.');
  if (!['COMPLETED', 'PRORATA', 'ROUND_6M'].includes(partial)) throw new LoanError('partial_year must be COMPLETED, PRORATA or ROUND_6M.');
  const n = (k: string, d: number, max: number) => {
    const v = Number(input[k] ?? d);
    if (!Number.isFinite(v) || v < 0 || v > max) throw new LoanError(`'${k}' must be between 0 and ${max}.`);
    return v;
  };
  (await db().prepare(`INSERT INTO benefit_gratuity_rules (tenant_id, method, basis, months_per_year, min_service_years, max_months, partial_year, updated_at)
    VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(tenant_id) DO UPDATE SET method=excluded.method, basis=excluded.basis, months_per_year=excluded.months_per_year,
    min_service_years=excluded.min_service_years, max_months=excluded.max_months, partial_year=excluded.partial_year, updated_at=excluded.updated_at`)
    .run(actor.tenantId, method, basis, n('months_per_year', 1, 12), n('min_service_years', 0, 50), n('max_months', 0, 1200), partial, nowIso()));
  return (await getGratuityRule(actor.tenantId));
}

interface EmpPay extends EmployeeRow { housing_allowance: number | null; transport_allowance: number | null; other_allowance: number | null; national_id: string | null }

async function empPay(tenantId: string, employeeId: string): Promise<EmpPay> {
  (await getEmployee(tenantId, employeeId));
  return (await db().prepare(`SELECT id, first_name, last_name, email, basic_salary, joining_date, status, department_name, designation_name,
    housing_allowance, transport_allowance, other_allowance, national_id FROM employees WHERE tenant_id = ? AND id = ?`).get(tenantId, employeeId)) as EmpPay;
}

const wageOf = (e: EmpPay, basis: 'BASIC' | 'GROSS') => round2((Number(e.basic_salary) || 0) + (basis === 'GROSS'
  ? (Number(e.housing_allowance) || 0) + (Number(e.transport_allowance) || 0) + (Number(e.other_allowance) || 0) : 0));

export function serviceYears(e: EmployeeRow, asOf: string): number {
  if (!e.joining_date) return 0;
  const ms = e.joining_date > 1e12 ? e.joining_date : e.joining_date * 1000;
  return Math.max(0, (Date.parse(asOf) - ms) / (365.25 * 86400000));
}

/** Gratuity / end-of-service benefit as of a date under the tenant gratuity rule. */
export async function computeGratuity(tenantId: string, employeeId: string, asOf = today(), reason: 'TERMINATION' | 'RESIGNATION' = 'TERMINATION') {
  const rule = (await getGratuityRule(tenantId));
  const e = (await empPay(tenantId, employeeId));
  const wage = wageOf(e, rule.basis);
  const exact = serviceYears(e, asOf);
  const years = rule.partial_year === 'COMPLETED' ? Math.floor(exact) : rule.partial_year === 'ROUND_6M' ? Math.floor(exact) + (exact % 1 >= 0.5 ? 1 : 0) : exact;
  let amount = 0;
  if (exact + 1e-9 >= rule.min_service_years) {
    if (rule.method === 'SAUDI_EOSB') {
      amount = years <= 5 ? years * wage / 2 : 5 * wage / 2 + (years - 5) * wage;
      if (reason === 'RESIGNATION') amount = exact < 2 ? 0 : exact < 5 ? amount / 3 : exact < 10 ? amount * 2 / 3 : amount;
    } else {
      amount = years * rule.months_per_year * wage;
    }
    if (rule.max_months > 0) amount = Math.min(amount, rule.max_months * wage);
  }
  return { method: rule.method, basis: rule.basis, wage, serviceYears: round2(exact), countedYears: round2(years), reason, amount: round2(amount) };
}

/* =================================================================== members */

export async function memberOf(tenantId: string, employeeId: string) {
  return (await db().prepare('SELECT * FROM benefit_pf_members WHERE tenant_id = ? AND employee_id = ?').get(tenantId, employeeId)) as
    { id: string; member_no: string; join_date: string; employee_rate: number | null; status: string; nominee_name: string | null; nominee_relation: string | null; exit_date: string | null } | undefined;
}

async function nextMemberNo(tenantId: string) {
  const r = (await db().prepare(`SELECT member_no FROM benefit_pf_members WHERE tenant_id = ? ORDER BY member_no DESC LIMIT 1`).get(tenantId)) as { member_no: string } | undefined;
  const n = r ? parseInt(r.member_no.replace(/\D/g, ''), 10) + 1 : 1;
  return `PF-${String(n).padStart(5, '0')}`;
}

async function insertMember(tenantId: string, employeeId: string, joinDate: string, rate: number | null = null) {
  const id = randomUUID();
  (await db().prepare(`INSERT INTO benefit_pf_members (id, tenant_id, employee_id, member_no, join_date, employee_rate, status, created_at, updated_at)
    VALUES (?,?,?,?,?,?, 'ACTIVE', ?, ?)`).run(id, tenantId, employeeId, (await nextMemberNo(tenantId)), joinDate, rate, nowIso(), nowIso()));
  return id;
}

export async function enrollMember(actor: Actor, input: { employeeId: string; joinDate?: string; employeeRate?: number | null; nomineeName?: string; nomineeRelation?: string; force?: boolean }) {
  requireAdmin(actor);
  const emp = (await getEmployee(actor.tenantId, input.employeeId));
  if (emp.status !== 'ACTIVE') throw new LoanError('Only active employees can join the PF.', 409);
  if ((await memberOf(actor.tenantId, emp.id))) throw new LoanError('Employee is already a PF member.', 409);
  const join = input.joinDate && isDate(input.joinDate) ? input.joinDate : today();
  const rule = (await ruleAsOf(actor.tenantId, join));
  const svc = serviceMonths(emp, new Date(join));
  if (!input.force && svc < rule.eligibility_months) throw new LoanError(`Not yet eligible: PF rules require ${rule.eligibility_months} months of service (employee has ${svc}).`, 422, 'PF_NOT_ELIGIBLE');
  const rate = input.employeeRate === undefined || input.employeeRate === null || (input.employeeRate as unknown) === '' ? null : Number(input.employeeRate);
  if (rate !== null) assertVoluntaryRate(rule, rate);
  return (await tx(async () => {
    const id = (await insertMember(actor.tenantId, emp.id, join, rate));
    (await db().prepare('UPDATE benefit_pf_members SET nominee_name = ?, nominee_relation = ? WHERE id = ?').run(input.nomineeName ?? null, input.nomineeRelation ?? null, id));
    return (await db().prepare('SELECT * FROM benefit_pf_members WHERE id = ?').get(id));
  }));
}

function assertVoluntaryRate(rule: PfRule, rate: number) {
  if (!Number.isFinite(rate) || rate < 0 || rate > 100) throw new LoanError('Employee rate must be between 0 and 100.');
  if (!rule.max_employee_rate) {
    if (rate !== rule.employee_rate) throw new LoanError(`PF rules do not allow voluntary rates; the employee rate is fixed at ${rule.employee_rate}%.`);
    return;
  }
  if (rate < rule.min_employee_rate || rate > rule.max_employee_rate) throw new LoanError(`Employee rate must be between ${rule.min_employee_rate}% and ${rule.max_employee_rate}% under the PF rules.`);
}

export async function updateMember(actor: Actor, memberId: string, input: Record<string, unknown>) {
  requireAdmin(actor);
  const m = (await db().prepare('SELECT * FROM benefit_pf_members WHERE tenant_id = ? AND id = ?').get(actor.tenantId, memberId)) as { id: string; status: string } | undefined;
  if (!m) throw new LoanError('PF member not found.', 404);
  if (m.status === 'EXITED') throw new LoanError('Member has exited the fund.', 409);
  const sets: string[] = []; const args: unknown[] = [];
  if ('employee_rate' in input) {
    const v = input.employee_rate === null || input.employee_rate === '' ? null : Number(input.employee_rate);
    if (v !== null) assertVoluntaryRate((await ruleAsOf(actor.tenantId)), v);
    sets.push('employee_rate = ?'); args.push(v);
  }
  if ('status' in input) {
    const s = String(input.status).toUpperCase();
    if (!['ACTIVE', 'SUSPENDED'].includes(s)) throw new LoanError("status must be ACTIVE or SUSPENDED (use the exit action to leave the fund).");
    sets.push('status = ?'); args.push(s);
  }
  for (const k of ['nominee_name', 'nominee_relation']) if (k in input) { sets.push(`${k} = ?`); args.push(input[k] ? String(input[k]).slice(0, 200) : null); }
  if (!sets.length) throw new LoanError('Nothing to update.');
  (await db().prepare(`UPDATE benefit_pf_members SET ${sets.join(', ')}, updated_at = ? WHERE id = ?`).run(...args, nowIso(), m.id));
  return (await db().prepare('SELECT * FROM benefit_pf_members WHERE id = ?').get(m.id));
}

/** Member leaves the fund: unvested company share (+ its profit) is forfeited per the vesting rule. */
export async function exitMember(actor: Actor, memberId: string, exitDate?: string, reason?: string) {
  requireAdmin(actor);
  const date = exitDate && isDate(exitDate) ? exitDate : today();
  return (await tx(async () => {
    const m = (await db().prepare('SELECT * FROM benefit_pf_members WHERE tenant_id = ? AND id = ?').get(actor.tenantId, memberId)) as { id: string; employee_id: string; status: string } | undefined;
    if (!m) throw new LoanError('PF member not found.', 404);
    if (m.status === 'EXITED') throw new LoanError('Member has already exited.', 409);
    const b = (await balances(actor.tenantId, m.employee_id, date));
    if (b.loanOutstanding > 0.004) throw new LoanError(`Settle the PF loan first (outstanding ${b.loanOutstanding}).`, 409);
    const rule = (await ruleAsOf(actor.tenantId, date));
    const years = serviceYears((await getEmployee(actor.tenantId, m.employee_id)), date);
    const pct = vestedPercent(rule, years);
    const forfeitCompany = round2(b.COMPANY * (100 - pct) / 100);
    const forfeitProfit = round2(b.PROFIT_COMPANY * (100 - pct) / 100);
    const ref = `Exit: ${pct}% vested after ${round2(years)} years${reason ? ` (${reason})` : ''}`;
    if (forfeitCompany > 0) (await ledger(actor.tenantId, m.employee_id, 'FORFEITURE', 'COMPANY', forfeitCompany, date, ref, null, rule.forfeiture_to));
    if (forfeitProfit > 0) (await ledger(actor.tenantId, m.employee_id, 'FORFEITURE', 'PROFIT_COMPANY', forfeitProfit, date, ref, null, rule.forfeiture_to));
    (await db().prepare(`UPDATE benefit_pf_members SET status = 'EXITED', exit_date = ?, updated_at = ? WHERE id = ?`).run(date, nowIso(), m.id));
    const after = (await balances(actor.tenantId, m.employee_id, date));
    return { vestedPercent: pct, serviceYears: round2(years), forfeited: round2(forfeitCompany + forfeitProfit), forfeitedTo: rule.forfeiture_to, payable: after.available };
  }));
}

/* ================================================================== ledger */

async function ledger(tenantId: string, employeeId: string, type: string, component: Component | 'LOAN', amount: number, date: string, reference: string | null, declarationId: string | null = null, note: string | null = null, period: string | null = null) {
  (await db().prepare(`INSERT INTO benefit_pf_transactions (id, tenant_id, employee_id, txn_date, period, type, amount, loan_id, reference, created_at, component, declaration_id, note)
    VALUES (?,?,?,?,?,?,?,NULL,?,?,?,?,?)`).run(randomUUID(), tenantId, employeeId, date, period, type, round2(amount), reference, nowIso(), component, declarationId, note));
}

export interface Balances { OWN: number; COMPANY: number; PROFIT_OWN: number; PROFIT_COMPANY: number; total: number; loanOutstanding: number; available: number }

/** Component balances of one member up to and including `asOf`. */
export async function balances(tenantId: string, employeeId: string, asOf?: string): Promise<Balances> {
  const rows = (await db().prepare(`SELECT ${COMP_SQL} comp, type, SUM(amount) s FROM benefit_pf_transactions
    WHERE tenant_id = ? AND employee_id = ? ${asOf ? 'AND txn_date <= ?' : ''} GROUP BY comp, type`).all(...[tenantId, employeeId, ...(asOf ? [asOf] : [])])) as { comp: string; type: string; s: number }[];
  return foldBalances(rows);
}

function foldBalances(rows: { comp: string; type: string; s: number }[]): Balances {
  const b = { OWN: 0, COMPANY: 0, PROFIT_OWN: 0, PROFIT_COMPANY: 0, total: 0, loanOutstanding: 0, available: 0 };
  for (const r of rows) {
    const sign = CREDIT.has(r.type) ? 1 : DEBIT.has(r.type) ? -1 : 0;
    if (r.comp === 'LOAN') b.loanOutstanding -= sign * r.s;
    else if (r.comp in b) (b as Record<string, number>)[r.comp] += sign * r.s;
  }
  for (const k of COMPONENTS) b[k] = round2(b[k]);
  b.total = round2(b.OWN + b.COMPANY + b.PROFIT_OWN + b.PROFIT_COMPANY);
  b.loanOutstanding = round2(Math.max(0, b.loanOutstanding));
  b.available = round2(b.total - b.loanOutstanding);
  return b;
}

/** All members (or ledger holders) with live balances. */
export async function listMembers(tenantId: string) {
  const rows = (await db().prepare(`SELECT e.id employee_id, TRIM(COALESCE(e.first_name,'') || ' ' || COALESCE(e.last_name,'')) employee, e.department_name department,
      e.designation_name designation, e.basic_salary, e.joining_date, e.status employee_status, m.id member_id, m.member_no, m.join_date, m.employee_rate,
      m.status member_status, m.nominee_name, m.nominee_relation, m.exit_date
    FROM employees e LEFT JOIN benefit_pf_members m ON m.employee_id = e.id AND m.tenant_id = e.tenant_id
    WHERE e.tenant_id = ? AND (m.id IS NOT NULL OR e.status = 'ACTIVE' OR EXISTS (SELECT 1 FROM benefit_pf_transactions t WHERE t.tenant_id = e.tenant_id AND t.employee_id = e.id))
    ORDER BY employee`).all(tenantId)) as Array<Record<string, unknown> & { employee_id: string; joining_date: number | null }>;
  const rule = (await ruleAsOf(tenantId));
  return (await mapSeq(rows, async r => {
    const b = (await balances(tenantId, r.employee_id));
    const years = serviceYears(r as unknown as EmployeeRow, today());
    const pct = vestedPercent(rule, years);
    return { ...r, ...b, service_years: round2(years), vested_percent: pct, vested_amount: round2(b.OWN + b.PROFIT_OWN + (b.COMPANY + b.PROFIT_COMPANY) * pct / 100) };
  }));
}

/* ========================================================== contributions (1) */

/** Monthly contributions under the PF rule in force at the end of the period. Idempotent per period. */
export async function postContributions(actor: Actor, period: string) {
  requireAdmin(actor);
  if (!isPeriod(period)) throw new LoanError('period must be YYYY-MM.');
  const [y, m] = period.split('-').map(Number);
  const end = monthEnd(y, m);
  const rule = (await ruleAsOf(actor.tenantId, end));
  return (await tx(async () => {
    const exists = ((await db().prepare(`SELECT COUNT(*) c FROM benefit_pf_transactions WHERE tenant_id = ? AND period = ? AND type IN ('EMPLOYEE_CONTRIBUTION','EMPLOYER_CONTRIBUTION')`).get(actor.tenantId, period)) as { c: number }).c;
    if (exists) throw new LoanError(`PF contributions for ${period} are already posted.`, 409);
    const emps = (await db().prepare(`SELECT id, first_name, last_name, email, basic_salary, joining_date, status, department_name, designation_name,
      housing_allowance, transport_allowance, other_allowance, national_id FROM employees WHERE tenant_id = ? AND status = 'ACTIVE'`).all(actor.tenantId)) as EmpPay[];
    let total = 0, contributors = 0, enrolled = 0;
    const skipped: Array<{ employeeId: string; reason: string }> = [];
    for (const e of emps) {
      let mem = (await memberOf(actor.tenantId, e.id));
      if (!rule.synthesized) {
        if (!mem) {
          const svc = serviceMonths(e, new Date(end));
          if (svc < rule.eligibility_months) { skipped.push({ employeeId: e.id, reason: `service ${svc} < ${rule.eligibility_months} months` }); continue; }
          if (!rule.auto_enroll) { skipped.push({ employeeId: e.id, reason: 'not enrolled' }); continue; }
          (await insertMember(actor.tenantId, e.id, `${period}-01`));
          mem = (await memberOf(actor.tenantId, e.id));
          enrolled++;
        }
        if (mem!.status !== 'ACTIVE') { skipped.push({ employeeId: e.id, reason: `member ${mem!.status.toLowerCase()}` }); continue; }
        if (mem!.join_date > end) { skipped.push({ employeeId: e.id, reason: 'joins after this period' }); continue; }
      } else if (mem && mem.status !== 'ACTIVE') { skipped.push({ employeeId: e.id, reason: `member ${mem.status.toLowerCase()}` }); continue; }
      const wage = wageOf(e, rule.contribution_basis);
      if (wage <= 0) { skipped.push({ employeeId: e.id, reason: 'no salary' }); continue; }
      const eeRate = mem?.employee_rate ?? rule.employee_rate;
      const erRate = rule.employer_matches_voluntary ? eeRate : rule.employer_rate;
      const cap = (v: number) => (rule.max_monthly_contribution > 0 ? Math.min(v, rule.max_monthly_contribution) : v);
      const ee = round2(cap(wage * eeRate / 100));
      const er = round2(cap(wage * erRate / 100));
      if (ee > 0) (await ledger(actor.tenantId, e.id, 'EMPLOYEE_CONTRIBUTION', 'OWN', ee, end, `PF ${period}`, null, `${eeRate}% of ${rule.contribution_basis.toLowerCase()} ${wage}`, period));
      if (er > 0) (await ledger(actor.tenantId, e.id, 'EMPLOYER_CONTRIBUTION', 'COMPANY', er, end, `PF ${period}`, null, `${erRate}% of ${rule.contribution_basis.toLowerCase()} ${wage}`, period));
      if (ee + er > 0) contributors++;
      total += ee + er;
    }
    return { period, employees: contributors, enrolled, skipped, total: round2(total), rule: rule.synthesized ? 'legacy settings' : rule.effective_from };
  }));
}

/** In-service withdrawal limited by the PF rule (percent of own fund + own profit). */
export async function assertWithdrawalAllowed(tenantId: string, employeeId: string, amount: number) {
  const rule = (await ruleAsOf(tenantId));
  if (rule.synthesized || !rule.withdrawal_max_percent) return;
  const b = (await balances(tenantId, employeeId));
  const limit = round2((b.OWN + b.PROFIT_OWN) * rule.withdrawal_max_percent / 100);
  if (amount > limit) throw new LoanError(`Withdrawal exceeds the PF rule limit of ${rule.withdrawal_max_percent}% of own fund (${limit}).`, 409);
}

/* ============================================================ trustees (3) */

const BOARD_ROLES = ['CHAIRMAN', 'VICE_CHAIRMAN', 'MEMBER_SECRETARY', 'TRUSTEE', 'EMPLOYER_REP', 'EMPLOYEE_REP'];
export const SIGN_DOCS = ['SLIP', 'STATEMENT', 'PROFIT', 'COMBINED'];
/** Documents each trustee board signs. The Gratuity board is separate from the PF board (G5). */
export const FUND_DOCS: Record<string, string[]> = {
  PF: SIGN_DOCS,
  GRATUITY: ['GRATUITY_STATEMENT', 'GRATUITY_SETTLEMENT', 'GRATUITY_POLICY', 'COMBINED'],
};
export type Fund = 'PF' | 'GRATUITY';
const fundOf = (f: unknown): Fund => (String(f ?? 'PF').toUpperCase() === 'GRATUITY' ? 'GRATUITY' : 'PF');

export async function listTrustees(tenantId: string, fund: Fund = 'PF') {
  return (await db().prepare("SELECT * FROM benefit_pf_trustees WHERE tenant_id = ? AND COALESCE(fund,'PF') = ? ORDER BY is_active DESC, sign_order, name").all(tenantId, fund));
}

export async function saveTrustee(actor: Actor, input: Record<string, unknown>, id?: string) {
  requireAdmin(actor);
  const fund = fundOf(input.fund);
  const allowedDocs = FUND_DOCS[fund];
  const name = String(input.name ?? '').trim();
  if (!name || name.length > 120) throw new LoanError('Trustee name is required (max 120 characters).');
  const role = String(input.board_role ?? 'TRUSTEE').toUpperCase();
  if (!BOARD_ROLES.includes(role)) throw new LoanError(`board_role must be one of ${BOARD_ROLES.join(', ')}.`);
  const order = Math.floor(Number(input.sign_order ?? 1));
  if (!(order >= 1 && order <= 99)) throw new LoanError('sign_order must be 1-99.');
  const docs = Array.isArray(input.sign_documents) ? (input.sign_documents as string[]).map(d => String(d).toUpperCase()) : allowedDocs;
  if (docs.some(d => !allowedDocs.includes(d))) throw new LoanError(`sign_documents must be from ${allowedDocs.join(', ')}.`);
  const sig = input.signature ? String(input.signature) : null;
  if (sig && (!/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(sig) || sig.length > 300_000)) throw new LoanError('Signature must be a PNG or JPEG image under 200 KB.');
  const email = input.email ? String(input.email).trim().toLowerCase() : null;
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new LoanError('Trustee email is not valid.');
  const from = input.valid_from ? String(input.valid_from) : null;
  const to = input.valid_to ? String(input.valid_to) : null;
  if ((from && !isDate(from)) || (to && !isDate(to))) throw new LoanError('Validity dates must be YYYY-MM-DD.');
  if (from && to && to < from) throw new LoanError('valid_to must be after valid_from.');
  if (input.employee_id) (await getEmployee(actor.tenantId, String(input.employee_id)));
  const row = {
    tenant_id: actor.tenantId, name, designation: input.designation ? String(input.designation).slice(0, 120) : null, board_role: role,
    employee_id: input.employee_id ? String(input.employee_id) : null, email, phone: input.phone ? String(input.phone).slice(0, 40) : null,
    sign_order: order, is_signatory: input.is_signatory === false || input.is_signatory === 0 ? 0 : 1, sign_documents: JSON.stringify(docs),
    valid_from: from, valid_to: to, is_active: input.is_active === false || input.is_active === 0 ? 0 : 1, now: nowIso(), fund,
  };
  if (id) {
    const keepSig = !('signature' in input);
    const res = (await db().prepare(`UPDATE benefit_pf_trustees SET name=@name, designation=@designation, board_role=@board_role, employee_id=@employee_id, email=@email,
      phone=@phone, ${keepSig ? '' : 'signature=@signature,'} sign_order=@sign_order, is_signatory=@is_signatory, sign_documents=@sign_documents,
      valid_from=@valid_from, valid_to=@valid_to, is_active=@is_active, updated_at=@now WHERE id=@id AND tenant_id=@tenant_id AND COALESCE(fund,'PF')=@fund`).run({ ...row, signature: sig, id }));
    if (!res.changes) throw new LoanError('Trustee not found.', 404);
    return (await db().prepare('SELECT * FROM benefit_pf_trustees WHERE id = ?').get(id));
  }
  const newId = randomUUID();
  (await db().prepare(`INSERT INTO benefit_pf_trustees (id, tenant_id, name, designation, board_role, employee_id, email, phone, signature, sign_order, is_signatory,
    sign_documents, valid_from, valid_to, is_active, created_at, updated_at, fund) VALUES (@id,@tenant_id,@name,@designation,@board_role,@employee_id,@email,@phone,
    @signature,@sign_order,@is_signatory,@sign_documents,@valid_from,@valid_to,@is_active,@now,@now,@fund)`).run({ ...row, signature: sig, id: newId }));
  return (await db().prepare('SELECT * FROM benefit_pf_trustees WHERE id = ?').get(newId));
}

export async function deleteTrustee(actor: Actor, id: string) {
  requireAdmin(actor);
  const used = ((await db().prepare(`SELECT (SELECT COUNT(*) FROM benefit_pf_profit_declarations WHERE tenant_id = ? AND approvals LIKE ?)
    + (SELECT COUNT(*) FROM benefit_gratuity_statements WHERE tenant_id = ? AND approvals LIKE ?) c`).get(actor.tenantId, `%"${id}"%`, actor.tenantId, `%"${id}"%`)) as { c: number });
  if (used.c) {
    (await db().prepare('UPDATE benefit_pf_trustees SET is_active = 0, updated_at = ? WHERE id = ? AND tenant_id = ?').run(nowIso(), id, actor.tenantId));
    return { deleted: false, deactivated: true, reason: 'Trustee has signed declarations, so it was deactivated to keep the audit trail.' };
  }
  const res = (await db().prepare('DELETE FROM benefit_pf_trustees WHERE id = ? AND tenant_id = ?').run(id, actor.tenantId));
  if (!res.changes) throw new LoanError('Trustee not found.', 404);
  return { deleted: true };
}

/** Active signatories of a fund's board for a document on a date, in signing order (printed on slips and statements). */
export async function signatories(tenantId: string, doc: string, date = today(), fund: Fund = 'PF') {
  const all = (await db().prepare(`SELECT id, name, designation, board_role, signature, sign_order, sign_documents, valid_from, valid_to FROM benefit_pf_trustees
    WHERE tenant_id = ? AND COALESCE(fund,'PF') = ? AND is_active = 1 AND is_signatory = 1 ORDER BY sign_order, name`).all(tenantId, fund)) as Array<{ id: string; sign_documents: string; valid_from: string | null; valid_to: string | null; [k: string]: unknown }>;
  return all.filter(t => {
    let docs: string[] = [];
    try { docs = JSON.parse(t.sign_documents); } catch { /* none */ }
    return docs.includes(doc) && (!t.valid_from || t.valid_from <= date) && (!t.valid_to || t.valid_to >= date);
  }).map(({ sign_documents: _d, valid_from: _f, valid_to: _t, ...rest }) => rest);
}

/* ===================================================== profit (4, 5, 6) */

export async function fiscalYearRange(tenantId: string, year: number) {
  const start = (await ruleAsOf(tenantId, `${year}-12-31`)).fiscal_year_start_month || 1;
  const from = `${year}-${String(start).padStart(2, '0')}-01`;
  const endY = start === 1 ? year : year + 1;
  const endM = start === 1 ? 12 : start - 1;
  return { from, to: monthEnd(endY, endM), startMonth: start };
}

interface Decl { id: string; tenant_id: string; decl_no: string; fiscal_year: number; period_from: string; period_to: string; source: string; method: string | null; rate: number; total_profit: number; members: number; status: string; approvals: string; notes: string | null; created_by: string | null; created_at: string; approved_at: string | null; posted_at: string | null; posted_by: string | null; notified_at: string | null }

async function getDecl(tenantId: string, id: string): Promise<Decl> {
  const d = (await db().prepare('SELECT * FROM benefit_pf_profit_declarations WHERE tenant_id = ? AND (id = ? OR decl_no = ?)').get(tenantId, id, id)) as Decl | undefined;
  if (!d) throw new LoanError('Profit declaration not found.', 404);
  return d;
}

export async function listDeclarations(tenantId: string) {
  return (await db().prepare('SELECT * FROM benefit_pf_profit_declarations WHERE tenant_id = ? ORDER BY fiscal_year DESC').all(tenantId));
}

export async function declarationDetail(tenantId: string, id: string) {
  const d = (await getDecl(tenantId, id));
  const lines = (await db().prepare(`SELECT l.*, TRIM(COALESCE(e.first_name,'') || ' ' || COALESCE(e.last_name,'')) employee, e.department_name department, m.member_no
    FROM benefit_pf_profit_lines l LEFT JOIN employees e ON e.id = l.employee_id LEFT JOIN benefit_pf_members m ON m.employee_id = l.employee_id AND m.tenant_id = l.tenant_id
    WHERE l.declaration_id = ? ORDER BY employee`).all(d.id));
  const rule = (await ruleAsOf(tenantId, d.period_to));
  return { declaration: { ...d, approvals: JSON.parse(d.approvals || '[]') }, lines, requiredSignatures: rule.min_signatures, trustees: (await signatories(tenantId, 'PROFIT', d.period_to)) };
}

async function assertNoDeclaration(tenantId: string, year: number) {
  const ex = (await db().prepare('SELECT decl_no, status FROM benefit_pf_profit_declarations WHERE tenant_id = ? AND fiscal_year = ?').get(tenantId, year)) as { decl_no: string; status: string } | undefined;
  if (ex) throw new LoanError(`Fiscal year ${year} already has declaration ${ex.decl_no} (${ex.status}). ${ex.status === 'DRAFT' ? 'Delete it first to replace it.' : ''}`.trim(), 409);
}

async function nextDeclNo(tenantId: string, year: number) {
  const n = ((await db().prepare('SELECT COUNT(*) c FROM benefit_pf_profit_declarations WHERE tenant_id = ?').get(tenantId)) as { c: number }).c + 1;
  return `PFP-${year}-${String(n).padStart(3, '0')}`;
}

/** Profit basis per member for a fiscal year: average month-end, closing or opening fund balance. */
async function profitBasis(tenantId: string, method: PfRule['profit_method'], from: string, to: string) {
  const emps = (await db().prepare(`SELECT DISTINCT employee_id FROM benefit_pf_transactions WHERE tenant_id = ? AND txn_date <= ?`).all(tenantId, to)) as { employee_id: string }[];
  const out: Array<{ employeeId: string; basis: number; ownRatio: number }> = [];
  const [fy, fm] = from.split('-').map(Number);
  for (const { employee_id } of emps) {
    const mem = (await memberOf(tenantId, employee_id));
    if (mem && mem.status === 'EXITED' && mem.exit_date && mem.exit_date < from) continue;
    let basis: number;
    if (method === 'OPENING_BALANCE') basis = (await balances(tenantId, employee_id, dayBefore(from))).total;
    else if (method === 'CLOSING_BALANCE') basis = (await balances(tenantId, employee_id, to)).total;
    else {
      let s = 0;
      for (let i = 0; i < 12; i++) {
        const mm = ((fm - 1 + i) % 12) + 1;
        const yy = fy + Math.floor((fm - 1 + i) / 12);
        s += (await balances(tenantId, employee_id, monthEnd(yy, mm))).total;
      }
      basis = s / 12;
    }
    const close = (await balances(tenantId, employee_id, to));
    const own = close.OWN + close.PROFIT_OWN;
    const ownRatio = close.total > 0 ? own / close.total : 1;
    if (basis > 0.004) out.push({ employeeId: employee_id, basis: round2(basis), ownRatio });
  }
  return out;
}

async function insertDeclaration(actor: Actor, year: number, source: 'CALCULATED' | 'UPLOAD', method: string | null, rate: number, notes: string | null, lines: Array<{ employeeId: string; basis: number; ownRatio: number; profit: number; profitOwn?: number; profitCompany?: number; note?: string }>) {
  const { from, to } = (await fiscalYearRange(actor.tenantId, year));
  const id = randomUUID();
  const total = round2(lines.reduce((a, l) => a + l.profit, 0));
  (await db().prepare(`INSERT INTO benefit_pf_profit_declarations (id, tenant_id, decl_no, fiscal_year, period_from, period_to, source, method, rate, total_profit, members, status, approvals, notes, created_by, created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?, 'DRAFT', '[]', ?, ?, ?)`).run(id, actor.tenantId, (await nextDeclNo(actor.tenantId, year)), year, from, to, source, method, rate, total, lines.length, notes, actor.email ?? actor.userId ?? null, nowIso()));
  const ins = db().prepare(`INSERT INTO benefit_pf_profit_lines (id, tenant_id, declaration_id, employee_id, basis_balance, own_ratio, profit, profit_own, profit_company, adjusted, note)
    VALUES (?,?,?,?,?,?,?,?,?,0,?)`);
  for (const l of lines) {
    const own = l.profitOwn ?? round2(l.profit * l.ownRatio);
    const comp = l.profitCompany ?? round2(l.profit - own);
    (await ins.run(randomUUID(), actor.tenantId, id, l.employeeId, l.basis, l.ownRatio, l.profit, own, comp, l.note ?? null));
  }
  return (await declarationDetail(actor.tenantId, id));
}

/** Calculate a DRAFT profit distribution for a fiscal year at a rate (defaults to the rule's profit rate). */
export async function calculateProfit(actor: Actor, input: { fiscalYear: number; rate?: number; method?: string; notes?: string }) {
  requireAdmin(actor);
  const year = Math.floor(Number(input.fiscalYear));
  if (!(year >= 2000 && year <= 2100)) throw new LoanError('fiscalYear must be a 4-digit year.');
  const { to } = (await fiscalYearRange(actor.tenantId, year));
  const rule = (await ruleAsOf(actor.tenantId, to));
  const rate = input.rate === undefined || input.rate === null || (input.rate as unknown) === '' ? rule.default_profit_rate : Number(input.rate);
  if (!Number.isFinite(rate) || rate <= 0 || rate > 100) throw new LoanError('Profit rate must be greater than 0 and at most 100%.');
  const method = (input.method ? String(input.method).toUpperCase() : rule.profit_method) as PfRule['profit_method'];
  if (!['AVERAGE_BALANCE', 'CLOSING_BALANCE', 'OPENING_BALANCE'].includes(method)) throw new LoanError('method must be AVERAGE_BALANCE, CLOSING_BALANCE or OPENING_BALANCE.');
  return (await tx(async () => {
    (await assertNoDeclaration(actor.tenantId, year));
    const { from } = (await fiscalYearRange(actor.tenantId, year));
    const basis = (await profitBasis(actor.tenantId, method, from, to));
    if (!basis.length) throw new LoanError(`No PF balances found for fiscal year ${year}.`, 422);
    return (await insertDeclaration(actor, year, 'CALCULATED', method, rate, input.notes ?? null, basis.map(b => ({ ...b, profit: round2(b.basis * rate / 100) }))));
  }));
}

export interface ProfitUploadRow { employeeId?: string; employeeEmail?: string; employeeCode?: string; memberNo?: string; profit?: string | number; profitOwn?: string | number; profitCompany?: string | number; note?: string }

/** CPF 4: employee-wise profit upload for a fiscal year. Dry-run validates; commit creates a DRAFT declaration. */
export async function uploadProfit(actor: Actor, input: { fiscalYear: number; rows: ProfitUploadRow[]; dryRun: boolean; notes?: string }) {
  requireAdmin(actor);
  const year = Math.floor(Number(input.fiscalYear));
  if (!(year >= 2000 && year <= 2100)) throw new LoanError('fiscalYear must be a 4-digit year.');
  if (!Array.isArray(input.rows) || !input.rows.length) throw new LoanError('No rows to upload.');
  if (input.rows.length > 20000) throw new LoanError('Too many rows (max 20000).');
  const { to } = (await fiscalYearRange(actor.tenantId, year));
  const resolve = async (r: ProfitUploadRow): Promise<string> => {
    const q = async (sql: string, v: string) => ((await db().prepare(sql).get(actor.tenantId, v, v)) as { id: string } | undefined)?.id;
    const id = r.employeeId ? (await q('SELECT id FROM employees WHERE tenant_id = ? AND (id = ? OR id = ?)', r.employeeId))
      : r.employeeEmail ? (await q('SELECT id FROM employees WHERE tenant_id = ? AND (lower(email) = lower(?) OR lower(email) = lower(?))', r.employeeEmail))
      : r.employeeCode ? (await q('SELECT id FROM employees WHERE tenant_id = ? AND (national_id = ? OR id = ?)', r.employeeCode))
      : r.memberNo ? ((await db().prepare('SELECT employee_id id FROM benefit_pf_members WHERE tenant_id = ? AND member_no = ?').get(actor.tenantId, r.memberNo)) as { id: string } | undefined)?.id
      : undefined;
    if (!id) throw new LoanError('Employee not found (use employeeId, employeeEmail, employeeCode or memberNo).');
    return id;
  };
  const num = (v: unknown) => (v === undefined || v === null || v === '' ? undefined : Number(String(v).replace(/,/g, '')));
  const seen = new Set<string>();
  const results: Array<{ row: number; ok: boolean; employeeId?: string; employee?: string; profit?: number; profitOwn?: number; profitCompany?: number; error?: string }> = [];
  const lines: Array<{ employeeId: string; basis: number; ownRatio: number; profit: number; profitOwn?: number; profitCompany?: number; note?: string }> = [];
  (await forEachSeq(input.rows, async (r, i) => {
    try {
      const employeeId = (await resolve(r));
      if (seen.has(employeeId)) throw new LoanError('Duplicate employee in file.');
      const p = num(r.profit), po = num(r.profitOwn), pc = num(r.profitCompany);
      let profit: number, own: number | undefined, comp: number | undefined;
      if (po !== undefined || pc !== undefined) {
        if (![po ?? 0, pc ?? 0].every(v => Number.isFinite(v) && v >= 0)) throw new LoanError('profitOwn and profitCompany must be non-negative numbers.');
        own = round2(po ?? 0); comp = round2(pc ?? 0); profit = round2(own + comp);
        if (p !== undefined && Math.abs(p - profit) > 0.011) throw new LoanError(`profit ${p} does not equal profitOwn + profitCompany (${profit}).`);
      } else {
        if (p === undefined || !Number.isFinite(p) || p < 0) throw new LoanError('profit must be a non-negative number.');
        profit = round2(p);
      }
      const close = (await balances(actor.tenantId, employeeId, to));
      if (close.total <= 0 && profit > 0) throw new LoanError('Employee has no PF balance in this fiscal year.');
      const ownRatio = close.total > 0 ? (close.OWN + close.PROFIT_OWN) / close.total : 1;
      if (own === undefined) { own = round2(profit * ownRatio); comp = round2(profit - own); }
      seen.add(employeeId);
      const e = (await getEmployee(actor.tenantId, employeeId));
      lines.push({ employeeId, basis: close.total, ownRatio, profit, profitOwn: own, profitCompany: comp, note: r.note ? String(r.note).slice(0, 200) : undefined });
      results.push({ row: i + 1, ok: true, employeeId, employee: `${e.first_name} ${e.last_name}`.trim(), profit, profitOwn: own, profitCompany: comp });
    } catch (e) {
      results.push({ row: i + 1, ok: false, error: (e as Error).message });
    }
  }));
  const ok = results.filter(r => r.ok).length;
  const summary = { dryRun: input.dryRun, fiscalYear: year, total: input.rows.length, ok, failed: input.rows.length - ok, totalProfit: round2(lines.reduce((a, l) => a + l.profit, 0)), results };
  if (input.dryRun) {
    const ex = (await db().prepare('SELECT decl_no, status FROM benefit_pf_profit_declarations WHERE tenant_id = ? AND fiscal_year = ?').get(actor.tenantId, year)) as { decl_no: string; status: string } | undefined;
    return { ...summary, existingDeclaration: ex ?? null };
  }
  if (!ok) throw new LoanError('No valid rows to import.', 422);
  return (await tx(async () => {
    (await assertNoDeclaration(actor.tenantId, year));
    const d = (await insertDeclaration(actor, year, 'UPLOAD', 'UPLOAD', 0, input.notes ?? `Uploaded ${ok} rows`, lines));
    return { ...summary, declaration: d.declaration };
  }));
}

/** CPF 3: a trustee signs (approves) a DRAFT declaration. Enough distinct signatures make it APPROVED. */
export async function signDeclaration(actor: Actor, id: string, trusteeId?: string, comment?: string) {
  return (await tx(async () => {
    const d = (await getDecl(actor.tenantId, id));
    if (d.status !== 'DRAFT') throw new LoanError(`Declaration is ${d.status}; only DRAFT declarations can be signed.`, 409);
    const role = String(actor.role ?? '').toUpperCase();
    let trustee: { id: string; name: string; board_role: string; email: string | null } | undefined;
    const signers = (await signatories(actor.tenantId, 'PROFIT', today())) as unknown as Array<{ id: string; name: string; board_role: string }>;
    if (['PF_TRUSTEE', 'TRUSTEE'].includes(role)) {
      trustee = (await db().prepare(`SELECT id, name, board_role, email FROM benefit_pf_trustees WHERE tenant_id = ? AND COALESCE(fund,'PF') = 'PF' AND lower(email) = lower(?) AND is_active = 1`).get(actor.tenantId, actor.email ?? '')) as typeof trustee;
      if (!trustee) throw new LoanError('Your account is not linked to an active trustee (match by email).', 403, 'FORBIDDEN');
    } else {
      requireAdmin(actor);
      if (!trusteeId) throw new LoanError('Choose the trustee who is signing.');
      trustee = (await db().prepare("SELECT id, name, board_role, email FROM benefit_pf_trustees WHERE tenant_id = ? AND COALESCE(fund,'PF') = 'PF' AND id = ? AND is_active = 1").get(actor.tenantId, trusteeId)) as typeof trustee;
      if (!trustee) throw new LoanError('Trustee not found or inactive.', 404);
    }
    if (!signers.some(s => s.id === trustee!.id)) throw new LoanError(`${trustee.name} is not an authorised signatory for profit declarations.`, 403, 'FORBIDDEN');
    const approvals = JSON.parse(d.approvals || '[]') as Array<{ trusteeId: string }>;
    if (approvals.some(a => a.trusteeId === trustee!.id)) throw new LoanError(`${trustee.name} has already signed this declaration.`, 409);
    approvals.push({ trusteeId: trustee.id, name: trustee.name, role: trustee.board_role, signedBy: actor.email ?? actor.userId ?? 'system', signedAt: nowIso(), comment: comment ?? null } as never);
    const need = (await ruleAsOf(actor.tenantId, d.period_to)).min_signatures;
    const approved = approvals.length >= need;
    (await db().prepare('UPDATE benefit_pf_profit_declarations SET approvals = ?, status = ?, approved_at = ? WHERE id = ?')
      .run(JSON.stringify(approvals), approved ? 'APPROVED' : 'DRAFT', approved ? nowIso() : null, d.id));
    return { ...(await declarationDetail(actor.tenantId, d.id)), signatures: approvals.length, required: need };
  }));
}

/** Post an APPROVED declaration to the ledger (PROFIT credits dated the fiscal year end) and notify members (CPF 6). */
export async function postDeclaration(actor: Actor, id: string) {
  requireAdmin(actor);
  return (await tx(async () => {
    const d = (await getDecl(actor.tenantId, id));
    const need = (await ruleAsOf(actor.tenantId, d.period_to)).min_signatures;
    const ready = d.status === 'APPROVED' || (d.status === 'DRAFT' && need === 0);
    if (!ready) throw new LoanError(`Declaration must be APPROVED by the trustee board before posting (currently ${d.status}, ${need} signature(s) required).`, 409);
    const lines = (await db().prepare('SELECT * FROM benefit_pf_profit_lines WHERE declaration_id = ?').all(d.id)) as Array<{ employee_id: string; profit_own: number; profit_company: number }>;
    for (const l of lines) {
      const ref = `Profit FY ${d.fiscal_year} (${d.decl_no})`;
      if (l.profit_own > 0) (await ledger(actor.tenantId, l.employee_id, 'PROFIT', 'PROFIT_OWN', l.profit_own, d.period_to, ref, d.id));
      if (l.profit_company > 0) (await ledger(actor.tenantId, l.employee_id, 'PROFIT', 'PROFIT_COMPANY', l.profit_company, d.period_to, ref, d.id));
    }
    (await db().prepare(`UPDATE benefit_pf_profit_declarations SET status = 'POSTED', posted_at = ?, posted_by = ? WHERE id = ?`).run(nowIso(), actor.email ?? actor.userId ?? null, d.id));
    const sent = (await notifyYearlyInner(actor.tenantId, d.id));
    return { ...(await declarationDetail(actor.tenantId, d.id)), notified: sent };
  }));
}

/** CPF 6: yearly profit + PF balance notification for every member of a POSTED declaration (re-sendable). */
export async function notifyYearly(actor: Actor, id: string) {
  requireAdmin(actor);
  return (await tx(async () => ({ notified: (await notifyYearlyInner(actor.tenantId, (await getDecl(actor.tenantId, id)).id)) })));
}

async function notifyYearlyInner(tenantId: string, declId: string) {
  const d = (await getDecl(tenantId, declId));
  if (d.status !== 'POSTED') throw new LoanError('Only POSTED declarations can be notified.', 409);
  const lines = (await db().prepare(`SELECT l.employee_id, l.profit, l.profit_own, l.profit_company, l.adjusted, e.email, e.first_name FROM benefit_pf_profit_lines l
    JOIN employees e ON e.id = l.employee_id WHERE l.declaration_id = ?`).all(d.id)) as Array<{ employee_id: string; profit: number; profit_own: number; profit_company: number; adjusted: number; email: string | null; first_name: string }>;
  const ins = db().prepare(`INSERT INTO benefit_notifications (id, tenant_id, employee_id, loan_id, type, title, message, channel, email_status, is_read, created_at)
    VALUES (?,?,?,NULL,'PF_YEARLY_PROFIT',?,?,?,?,0,?)`);
  const fmt = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  for (const l of lines) {
    const b = (await balances(tenantId, l.employee_id, d.period_to));
    const profit = round2(l.profit + l.adjusted);
    const title = `PF profit and balance for FY ${d.fiscal_year}`;
    const message = `Profit credited for ${d.period_from} to ${d.period_to}: ${fmt(profit)}${d.rate ? ` at ${d.rate}%` : ''} (own ${fmt(l.profit_own)}, company ${fmt(l.profit_company)}${l.adjusted ? `, adjusted ${fmt(l.adjusted)}` : ''}). ` +
      `PF balance on ${d.period_to}: own ${fmt(b.OWN)}, company ${fmt(b.COMPANY)}, profit ${fmt(round2(b.PROFIT_OWN + b.PROFIT_COMPANY))}, total ${fmt(b.total)}` +
      `${b.loanOutstanding ? `, PF loan outstanding ${fmt(b.loanOutstanding)}, available ${fmt(b.available)}` : ''}.`;
    const nid = randomUUID();
    (await ins.run(nid, tenantId, l.employee_id, title, message, l.email ? 'EMAIL' : 'IN_APP', l.email ? 'QUEUED' : null, nowIso()));
    if (l.email) {
      queueEmail(tenantId, l.email, title, `<p>Dear ${escapeHtml(l.first_name)},</p><p>${escapeHtml(message)}</p><p>Declaration ${escapeHtml(d.decl_no)}</p>`, nid);
    }
  }
  (await db().prepare('UPDATE benefit_pf_profit_declarations SET notified_at = ? WHERE id = ?').run(nowIso(), d.id));
  return lines.length;
}

export async function deleteDeclaration(actor: Actor, id: string) {
  requireAdmin(actor);
  return (await tx(async () => {
    const d = (await getDecl(actor.tenantId, id));
    if (d.status === 'POSTED') throw new LoanError('Posted declarations cannot be deleted. Use profit modification instead.', 409);
    (await db().prepare('DELETE FROM benefit_pf_profit_lines WHERE declaration_id = ?').run(d.id));
    (await db().prepare('DELETE FROM benefit_pf_profit_declarations WHERE id = ?').run(d.id));
    return { deleted: true };
  }));
}

/* ====================================================== modifications (5) */

const COMPONENT_LABEL: Record<Component, string> = { OWN: 'own contribution', COMPANY: 'company contribution', PROFIT_OWN: 'profit on own', PROFIT_COMPANY: 'profit on company' };

/** Adjust (+/-) or set a PF balance component for a member. Reason is mandatory; every change is audited. */
export async function adjustBalance(actor: Actor, input: { employeeId: string; component: string; mode?: string; amount: number; reason: string; date?: string; declarationId?: string | null }) {
  requireAdmin(actor);
  const comp = String(input.component ?? '').toUpperCase() as Component;
  if (!COMPONENTS.includes(comp)) throw new LoanError(`component must be one of ${COMPONENTS.join(', ')}.`);
  const mode = String(input.mode ?? 'ADJUST').toUpperCase();
  if (!['ADJUST', 'SET'].includes(mode)) throw new LoanError('mode must be ADJUST or SET.');
  const reason = String(input.reason ?? '').trim();
  if (reason.length < 3) throw new LoanError('A reason is required for every PF balance or profit modification.');
  const amt = Number(input.amount);
  if (!Number.isFinite(amt)) throw new LoanError('amount must be a number.');
  if (mode === 'SET' && amt < 0) throw new LoanError('A balance cannot be set below zero.');
  const date = input.date && isDate(input.date) ? input.date : today();
  if (date > today()) throw new LoanError('Adjustment date cannot be in the future.');
  (await getEmployee(actor.tenantId, input.employeeId));
  return (await tx(async () => {
    const before = (await balances(actor.tenantId, input.employeeId));
    const prev = before[comp];
    const change = round2(mode === 'SET' ? amt - prev : amt);
    if (Math.abs(change) < 0.005) throw new LoanError(`No change: ${COMPONENT_LABEL[comp]} is already ${prev}.`, 409);
    const next = round2(prev + change);
    if (next < -0.004) throw new LoanError(`This would make the ${COMPONENT_LABEL[comp]} negative (${next}).`, 409);
    if (round2(before.available + change) < -0.004) throw new LoanError('This would make the available PF balance negative (PF loan outstanding).', 409);
    (await ledger(actor.tenantId, input.employeeId, change > 0 ? 'ADJUSTMENT_CREDIT' : 'ADJUSTMENT_DEBIT', comp, Math.abs(change), date, `Adjustment: ${reason}`.slice(0, 250), input.declarationId ?? null, reason));
    const id = randomUUID();
    (await db().prepare(`INSERT INTO benefit_pf_adjustments (id, tenant_id, employee_id, component, mode, amount, previous_value, new_value, txn_date, reason, declaration_id, created_by, created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(id, actor.tenantId, input.employeeId, comp, mode, change, prev, next, date, reason, input.declarationId ?? null, actor.email ?? actor.userId ?? 'system', nowIso()));
    return { adjustment: (await db().prepare('SELECT * FROM benefit_pf_adjustments WHERE id = ?').get(id)), balances: (await balances(actor.tenantId, input.employeeId)) };
  }));
}

/** Modify one member's profit in a declaration: DRAFT lines are edited; POSTED lines get an audited ledger adjustment. */
export async function modifyProfitLine(actor: Actor, declId: string, input: { employeeId: string; profit?: number; profitOwn?: number; profitCompany?: number; reason: string }) {
  requireAdmin(actor);
  const reason = String(input.reason ?? '').trim();
  if (reason.length < 3) throw new LoanError('A reason is required to modify profit.');
  return (await tx(async () => {
    const d = (await getDecl(actor.tenantId, declId));
    const line = (await db().prepare('SELECT * FROM benefit_pf_profit_lines WHERE declaration_id = ? AND employee_id = ?').get(d.id, input.employeeId)) as
      { id: string; profit: number; profit_own: number; profit_company: number; adjusted: number; own_ratio: number; note: string | null } | undefined;
    let own: number, comp: number;
    if (input.profitOwn !== undefined || input.profitCompany !== undefined) {
      own = round2(Number(input.profitOwn ?? 0)); comp = round2(Number(input.profitCompany ?? 0));
    } else {
      const p = Number(input.profit);
      if (!Number.isFinite(p)) throw new LoanError('profit must be a number.');
      const ratio = line?.own_ratio ?? 1;
      own = round2(p * ratio); comp = round2(p - own);
    }
    if (!(own >= 0 && comp >= 0)) throw new LoanError('Profit cannot be negative.');
    if (d.status === 'DRAFT' || d.status === 'APPROVED') {
      if (!line) throw new LoanError('Employee is not in this declaration.', 404);
      (await db().prepare('UPDATE benefit_pf_profit_lines SET profit = ?, profit_own = ?, profit_company = ?, note = ? WHERE id = ?').run(round2(own + comp), own, comp, `Modified: ${reason}`.slice(0, 200), line.id));
      // Any change after signing requires the board to sign again.
      (await db().prepare(`UPDATE benefit_pf_profit_declarations SET total_profit = (SELECT ROUND(SUM(profit),2) FROM benefit_pf_profit_lines WHERE declaration_id = ?),
        status = 'DRAFT', approvals = '[]', approved_at = NULL WHERE id = ?`).run(d.id, d.id));
      return (await declarationDetail(actor.tenantId, d.id));
    }
    if (!line) throw new LoanError('Employee is not in this declaration.', 404);
    // Posted: post only the difference not yet adjusted, so repeated modifications stay exact.
    const dOwn = round2(own - line.profit_own);
    const dComp = round2(comp - line.profit_company);
    const prior = (await db().prepare(`SELECT component, SUM(amount) s FROM benefit_pf_adjustments WHERE tenant_id = ? AND declaration_id = ? AND employee_id = ? GROUP BY component`)
      .all(actor.tenantId, d.id, input.employeeId)) as { component: string; s: number }[];
    const already = (c: string) => prior.find(p => p.component === c)?.s ?? 0;
    const needOwn = round2(dOwn - already('PROFIT_OWN'));
    const needComp = round2(dComp - already('PROFIT_COMPANY'));
    if (Math.abs(needOwn) < 0.005 && Math.abs(needComp) < 0.005) throw new LoanError('Profit already has this value.', 409);
    if (Math.abs(needOwn) >= 0.005) (await adjustBalanceInner(actor, input.employeeId, 'PROFIT_OWN', needOwn, reason, d.period_to, d.id));
    if (Math.abs(needComp) >= 0.005) (await adjustBalanceInner(actor, input.employeeId, 'PROFIT_COMPANY', needComp, reason, d.period_to, d.id));
    (await db().prepare('UPDATE benefit_pf_profit_lines SET adjusted = ?, note = ? WHERE id = ?').run(round2(own + comp - line.profit), `Modified after posting: ${reason}`.slice(0, 200), line.id));
    return (await declarationDetail(actor.tenantId, d.id));
  }));
}

async function adjustBalanceInner(actor: Actor, employeeId: string, comp: Component, change: number, reason: string, date: string, declId: string) {
  const before = (await balances(actor.tenantId, employeeId));
  const next = round2(before[comp] + change);
  if (next < -0.004) throw new LoanError(`This would make the ${COMPONENT_LABEL[comp]} negative (${next}).`, 409);
  (await ledger(actor.tenantId, employeeId, change > 0 ? 'ADJUSTMENT_CREDIT' : 'ADJUSTMENT_DEBIT', comp, Math.abs(change), date, `Profit modification: ${reason}`.slice(0, 250), declId, reason));
  (await db().prepare(`INSERT INTO benefit_pf_adjustments (id, tenant_id, employee_id, component, mode, amount, previous_value, new_value, txn_date, reason, declaration_id, created_by, created_at)
    VALUES (?,?,?,?, 'ADJUST', ?,?,?,?,?,?,?,?)`).run(randomUUID(), actor.tenantId, employeeId, comp, change, before[comp], next, date, reason, declId, actor.email ?? actor.userId ?? 'system', nowIso()));
}

export async function listAdjustments(tenantId: string, employeeId?: string) {
  return (await db().prepare(`SELECT a.*, TRIM(COALESCE(e.first_name,'') || ' ' || COALESCE(e.last_name,'')) employee, d.decl_no FROM benefit_pf_adjustments a
    LEFT JOIN employees e ON e.id = a.employee_id LEFT JOIN benefit_pf_profit_declarations d ON d.id = a.declaration_id
    WHERE a.tenant_id = ? ${employeeId ? 'AND a.employee_id = ?' : ''} ORDER BY a.created_at DESC LIMIT 1000`).all(...[tenantId, ...(employeeId ? [employeeId] : [])]));
}

/** Opening balance per component (for migrating an existing fund). Uses OPENING entries tagged with the component. */
export async function postOpening(actor: Actor, input: { employeeId: string; component: string; amount: number; date?: string; reference?: string }) {
  requireAdmin(actor);
  const comp = String(input.component ?? 'OWN').toUpperCase() as Component;
  if (!COMPONENTS.includes(comp)) throw new LoanError(`component must be one of ${COMPONENTS.join(', ')}.`);
  const amt = round2(Number(input.amount));
  if (!(amt > 0)) throw new LoanError('Amount must be greater than zero.');
  (await getEmployee(actor.tenantId, input.employeeId));
  (await ledger(actor.tenantId, input.employeeId, 'OPENING', comp, amt, input.date && isDate(input.date) ? input.date : today(), input.reference ?? 'Opening balance'));
  return (await balances(actor.tenantId, input.employeeId));
}
