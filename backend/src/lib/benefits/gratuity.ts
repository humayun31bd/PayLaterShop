import { mapSeq } from '@/lib/db/async-array';
/**
 * Gratuity Fund (G1-G5), part of Staff Benefit Management.
 *
 *  G1 Policy rules        versioned gratuity policy: wage basis, service slabs (months of wage per year), entitlement scale by
 *                         separation reason, minimum service, cap, partial-year rounding, fiscal year, signatures
 *  G2 Modify              audited modifications per member: amount (+/-), service days (+/-), wage override; reversible
 *  G3 Yearly notification yearly gratuity statement (accrued, change vs last year), signed by the gratuity board, then
 *                         published to every member (in-app + email)
 *  G4 Automatic membership membership follows HR data and the HR policy (eligibility months, auto-enrol): sync on demand and
 *                         automatically on employee create/update; employees who leave go to EXIT_PENDING for settlement
 *  G5 Trustee board       separate Gratuity Trustee Board (benefit_pf_trustees.fund = 'GRATUITY') and its signatories
 *
 * Gratuity is an unfunded liability calculated from service and last wage, so there is no ledger: the accrued amount is
 * recomputed from the policy + modifications at any date, and the yearly statement freezes it.
 */
import { randomUUID } from 'crypto';
import { rawDb } from '@/lib/db';
import { round2 } from './calc';
import { LoanError, type Actor, tx, nowIso, today, requireAdmin, getEmployee, serviceMonths, escapeHtml, queueEmail, type EmployeeRow } from './loans';
import { signatories, serviceYears } from './pf';

const db = () => rawDb;
const isDate = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
const monthEnd = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
const actorName = (a: Actor) => a.email ?? a.userId ?? 'system';

export const REASONS = ['TERMINATION', 'RESIGNATION', 'RETIREMENT', 'DEATH', 'DISABILITY', 'MISCONDUCT'] as const;
export type Reason = (typeof REASONS)[number];

export interface Slab { fromYears: number; toYears: number | null; monthsPerYear: number }
export interface ScaleStep { reason: Reason; minYears: number; percent: number }
export interface GratuityPolicy {
  id: string; tenant_id: string; effective_from: string; name: string | null; basis: 'BASIC' | 'GROSS'; slabs: string; separation_scale: string;
  min_service_years: number; max_months: number; partial_year: 'COMPLETED' | 'PRORATA' | 'ROUND_6M'; eligibility_months: number; auto_enroll: number;
  service_from: 'JOINING' | 'MEMBERSHIP'; fiscal_year_start_month: number; min_signatures: number; notes: string | null; updated_by: string | null;
  created_at: string; updated_at: string; synthesized?: boolean;
}

/** Saudi Labour Law defaults: 1/2 month per year for the first 5 years, 1 month after; resignation 1/3, 2/3, full. */
export const DEFAULT_SLABS: Slab[] = [{ fromYears: 0, toYears: 5, monthsPerYear: 0.5 }, { fromYears: 5, toYears: null, monthsPerYear: 1 }];
export const DEFAULT_SCALE: ScaleStep[] = [
  { reason: 'RESIGNATION', minYears: 0, percent: 0 }, { reason: 'RESIGNATION', minYears: 2, percent: 33.3333 },
  { reason: 'RESIGNATION', minYears: 5, percent: 66.6667 }, { reason: 'RESIGNATION', minYears: 10, percent: 100 },
  { reason: 'MISCONDUCT', minYears: 0, percent: 0 },
];

const parse = <T>(s: string, d: T): T => { try { const v = JSON.parse(s); return Array.isArray(v) ? (v as T) : d; } catch { return d; } };
export const slabsOf = (p: GratuityPolicy) => parse<Slab[]>(p.slabs, DEFAULT_SLABS);
export const scaleOf = (p: GratuityPolicy) => parse<ScaleStep[]>(p.separation_scale, DEFAULT_SCALE);

/* =========================================================== G1 policy rules */

export async function listPolicies(tenantId: string): Promise<GratuityPolicy[]> {
  return (await db().prepare('SELECT * FROM benefit_gratuity_policies WHERE tenant_id = ? ORDER BY effective_from DESC, created_at DESC').all(tenantId)) as GratuityPolicy[];
}

/** Policy in force on a date. Without a configured policy, the CPF page's gratuity rule (or Saudi defaults) applies. */
export async function policyAsOf(tenantId: string, date = today()): Promise<GratuityPolicy> {
  const p = (await db().prepare('SELECT * FROM benefit_gratuity_policies WHERE tenant_id = ? AND effective_from <= ? ORDER BY effective_from DESC, created_at DESC LIMIT 1')
    .get(tenantId, date)) as GratuityPolicy | undefined;
  if (p) return p;
  const r = (await db().prepare('SELECT * FROM benefit_gratuity_rules WHERE tenant_id = ?').get(tenantId)) as
    { method: string; basis: 'BASIC' | 'GROSS'; months_per_year: number; min_service_years: number; max_months: number; partial_year: GratuityPolicy['partial_year'] } | undefined;
  const slabs = r?.method === 'MONTHS_PER_YEAR' ? [{ fromYears: 0, toYears: null, monthsPerYear: r.months_per_year }] : DEFAULT_SLABS;
  return {
    id: '', tenant_id: tenantId, effective_from: '1900-01-01', name: r ? 'Gratuity rule (PF Rules page)' : 'Saudi Labour Law default', basis: r?.basis ?? 'BASIC',
    slabs: JSON.stringify(slabs), separation_scale: JSON.stringify(r?.method === 'MONTHS_PER_YEAR' ? [] : DEFAULT_SCALE), min_service_years: r?.min_service_years ?? 0,
    max_months: r?.max_months ?? 0, partial_year: r?.partial_year ?? 'PRORATA', eligibility_months: 0, auto_enroll: 1, service_from: 'JOINING',
    fiscal_year_start_month: 1, min_signatures: 0, notes: null, updated_by: null, created_at: '', updated_at: '', synthesized: true,
  };
}

export async function savePolicy(actor: Actor, input: Record<string, unknown>, id?: string): Promise<GratuityPolicy> {
  requireAdmin(actor);
  const num = (k: string, d: number, min: number, max: number) => {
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

  const rawSlabs = (typeof input.slabs === 'string' ? parse<Slab[]>(input.slabs, []) : (input.slabs as Slab[] | undefined)) ?? DEFAULT_SLABS;
  const slabs = rawSlabs.map(s => ({ fromYears: Number(s.fromYears), toYears: s.toYears === null || s.toYears === undefined || (s.toYears as unknown) === '' ? null : Number(s.toYears), monthsPerYear: Number(s.monthsPerYear) }))
    .sort((a, b) => a.fromYears - b.fromYears);
  if (!slabs.length) throw new LoanError('Add at least one service slab.');
  slabs.forEach((s, i) => {
    if (!Number.isFinite(s.fromYears) || s.fromYears < 0 || !Number.isFinite(s.monthsPerYear) || s.monthsPerYear < 0 || s.monthsPerYear > 12) throw new LoanError('Each slab needs fromYears >= 0 and 0-12 months per year.');
    if (s.toYears !== null && (!Number.isFinite(s.toYears) || s.toYears <= s.fromYears)) throw new LoanError('Slab toYears must be greater than fromYears (or empty for "and above").');
    if (i === 0 && s.fromYears !== 0) throw new LoanError('The first slab must start at 0 years.');
    if (i > 0 && slabs[i - 1].toYears !== s.fromYears) throw new LoanError('Slabs must be continuous: each slab starts where the previous one ends.');
    if (i < slabs.length - 1 && s.toYears === null) throw new LoanError('Only the last slab can be open-ended.');
  });

  const rawScale = (typeof input.separation_scale === 'string' ? parse<ScaleStep[]>(input.separation_scale, []) : (input.separation_scale as ScaleStep[] | undefined)) ?? DEFAULT_SCALE;
  const scale = rawScale.map(s => ({ reason: String(s.reason).toUpperCase() as Reason, minYears: Number(s.minYears), percent: Number(s.percent) }));
  for (const s of scale) {
    if (!REASONS.includes(s.reason)) throw new LoanError(`Separation reason must be one of ${REASONS.join(', ')}.`);
    if (!Number.isFinite(s.minYears) || s.minYears < 0 || !Number.isFinite(s.percent) || s.percent < 0 || s.percent > 100) throw new LoanError('Scale steps need minYears >= 0 and percent 0-100.');
  }
  for (const r of REASONS) {
    const steps = scale.filter(s => s.reason === r).sort((a, b) => a.minYears - b.minYears);
    steps.forEach((s, i) => { if (i && s.minYears === steps[i - 1].minYears) throw new LoanError(`Duplicate ${r} step at ${s.minYears} years.`); });
  }

  const row = {
    tenant_id: actor.tenantId, effective_from: effective, name: input.name ? String(input.name).slice(0, 120) : null,
    basis: pick('basis', ['BASIC', 'GROSS'] as const, 'BASIC'), slabs: JSON.stringify(slabs), separation_scale: JSON.stringify(scale),
    min_service_years: num('min_service_years', 0, 0, 50), max_months: num('max_months', 0, 0, 1200),
    partial_year: pick('partial_year', ['COMPLETED', 'PRORATA', 'ROUND_6M'] as const, 'PRORATA'),
    eligibility_months: Math.floor(num('eligibility_months', 0, 0, 600)), auto_enroll: input.auto_enroll === false || input.auto_enroll === 0 ? 0 : 1,
    service_from: pick('service_from', ['JOINING', 'MEMBERSHIP'] as const, 'JOINING'),
    fiscal_year_start_month: Math.floor(num('fiscal_year_start_month', 1, 1, 12)), min_signatures: Math.floor(num('min_signatures', 2, 0, 20)),
    notes: input.notes ? String(input.notes).slice(0, 2000) : null, updated_by: actorName(actor), now: nowIso(),
  };
  if (id) {
    const res = (await db().prepare(`UPDATE benefit_gratuity_policies SET effective_from=@effective_from, name=@name, basis=@basis, slabs=@slabs, separation_scale=@separation_scale,
      min_service_years=@min_service_years, max_months=@max_months, partial_year=@partial_year, eligibility_months=@eligibility_months, auto_enroll=@auto_enroll,
      service_from=@service_from, fiscal_year_start_month=@fiscal_year_start_month, min_signatures=@min_signatures, notes=@notes, updated_by=@updated_by, updated_at=@now
      WHERE id=@id AND tenant_id=@tenant_id`).run({ ...row, id }));
    if (!res.changes) throw new LoanError('Gratuity policy not found.', 404);
    return (await db().prepare('SELECT * FROM benefit_gratuity_policies WHERE id = ?').get(id)) as GratuityPolicy;
  }
  if ((await db().prepare('SELECT 1 FROM benefit_gratuity_policies WHERE tenant_id = ? AND effective_from = ?').get(actor.tenantId, effective))) {
    throw new LoanError(`A gratuity policy effective ${effective} already exists. Edit it instead.`, 409);
  }
  const newId = randomUUID();
  (await db().prepare(`INSERT INTO benefit_gratuity_policies (id, tenant_id, effective_from, name, basis, slabs, separation_scale, min_service_years, max_months, partial_year,
    eligibility_months, auto_enroll, service_from, fiscal_year_start_month, min_signatures, notes, updated_by, created_at, updated_at)
    VALUES (@id,@tenant_id,@effective_from,@name,@basis,@slabs,@separation_scale,@min_service_years,@max_months,@partial_year,@eligibility_months,@auto_enroll,
    @service_from,@fiscal_year_start_month,@min_signatures,@notes,@updated_by,@now,@now)`).run({ ...row, id: newId }));
  return (await db().prepare('SELECT * FROM benefit_gratuity_policies WHERE id = ?').get(newId)) as GratuityPolicy;
}

export async function deletePolicy(actor: Actor, id: string) {
  requireAdmin(actor);
  const res = (await db().prepare('DELETE FROM benefit_gratuity_policies WHERE id = ? AND tenant_id = ?').run(id, actor.tenantId));
  if (!res.changes) throw new LoanError('Gratuity policy not found.', 404);
  return { deleted: true };
}

/* ============================================================== calculation */

interface EmpPay extends EmployeeRow { housing_allowance: number | null; transport_allowance: number | null; other_allowance: number | null; national_id: string | null }

async function empPay(tenantId: string, employeeId: string): Promise<EmpPay> {
  const e = (await db().prepare(`SELECT id, first_name, last_name, email, basic_salary, joining_date, status, department_name, designation_name,
    housing_allowance, transport_allowance, other_allowance, national_id FROM employees WHERE tenant_id = ? AND id = ?`).get(tenantId, employeeId)) as EmpPay | undefined;
  if (e) return e;
  // Employee deleted in HR: use the last HR data saved on the gratuity membership.
  const snap = (await snapshotOf(tenantId, employeeId));
  if (snap) return snap;
  (await getEmployee(tenantId, employeeId)); // throws the standard 404
  throw new LoanError('Employee not found.', 404);
}

const PAY_COLS = `id, first_name, last_name, email, basic_salary, joining_date, status, department_name, designation_name,
    housing_allowance, transport_allowance, other_allowance, national_id`;

async function snapshotOf(tenantId: string, employeeId: string): Promise<EmpPay | null> {
  const r = (await db().prepare('SELECT employee_snapshot FROM benefit_gratuity_members WHERE tenant_id = ? AND employee_id = ?').get(tenantId, employeeId)) as { employee_snapshot: string | null } | undefined;
  if (!r?.employee_snapshot) return null;
  try { return { ...(JSON.parse(r.employee_snapshot) as EmpPay), status: 'DELETED' }; } catch { return null; }
}

/** Whole calendar months of service (an exact anniversary or month-day is counted, whatever the leap days). */
export function calendarMonths(fromIso: string, toIso: string) {
  if (toIso <= fromIso) return 0;
  const [y1, m1, d1] = fromIso.split('-').map(Number), [y2, m2] = toIso.split('-').map(Number);
  let months = (y2 - y1) * 12 + (m2 - m1);
  const dim = (y: number, m0: number) => new Date(Date.UTC(y, m0 + 1, 0)).getUTCDate();
  const anchorOf = (n: number) => { const t = new Date(Date.UTC(y1, m1 - 1 + n, 1)); return Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), Math.min(d1, dim(t.getUTCFullYear(), t.getUTCMonth()))); };
  if (anchorOf(months) > Date.parse(toIso)) months--;
  return Math.max(0, months);
}

const wageOf = (e: EmpPay, basis: 'BASIC' | 'GROSS') => round2((Number(e.basic_salary) || 0) + (basis === 'GROSS'
  ? (Number(e.housing_allowance) || 0) + (Number(e.transport_allowance) || 0) + (Number(e.other_allowance) || 0) : 0));

/** Months of wage earned for `years` of service under the slabs. */
export function monthsForYears(slabs: Slab[], years: number) {
  let m = 0;
  for (const s of slabs) {
    const hi = s.toYears === null ? years : Math.min(years, s.toYears);
    if (hi > s.fromYears) m += (hi - s.fromYears) * s.monthsPerYear;
  }
  return m;
}

/** Entitlement % for a separation reason after `years` (100% when the policy has no step for that reason). */
export function entitlementPercent(scale: ScaleStep[], reason: Reason, years: number) {
  const steps = scale.filter(s => s.reason === reason).sort((a, b) => a.minYears - b.minYears);
  if (!steps.length) return 100;
  let pct = 0;
  for (const s of steps) if (years + 1e-9 >= s.minYears) pct = s.percent;
  return pct;
}

const countYears = (exact: number, rule: GratuityPolicy['partial_year']) => {
  const months = Math.floor(exact * 12 + 1e-6); // whole months of service
  return rule === 'COMPLETED' ? Math.floor(months / 12) : rule === 'ROUND_6M' ? Math.floor(months / 12) + (months % 12 >= 6 ? 1 : 0) : exact;
};

export interface GratuityCalc {
  employeeId: string; asOf: string; reason: Reason; policyFrom: string; basis: string; wage: number; wageOverridden: boolean;
  serviceStart: string | null; serviceYears: number; adjustedDays: number; countedYears: number; months: number; gross: number; cappedAt: number | null;
  entitlementPercent: number; adjustmentsAmount: number; amount: number; eligible: boolean; note: string | null;
}

function isoOf(ms: number | null) { return ms ? new Date(ms > 1e12 ? ms : ms * 1000).toISOString().slice(0, 10) : null; }

/** Gratuity for an employee as of a date and separation reason, under the policy in force on that date plus active modifications. */
export async function calculate(tenantId: string, employeeId: string, asOf = today(), reason: Reason = 'TERMINATION'): Promise<GratuityCalc> {
  if (!REASONS.includes(reason)) throw new LoanError(`reason must be one of ${REASONS.join(', ')}.`);
  if (!isDate(asOf)) throw new LoanError('asOf must be YYYY-MM-DD.');
  const p = (await policyAsOf(tenantId, asOf));
  const e = (await empPay(tenantId, employeeId));
  const mem = (await memberOf(tenantId, employeeId));
  const adj = (await db().prepare(`SELECT kind, value, effective_date FROM benefit_gratuity_adjustments WHERE tenant_id = ? AND employee_id = ? AND is_active = 1 AND effective_date <= ? ORDER BY effective_date, created_at`)
    .all(tenantId, employeeId, asOf)) as Array<{ kind: string; value: number; effective_date: string }>;
  const days = adj.filter(a => a.kind === 'SERVICE_DAYS').reduce((s, a) => s + a.value, 0);
  const amountAdj = round2(adj.filter(a => a.kind === 'AMOUNT').reduce((s, a) => s + a.value, 0));
  const override = adj.filter(a => a.kind === 'WAGE_OVERRIDE').pop();
  const wage = override ? round2(override.value) : wageOf(e, p.basis);

  const startIso = p.service_from === 'MEMBERSHIP' && mem ? mem.join_date : isoOf(e.joining_date);
  // Day-based years, but never less than the whole calendar months served (so anniversaries across leap years count fully).
  const base = startIso ? Math.max((Date.parse(asOf) - Date.parse(startIso)) / (365.25 * 86400000), calendarMonths(startIso, asOf) / 12, 0) : 0;
  const exact = Math.max(0, base + days / 365.25);
  const counted = countYears(exact, p.partial_year);
  const eligible = exact + 1e-9 >= p.min_service_years && !!startIso;
  const months = eligible ? monthsForYears(slabsOf(p), counted) : 0;
  let gross = months * wage;
  let cappedAt: number | null = null;
  if (p.max_months > 0 && gross > p.max_months * wage) { gross = p.max_months * wage; cappedAt = round2(gross); }
  const pct = entitlementPercent(scaleOf(p), reason, exact);
  const amount = round2(Math.max(0, gross * pct / 100 + (eligible ? amountAdj : 0)));
  return {
    employeeId, asOf, reason, policyFrom: p.effective_from, basis: p.basis, wage, wageOverridden: !!override, serviceStart: startIso,
    serviceYears: round2(exact), adjustedDays: round2(days), countedYears: round2(counted), months: round2(months), gross: round2(gross), cappedAt,
    entitlementPercent: round2(pct), adjustmentsAmount: amountAdj, amount, eligible,
    note: !startIso ? 'Joining date is missing in HR.' : !eligible ? `Below minimum service of ${p.min_service_years} years.` : null,
  };
}

/* ====================================================== G4 automatic membership */

export async function memberOf(tenantId: string, employeeId: string) {
  return (await db().prepare('SELECT * FROM benefit_gratuity_members WHERE tenant_id = ? AND employee_id = ?').get(tenantId, employeeId)) as
    { id: string; member_no: string; join_date: string; status: string; source: string; exit_date: string | null; exit_reason: string | null; settlement_amount: number | null } | undefined;
}

async function nextMemberNo(tenantId: string) {
  const r = (await db().prepare('SELECT member_no FROM benefit_gratuity_members WHERE tenant_id = ? ORDER BY member_no DESC LIMIT 1').get(tenantId)) as { member_no: string } | undefined;
  return `GR-${String((r ? parseInt(r.member_no.replace(/\D/g, ''), 10) : 0) + 1).padStart(5, '0')}`;
}

/** Date the employee becomes eligible under the HR policy: joining date + eligibility months. */
function eligibleFrom(e: EmployeeRow, months: number): string | null {
  const j = isoOf(e.joining_date);
  if (!j) return null;
  const d = new Date(j + 'T00:00:00Z');
  d.setUTCMonth(d.getUTCMonth() + months);
  return d.toISOString().slice(0, 10);
}

export interface SyncResult { enrolled: Array<{ employeeId: string; memberNo: string; joinDate: string }>; exitPending: Array<{ employeeId: string; memberNo: string }>; reactivated: string[]; skipped: Array<{ employeeId: string; reason: string }> }

/**
 * G4: bring gratuity membership in line with HR data and the HR policy. Idempotent.
 *  - ACTIVE employees who meet the eligibility months are enrolled (if the policy auto-enrols), membership dated when they became eligible
 *  - members whose employee is no longer ACTIVE in HR move to EXIT_PENDING for settlement
 *  - EXIT_PENDING members who are ACTIVE again in HR are reactivated
 */
export async function syncMembership(tenantId: string, actor: Actor | null = null, onlyEmployeeId?: string): Promise<SyncResult> {
  const p = (await policyAsOf(tenantId));
  const out: SyncResult = { enrolled: [], exitPending: [], reactivated: [], skipped: [] };
  return (await tx(async () => {
    const emps = (await db().prepare(`SELECT id, first_name, last_name, email, basic_salary, joining_date, status, department_name, designation_name FROM employees
      WHERE tenant_id = ? ${onlyEmployeeId ? 'AND id = ?' : ''}`).all(...[tenantId, ...(onlyEmployeeId ? [onlyEmployeeId] : [])])) as EmployeeRow[];
    const now = nowIso();
    for (const e of emps) {
      const m = (await memberOf(tenantId, e.id));
      if (e.status === 'ACTIVE') {
        if (m?.status === 'EXIT_PENDING') {
          (await db().prepare("UPDATE benefit_gratuity_members SET status = 'ACTIVE', exit_date = NULL, exit_reason = NULL, updated_at = ? WHERE id = ?").run(now, m.id));
          out.reactivated.push(e.id);
          continue;
        }
        if (m) continue;
        if (!p.auto_enroll) { out.skipped.push({ employeeId: e.id, reason: 'policy does not auto-enrol' }); continue; }
        const from = eligibleFrom(e, p.eligibility_months);
        if (!from) { out.skipped.push({ employeeId: e.id, reason: 'no joining date in HR' }); continue; }
        if (from > today()) { out.skipped.push({ employeeId: e.id, reason: `eligible from ${from} (${p.eligibility_months} months of service)` }); continue; }
        const no = (await nextMemberNo(tenantId));
        (await db().prepare(`INSERT INTO benefit_gratuity_members (id, tenant_id, employee_id, member_no, join_date, status, source, created_at, updated_at)
          VALUES (?,?,?,?,?, 'ACTIVE', 'AUTO', ?, ?)`).run(randomUUID(), tenantId, e.id, no, from, now, now));
        out.enrolled.push({ employeeId: e.id, memberNo: no, joinDate: from });
      } else if (m && m.status === 'ACTIVE') {
        (await db().prepare("UPDATE benefit_gratuity_members SET status = 'EXIT_PENDING', exit_date = COALESCE(exit_date, ?), updated_at = ? WHERE id = ?").run(today(), now, m.id));
        out.exitPending.push({ employeeId: e.id, memberNo: m.member_no });
      }
    }
    void actor;
    return out;
  }));
}

/** Called from the HR employee routes after create/update. Never throws into HR. */
export async function syncEmployeeSafe(tenantId: string, employeeId: string) {
  try { return (await syncMembership(tenantId, null, employeeId)); } catch (e) { console.warn('[gratuity] membership sync failed', (e as Error).message); return null; }
}

/** Called before an HR employee is deleted: membership moves to EXIT_PENDING and keeps the last HR data so the leaver can still be settled. */
export async function markLeaverSafe(tenantId: string, employeeId: string) {
  try {
    const e = (await db().prepare(`SELECT ${PAY_COLS} FROM employees WHERE tenant_id = ? AND id = ?`).get(tenantId, employeeId));
    if (e) (await db().prepare('UPDATE benefit_gratuity_members SET employee_snapshot = ?, updated_at = ? WHERE tenant_id = ? AND employee_id = ?').run(JSON.stringify(e), nowIso(), tenantId, employeeId));
    (await db().prepare("UPDATE benefit_gratuity_members SET status = 'EXIT_PENDING', exit_date = COALESCE(exit_date, ?), updated_at = ? WHERE tenant_id = ? AND employee_id = ? AND status = 'ACTIVE'")
      .run(today(), nowIso(), tenantId, employeeId));
  } catch (e) { console.warn('[gratuity] leaver mark failed', (e as Error).message); }
}

export async function enrollManual(actor: Actor, input: { employeeId: string; joinDate?: string; nomineeName?: string; nomineeRelation?: string }) {
  requireAdmin(actor);
  const e = (await getEmployee(actor.tenantId, input.employeeId));
  if (e.status !== 'ACTIVE') throw new LoanError('Only active employees can join the gratuity scheme.', 409);
  if ((await memberOf(actor.tenantId, e.id))) throw new LoanError('Employee is already a gratuity member.', 409);
  const join = input.joinDate && isDate(input.joinDate) ? input.joinDate : today();
  const id = randomUUID();
  (await db().prepare(`INSERT INTO benefit_gratuity_members (id, tenant_id, employee_id, member_no, join_date, status, source, nominee_name, nominee_relation, created_at, updated_at)
    VALUES (?,?,?,?,?, 'ACTIVE', 'MANUAL', ?, ?, ?, ?)`).run(id, actor.tenantId, e.id, (await nextMemberNo(actor.tenantId)), join, input.nomineeName ?? null, input.nomineeRelation ?? null, nowIso(), nowIso()));
  return (await db().prepare('SELECT * FROM benefit_gratuity_members WHERE id = ?').get(id));
}

export async function updateMember(actor: Actor, memberId: string, input: Record<string, unknown>) {
  requireAdmin(actor);
  const m = (await db().prepare('SELECT * FROM benefit_gratuity_members WHERE tenant_id = ? AND id = ?').get(actor.tenantId, memberId)) as { id: string; status: string } | undefined;
  if (!m) throw new LoanError('Gratuity member not found.', 404);
  const sets: string[] = []; const args: unknown[] = [];
  for (const k of ['nominee_name', 'nominee_relation']) if (k in input) { sets.push(`${k} = ?`); args.push(input[k] ? String(input[k]).slice(0, 200) : null); }
  if ('join_date' in input) {
    if (!isDate(input.join_date)) throw new LoanError('join_date must be YYYY-MM-DD.');
    if (m.status === 'EXITED') throw new LoanError('Member has exited.', 409);
    sets.push('join_date = ?'); args.push(input.join_date);
  }
  if (!sets.length) throw new LoanError('Nothing to update.');
  (await db().prepare(`UPDATE benefit_gratuity_members SET ${sets.join(', ')}, updated_at = ? WHERE id = ?`).run(...args, nowIso(), m.id));
  return (await db().prepare('SELECT * FROM benefit_gratuity_members WHERE id = ?').get(m.id));
}

/** Settle a leaver: computes the final gratuity for the exit reason and closes the membership. */
export async function settleMember(actor: Actor, memberId: string, input: { exitDate?: string; reason?: string; note?: string }) {
  requireAdmin(actor);
  return (await tx(async () => {
    const m = (await db().prepare('SELECT * FROM benefit_gratuity_members WHERE tenant_id = ? AND id = ?').get(actor.tenantId, memberId)) as { id: string; employee_id: string; status: string; exit_date: string | null } | undefined;
    if (!m) throw new LoanError('Gratuity member not found.', 404);
    if (m.status === 'EXITED') throw new LoanError('Member is already settled.', 409);
    const date = input.exitDate && isDate(input.exitDate) ? input.exitDate : (m.exit_date ?? today());
    const reason = String(input.reason ?? 'TERMINATION').toUpperCase() as Reason;
    const c = (await calculate(actor.tenantId, m.employee_id, date, reason));
    (await db().prepare(`UPDATE benefit_gratuity_members SET status = 'EXITED', exit_date = ?, exit_reason = ?, settlement_amount = ?, settlement_details = ?, updated_at = ? WHERE id = ?`)
      .run(date, reason, c.amount, JSON.stringify({ ...c, note: input.note ?? null, settledBy: actorName(actor) }), nowIso(), m.id));
    (await notifyOne(actor.tenantId, m.employee_id, 'GRATUITY_SETTLEMENT', 'Gratuity settlement',
      `Your gratuity has been settled as of ${date} (${reason.toLowerCase()}): ${fmt(c.amount)} for ${c.serviceYears} years of service on a wage of ${fmt(c.wage)} (${c.entitlementPercent}% entitlement).`));
    return { member: (await db().prepare('SELECT * FROM benefit_gratuity_members WHERE id = ?').get(m.id)), calculation: c };
  }));
}

export async function listMembers(tenantId: string, asOf = today()) {
  const rows = (await db().prepare(`SELECT e.id employee_id, TRIM(COALESCE(e.first_name,'') || ' ' || COALESCE(e.last_name,'')) employee, e.department_name department,
      e.designation_name designation, e.status employee_status, e.joining_date, m.id member_id, m.member_no, m.join_date, m.status member_status, m.source,
      m.nominee_name, m.nominee_relation, m.exit_date, m.exit_reason, m.settlement_amount
    FROM employees e LEFT JOIN benefit_gratuity_members m ON m.employee_id = e.id AND m.tenant_id = e.tenant_id
    WHERE e.tenant_id = ? AND (m.id IS NOT NULL OR e.status = 'ACTIVE')
    UNION ALL
    SELECT m.employee_id, TRIM(COALESCE(json_extract(m.employee_snapshot,'$.first_name'),'') || ' ' || COALESCE(json_extract(m.employee_snapshot,'$.last_name'),'')),
      json_extract(m.employee_snapshot,'$.department_name'), json_extract(m.employee_snapshot,'$.designation_name'), 'DELETED', sqlite_ts(json_extract(m.employee_snapshot,'$.joining_date')),
      m.id, m.member_no, m.join_date, m.status, m.source, m.nominee_name, m.nominee_relation, m.exit_date, m.exit_reason, m.settlement_amount
    FROM benefit_gratuity_members m WHERE m.tenant_id = ? AND NOT EXISTS (SELECT 1 FROM employees e2 WHERE e2.id = m.employee_id AND e2.tenant_id = m.tenant_id)
    ORDER BY employee`).all(tenantId, tenantId)) as Array<Record<string, unknown> & { employee_id: string; member_status: string | null; joining_date: number | null }>;
  const p = (await policyAsOf(tenantId, asOf));
  return (await mapSeq(rows, async r => {
    let c: GratuityCalc | null = null;
    let resign = 0;
    if (r.member_status && r.member_status !== 'EXITED') {
      try { c = (await calculate(tenantId, r.employee_id, asOf, 'TERMINATION')); resign = (await calculate(tenantId, r.employee_id, asOf, 'RESIGNATION')).amount; } catch { c = null; }
    }
    const from = eligibleFrom(r as unknown as EmployeeRow, p.eligibility_months);
    return {
      ...r, joining: isoOf(r.joining_date), eligible_from: from,
      service_years: c?.serviceYears ?? round2(serviceYears(r as unknown as EmployeeRow, asOf)), wage: c?.wage ?? 0,
      accrued: c?.amount ?? 0, on_resignation: resign, adjustments: c?.adjustmentsAmount ?? 0, adjusted_days: c?.adjustedDays ?? 0,
    };
  }));
}

/* =============================================================== G2 modify */

const KINDS = ['AMOUNT', 'SERVICE_DAYS', 'WAGE_OVERRIDE'] as const;

/** Modify a member's gratuity: add/subtract an amount, add/subtract service days, or override the wage. Reason required, audited. */
export async function modify(actor: Actor, input: { employeeId: string; kind: string; value: number; reason: string; effectiveDate?: string }) {
  requireAdmin(actor);
  const kind = String(input.kind ?? '').toUpperCase() as (typeof KINDS)[number];
  if (!KINDS.includes(kind)) throw new LoanError(`kind must be one of ${KINDS.join(', ')}.`);
  const reason = String(input.reason ?? '').trim();
  if (reason.length < 3) throw new LoanError('A reason is required for every gratuity modification.');
  const value = Number(input.value);
  if (!Number.isFinite(value) || value === 0 && kind !== 'WAGE_OVERRIDE') throw new LoanError('Enter a non-zero value.');
  if (kind === 'WAGE_OVERRIDE' && !(value > 0)) throw new LoanError('Wage override must be greater than zero.');
  if (kind === 'SERVICE_DAYS' && (Math.abs(value) > 36500 || !Number.isInteger(value))) throw new LoanError('Service days must be a whole number of days.');
  const date = input.effectiveDate && isDate(input.effectiveDate) ? input.effectiveDate : today();
  if (date > today()) throw new LoanError('Effective date cannot be in the future.');
  const m = (await memberOf(actor.tenantId, input.employeeId));
  if (!m) throw new LoanError('Employee is not a gratuity member.', 404);
  if (m.status === 'EXITED') throw new LoanError('Member is already settled; modifications are closed.', 409);
  return (await tx(async () => {
    const before = (await calculate(actor.tenantId, input.employeeId, today())).amount;
    const id = randomUUID();
    (await db().prepare(`INSERT INTO benefit_gratuity_adjustments (id, tenant_id, employee_id, kind, value, effective_date, reason, previous_amount, new_amount, is_active, created_by, created_at)
      VALUES (?,?,?,?,?,?,?,?,0,1,?,?)`).run(id, actor.tenantId, input.employeeId, kind, round2(value), date, reason, before, actorName(actor), nowIso()));
    const after = (await calculate(actor.tenantId, input.employeeId, today()));
    if (after.amount < 0) throw new LoanError('This would make the gratuity negative.', 409);
    (await db().prepare('UPDATE benefit_gratuity_adjustments SET new_amount = ? WHERE id = ?').run(after.amount, id));
    return { adjustment: (await db().prepare('SELECT * FROM benefit_gratuity_adjustments WHERE id = ?').get(id)), calculation: after };
  }));
}

/** Reverse (deactivate) a modification. History is kept. */
export async function reverseModification(actor: Actor, adjustmentId: string, reason: string) {
  requireAdmin(actor);
  if (String(reason ?? '').trim().length < 3) throw new LoanError('A reason is required to reverse a modification.');
  return (await tx(async () => {
    const a = (await db().prepare('SELECT * FROM benefit_gratuity_adjustments WHERE tenant_id = ? AND id = ?').get(actor.tenantId, adjustmentId)) as { id: string; employee_id: string; is_active: number } | undefined;
    if (!a) throw new LoanError('Modification not found.', 404);
    if (!a.is_active) throw new LoanError('Modification is already reversed.', 409);
    if ((await memberOf(actor.tenantId, a.employee_id))?.status === 'EXITED') throw new LoanError('Member is already settled.', 409);
    (await db().prepare('UPDATE benefit_gratuity_adjustments SET is_active = 0, reversed_by = ? WHERE id = ?').run(`${actorName(actor)}: ${String(reason).slice(0, 200)}`, a.id));
    return { calculation: (await calculate(actor.tenantId, a.employee_id, today())) };
  }));
}

export async function listModifications(tenantId: string, employeeId?: string) {
  return (await db().prepare(`SELECT a.*, CASE WHEN e.id IS NOT NULL THEN TRIM(COALESCE(e.first_name,'') || ' ' || COALESCE(e.last_name,'')) ELSE
      (SELECT TRIM(COALESCE(json_extract(m.employee_snapshot,'$.first_name'),'') || ' ' || COALESCE(json_extract(m.employee_snapshot,'$.last_name'),'')) FROM benefit_gratuity_members m WHERE m.tenant_id = a.tenant_id AND m.employee_id = a.employee_id) END employee
    FROM benefit_gratuity_adjustments a
    LEFT JOIN employees e ON e.id = a.employee_id WHERE a.tenant_id = ? ${employeeId ? 'AND a.employee_id = ?' : ''} ORDER BY a.created_at DESC LIMIT 1000`)
    .all(...[tenantId, ...(employeeId ? [employeeId] : [])]));
}

/* ===================================================== G3 yearly statement */

const fmt = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export async function fiscalYearEnd(tenantId: string, year: number) {
  const start = (await policyAsOf(tenantId, `${year}-12-31`)).fiscal_year_start_month || 1;
  return start === 1 ? `${year}-12-31` : monthEnd(year + 1, start - 1);
}

interface Stmt { id: string; statement_no: string; fiscal_year: number; as_of: string; status: string; members: number; total_accrued: number; total_increase: number; approvals: string; notes: string | null; created_at: string; approved_at: string | null; published_at: string | null; notified_at: string | null }

async function getStmt(tenantId: string, id: string): Promise<Stmt> {
  const s = (await db().prepare('SELECT * FROM benefit_gratuity_statements WHERE tenant_id = ? AND (id = ? OR statement_no = ?)').get(tenantId, id, id)) as Stmt | undefined;
  if (!s) throw new LoanError('Gratuity statement not found.', 404);
  return s;
}

export async function listStatements(tenantId: string) {
  return (await db().prepare('SELECT * FROM benefit_gratuity_statements WHERE tenant_id = ? ORDER BY fiscal_year DESC').all(tenantId));
}

export async function statementDetail(tenantId: string, id: string) {
  const s = (await getStmt(tenantId, id));
  const lines = (await db().prepare(`SELECT l.*, CASE WHEN e.id IS NOT NULL THEN TRIM(COALESCE(e.first_name,'') || ' ' || COALESCE(e.last_name,''))
      ELSE TRIM(COALESCE(json_extract(m.employee_snapshot,'$.first_name'),'') || ' ' || COALESCE(json_extract(m.employee_snapshot,'$.last_name'),'')) END employee,
      COALESCE(e.department_name, json_extract(m.employee_snapshot,'$.department_name')) department, COALESCE(e.designation_name, json_extract(m.employee_snapshot,'$.designation_name')) designation
    FROM benefit_gratuity_statement_lines l LEFT JOIN employees e ON e.id = l.employee_id
    LEFT JOIN benefit_gratuity_members m ON m.tenant_id = l.tenant_id AND m.employee_id = l.employee_id WHERE l.statement_id = ? ORDER BY employee`).all(s.id));
  return {
    statement: { ...s, approvals: JSON.parse(s.approvals || '[]') }, lines,
    requiredSignatures: (await policyAsOf(tenantId, s.as_of)).min_signatures,
    trustees: (await signatories(tenantId, 'GRATUITY_STATEMENT', s.as_of, 'GRATUITY')),
  };
}

/** Freeze every active member's accrued gratuity at the fiscal year end (DRAFT). Membership is synced first (G4). */
export async function generateStatement(actor: Actor, input: { fiscalYear: number; notes?: string }) {
  requireAdmin(actor);
  const year = Math.floor(Number(input.fiscalYear));
  if (!(year >= 2000 && year <= 2100)) throw new LoanError('fiscalYear must be a 4-digit year.');
  const asOf = (await fiscalYearEnd(actor.tenantId, year));
  (await syncMembership(actor.tenantId, actor));
  return (await tx(async () => {
    const ex = (await db().prepare('SELECT statement_no, status FROM benefit_gratuity_statements WHERE tenant_id = ? AND fiscal_year = ?').get(actor.tenantId, year)) as { statement_no: string; status: string } | undefined;
    if (ex) throw new LoanError(`Fiscal year ${year} already has statement ${ex.statement_no} (${ex.status}).${ex.status === 'DRAFT' ? ' Delete it first to regenerate.' : ''}`, 409);
    const members = (await db().prepare(`SELECT employee_id, member_no FROM benefit_gratuity_members WHERE tenant_id = ? AND join_date <= ?
      AND (status <> 'EXITED' OR exit_date > ?)`).all(actor.tenantId, asOf, asOf)) as Array<{ employee_id: string; member_no: string }>;
    if (!members.length) throw new LoanError('No gratuity members for this fiscal year. Sync membership or check the HR policy eligibility.', 422);
    const prev = (await db().prepare(`SELECT l.employee_id, l.accrued FROM benefit_gratuity_statement_lines l JOIN benefit_gratuity_statements s ON s.id = l.statement_id
      WHERE s.tenant_id = ? AND s.fiscal_year = ? AND s.status = 'PUBLISHED'`).all(actor.tenantId, year - 1)) as Array<{ employee_id: string; accrued: number }>;
    const prevMap = new Map(prev.map(p => [p.employee_id, p.accrued]));
    const n = ((await db().prepare('SELECT COUNT(*) c FROM benefit_gratuity_statements WHERE tenant_id = ?').get(actor.tenantId)) as { c: number }).c + 1;
    const id = randomUUID();
    (await db().prepare(`INSERT INTO benefit_gratuity_statements (id, tenant_id, statement_no, fiscal_year, as_of, status, approvals, notes, created_by, created_at)
      VALUES (?,?,?,?,?, 'DRAFT', '[]', ?, ?, ?)`).run(id, actor.tenantId, `GRS-${year}-${String(n).padStart(3, '0')}`, year, asOf, input.notes ?? null, actorName(actor), nowIso()));
    const ins = db().prepare(`INSERT INTO benefit_gratuity_statement_lines (id, tenant_id, statement_id, employee_id, member_no, service_years, counted_years, wage, accrued, vested_resignation, adjustments, previous_accrued, increase)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`);
    let total = 0, inc = 0;
    for (const m of members) {
      const c = (await calculate(actor.tenantId, m.employee_id, asOf, 'TERMINATION'));
      const r = (await calculate(actor.tenantId, m.employee_id, asOf, 'RESIGNATION'));
      const before = prevMap.get(m.employee_id) ?? 0;
      const increase = round2(c.amount - before);
      (await ins.run(randomUUID(), actor.tenantId, id, m.employee_id, m.member_no, c.serviceYears, c.countedYears, c.wage, c.amount, r.amount, c.adjustmentsAmount, before, increase));
      total += c.amount; inc += increase;
    }
    (await db().prepare('UPDATE benefit_gratuity_statements SET members = ?, total_accrued = ?, total_increase = ? WHERE id = ?').run(members.length, round2(total), round2(inc), id));
    return (await statementDetail(actor.tenantId, id));
  }));
}

/** G5: a gratuity trustee signs a DRAFT statement. Enough distinct, valid signatories make it APPROVED. */
export async function signStatement(actor: Actor, id: string, trusteeId?: string, comment?: string) {
  return (await tx(async () => {
    const s = (await getStmt(actor.tenantId, id));
    if (s.status !== 'DRAFT') throw new LoanError(`Statement is ${s.status}; only DRAFT statements can be signed.`, 409);
    const role = String(actor.role ?? '').toUpperCase();
    type T = { id: string; name: string; board_role: string };
    let t: T | undefined;
    if (['GRATUITY_TRUSTEE', 'PF_TRUSTEE', 'TRUSTEE'].includes(role)) {
      t = (await db().prepare(`SELECT id, name, board_role FROM benefit_pf_trustees WHERE tenant_id = ? AND fund = 'GRATUITY' AND lower(email) = lower(?) AND is_active = 1`).get(actor.tenantId, actor.email ?? '')) as T | undefined;
      if (!t) throw new LoanError('Your account is not linked to an active gratuity trustee (match by email).', 403, 'FORBIDDEN');
    } else {
      requireAdmin(actor);
      if (!trusteeId) throw new LoanError('Choose the gratuity trustee who is signing.');
      t = (await db().prepare(`SELECT id, name, board_role FROM benefit_pf_trustees WHERE tenant_id = ? AND fund = 'GRATUITY' AND id = ? AND is_active = 1`).get(actor.tenantId, trusteeId)) as T | undefined;
      if (!t) throw new LoanError('Gratuity trustee not found or inactive (PF trustees cannot sign gratuity statements).', 404);
    }
    const signers = (await signatories(actor.tenantId, 'GRATUITY_STATEMENT', today(), 'GRATUITY')) as unknown as T[];
    if (!signers.some(x => x.id === t!.id)) throw new LoanError(`${t.name} is not an authorised signatory for gratuity statements.`, 403, 'FORBIDDEN');
    const approvals = JSON.parse(s.approvals || '[]') as Array<{ trusteeId: string }>;
    if (approvals.some(a => a.trusteeId === t!.id)) throw new LoanError(`${t.name} has already signed this statement.`, 409);
    approvals.push({ trusteeId: t.id, name: t.name, role: t.board_role, signedBy: actorName(actor), signedAt: nowIso(), comment: comment ?? null } as never);
    const need = (await policyAsOf(actor.tenantId, s.as_of)).min_signatures;
    const ok = approvals.length >= need;
    (await db().prepare('UPDATE benefit_gratuity_statements SET approvals = ?, status = ?, approved_at = ? WHERE id = ?').run(JSON.stringify(approvals), ok ? 'APPROVED' : 'DRAFT', ok ? nowIso() : null, s.id));
    return { ...(await statementDetail(actor.tenantId, s.id)), signatures: approvals.length };
  }));
}

/** G3: publish an approved statement and send every member their yearly gratuity notification. */
export async function publishStatement(actor: Actor, id: string) {
  requireAdmin(actor);
  return (await tx(async () => {
    const s = (await getStmt(actor.tenantId, id));
    const need = (await policyAsOf(actor.tenantId, s.as_of)).min_signatures;
    if (!(s.status === 'APPROVED' || (s.status === 'DRAFT' && need === 0))) {
      throw new LoanError(`Statement must be APPROVED by the gratuity trustee board before publishing (currently ${s.status}, ${need} signature(s) required).`, 409);
    }
    (await db().prepare(`UPDATE benefit_gratuity_statements SET status = 'PUBLISHED', published_at = ?, published_by = ? WHERE id = ?`).run(nowIso(), actorName(actor), s.id));
    return { ...(await statementDetail(actor.tenantId, s.id)), notified: (await notifyStatement(actor.tenantId, s.id)) };
  }));
}

export async function renotify(actor: Actor, id: string) {
  requireAdmin(actor);
  return (await tx(async () => {
    const s = (await getStmt(actor.tenantId, id));
    if (s.status !== 'PUBLISHED') throw new LoanError('Only published statements can be notified.', 409);
    return { notified: (await notifyStatement(actor.tenantId, s.id)) };
  }));
}

async function notifyOne(tenantId: string, employeeId: string, type: string, title: string, message: string) {
  const e = (await db().prepare('SELECT email, first_name FROM employees WHERE tenant_id = ? AND id = ?').get(tenantId, employeeId)) as { email: string | null; first_name: string } | undefined;
  const nid = randomUUID();
  (await db().prepare(`INSERT INTO benefit_notifications (id, tenant_id, employee_id, loan_id, type, title, message, channel, email_status, is_read, created_at)
    VALUES (?,?,?,NULL,?,?,?,?,?,0,?)`).run(nid, tenantId, employeeId, type, title, message, e?.email ? 'EMAIL' : 'IN_APP', e?.email ? 'QUEUED' : null, nowIso()));
  if (e?.email) queueEmail(tenantId, e.email, title, `<p>Dear ${escapeHtml(e.first_name ?? '')},</p><p>${escapeHtml(message)}</p>`, nid);
}

async function notifyStatement(tenantId: string, statementId: string) {
  const s = (await getStmt(tenantId, statementId));
  const lines = (await db().prepare('SELECT * FROM benefit_gratuity_statement_lines WHERE statement_id = ?').all(s.id)) as Array<{ employee_id: string; member_no: string; service_years: number; wage: number; accrued: number; vested_resignation: number; previous_accrued: number; increase: number }>;
  for (const l of lines) {
    (await notifyOne(tenantId, l.employee_id, 'GRATUITY_YEARLY', `Gratuity statement for FY ${s.fiscal_year}`,
      `Your gratuity as of ${s.as_of} (member ${l.member_no}): ${fmt(l.accrued)} for ${l.service_years} years of service on a wage of ${fmt(l.wage)}. ` +
      `Change this year: ${l.increase >= 0 ? '+' : ''}${fmt(l.increase)} (last year ${fmt(l.previous_accrued)}). If you resigned on this date the amount would be ${fmt(l.vested_resignation)}.`));
  }
  (await db().prepare('UPDATE benefit_gratuity_statements SET notified_at = ? WHERE id = ?').run(nowIso(), s.id));
  return lines.length;
}

export async function deleteStatement(actor: Actor, id: string) {
  requireAdmin(actor);
  return (await tx(async () => {
    const s = (await getStmt(actor.tenantId, id));
    if (s.status === 'PUBLISHED') throw new LoanError('Published statements cannot be deleted.', 409);
    (await db().prepare('DELETE FROM benefit_gratuity_statement_lines WHERE statement_id = ?').run(s.id));
    (await db().prepare('DELETE FROM benefit_gratuity_statements WHERE id = ?').run(s.id));
    return { deleted: true };
  }));
}

export { serviceMonths };
