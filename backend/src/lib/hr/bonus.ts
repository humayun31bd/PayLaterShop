/**
 * Festival bonus (Bangladesh NGO practice, configurable per tenant).
 *
 *  Policy  : bonus events (Eid-ul-Fitr, Eid-ul-Adha, Durga Puja, Christmas, Pohela Boishakh...), each with
 *            the religions it applies to, a % of basic (or gross) salary and the month it is paid in.
 *            Eligibility: active on the payment date, minimum service, pro-rata rule for short service, rounding.
 *  Profile : per-employee religion + eligibility flag (kept in its own table; used only for bonus administration).
 *  Runs    : "Generate bonus" for a month creates one DRAFT run per event paid in that month, with one line per
 *            employee (eligible with amount, or excluded with the reason). DRAFT -> APPROVED -> PAID.
 *  Reports : employee-wise register, branch-wise summary, annual statement, bonus payslip.
 */
import { randomUUID } from 'crypto';
import { rawDb, pgPool } from '@/lib/db';

export class BonusError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

export const RELIGIONS = ['MUSLIM', 'HINDU', 'CHRISTIAN', 'BUDDHIST', 'OTHER', 'NOT_DISCLOSED'] as const;
export type Religion = typeof RELIGIONS[number];

export interface BonusEvent {
  code: string;
  name: string;
  /** Religions that receive this bonus. 'ALL' = every employee (religion-neutral, e.g. Pohela Boishakh). */
  religions: Array<Religion | 'ALL'>;
  /** % of the salary basis, e.g. 100 = one month's basic. */
  ratePct: number;
  /** Month (1-12) this bonus is normally paid in. Eid months move every year, so set it each year. */
  month: number;
  active: boolean;
}

export interface BonusPolicy {
  basis: 'BASIC' | 'GROSS';
  /** Minimum completed months of service on the payment date. 0 = none. */
  minServiceMonths: number;
  /** Employees below the minimum service: FULL bonus, PRORATA (months / minimum) or NONE. */
  shortService: 'FULL' | 'PRORATA' | 'NONE';
  /** Round each bonus to the nearest N (1 or 10 BDT...). */
  roundTo: number;
  events: BonusEvent[];
}

export const DEFAULT_POLICY: BonusPolicy = {
  basis: 'BASIC',
  minServiceMonths: 12,
  shortService: 'PRORATA',
  roundTo: 1,
  events: [
    { code: 'EID_FITR', name: 'Eid-ul-Fitr Bonus', religions: ['MUSLIM'], ratePct: 100, month: 3, active: true },
    { code: 'EID_ADHA', name: 'Eid-ul-Adha Bonus', religions: ['MUSLIM'], ratePct: 100, month: 5, active: true },
    { code: 'DURGA_PUJA', name: 'Durga Puja Bonus', religions: ['HINDU'], ratePct: 100, month: 10, active: true },
    { code: 'CHRISTMAS', name: 'Christmas Bonus', religions: ['CHRISTIAN'], ratePct: 100, month: 12, active: true },
    { code: 'BUDDHA_PURNIMA', name: 'Buddha Purnima Bonus', religions: ['BUDDHIST'], ratePct: 100, month: 5, active: true },
    { code: 'POHELA_BOISHAKH', name: 'Pohela Boishakh Bonus', religions: ['ALL'], ratePct: 20, month: 4, active: true },
  ],
};

/* ------------------------------------------------------------------ schema */

let ready: Promise<void> | null = null;
export function ensureBonusSchema() {
  if (!ready) ready = pgPool.query(`
    CREATE TABLE IF NOT EXISTS bonus_policy (
      tenant_id TEXT PRIMARY KEY, config TEXT NOT NULL, updated_at TEXT NOT NULL, updated_by TEXT);
    CREATE TABLE IF NOT EXISTS bonus_employee_profile (
      tenant_id TEXT NOT NULL, employee_id TEXT NOT NULL, religion TEXT, eligible INTEGER NOT NULL DEFAULT 1,
      remarks TEXT, updated_at TEXT NOT NULL, PRIMARY KEY (tenant_id, employee_id));
    CREATE TABLE IF NOT EXISTS bonus_runs (
      id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, run_no TEXT NOT NULL, event_code TEXT NOT NULL, event_name TEXT NOT NULL,
      year INTEGER NOT NULL, month INTEGER NOT NULL, payment_date TEXT NOT NULL, rate_pct DOUBLE PRECISION NOT NULL,
      basis TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'DRAFT', employee_count INTEGER NOT NULL DEFAULT 0,
      total_amount DOUBLE PRECISION NOT NULL DEFAULT 0, note TEXT,
      created_by TEXT, created_at TEXT NOT NULL, approved_by TEXT, approved_at TEXT, paid_by TEXT, paid_at TEXT);
    CREATE UNIQUE INDEX IF NOT EXISTS ux_bonus_runs_event ON bonus_runs (tenant_id, year, event_code);
    CREATE TABLE IF NOT EXISTS bonus_lines (
      id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, run_id TEXT NOT NULL, employee_id TEXT NOT NULL,
      employee_name TEXT NOT NULL, branch TEXT, department TEXT, designation TEXT, religion TEXT, joining_date TEXT,
      salary_base DOUBLE PRECISION NOT NULL DEFAULT 0, rate_pct DOUBLE PRECISION NOT NULL DEFAULT 0,
      service_months INTEGER NOT NULL DEFAULT 0, factor DOUBLE PRECISION NOT NULL DEFAULT 0,
      amount DOUBLE PRECISION NOT NULL DEFAULT 0, eligible INTEGER NOT NULL DEFAULT 1, reason TEXT,
      payment_method TEXT);
    CREATE INDEX IF NOT EXISTS ix_bonus_lines_run ON bonus_lines (tenant_id, run_id);
    CREATE INDEX IF NOT EXISTS ix_bonus_lines_emp ON bonus_lines (tenant_id, employee_id);
  `).then(() => undefined).catch(e => { ready = null; throw e; });
  return ready;
}

const db = () => rawDb;
const nowIso = () => new Date().toISOString();
const num = (v: unknown, d = 0) => { const n = Number(v); return Number.isFinite(n) ? n : d; };

/* ------------------------------------------------------------------ policy */

export function sanitizePolicy(input: unknown): BonusPolicy {
  const b = (input && typeof input === 'object' ? input : {}) as Record<string, any>;
  const events: BonusEvent[] = [];
  const seen = new Set<string>();
  for (const [i, raw] of (Array.isArray(b.events) ? b.events : []).entries()) {
    const e = (raw && typeof raw === 'object' ? raw : {}) as Record<string, any>;
    const name = String(e.name ?? '').trim().slice(0, 80);
    if (!name) throw new BonusError(`Bonus ${i + 1}: enter a name.`);
    const code = (String(e.code ?? '').trim() || name).toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 30);
    if (seen.has(code)) throw new BonusError(`Bonus "${name}" is listed twice.`);
    seen.add(code);
    const religions = (Array.isArray(e.religions) ? e.religions : []).map((r: unknown) => String(r).toUpperCase())
      .filter((r: string) => r === 'ALL' || (RELIGIONS as readonly string[]).includes(r)) as BonusEvent['religions'];
    if (!religions.length) throw new BonusError(`Bonus "${name}": choose who receives it.`);
    const ratePct = num(e.ratePct);
    if (ratePct <= 0 || ratePct > 500) throw new BonusError(`Bonus "${name}": rate must be between 0 and 500%.`);
    const month = Math.trunc(num(e.month));
    if (month < 1 || month > 12) throw new BonusError(`Bonus "${name}": choose the payment month.`);
    events.push({ code, name, religions: religions.includes('ALL') ? ['ALL'] : religions, ratePct, month, active: e.active !== false });
  }
  if (!events.length) throw new BonusError('Add at least one bonus.');
  const roundTo = Math.max(0.01, num(b.roundTo, 1));
  return {
    basis: b.basis === 'GROSS' ? 'GROSS' : 'BASIC',
    minServiceMonths: Math.max(0, Math.min(120, Math.trunc(num(b.minServiceMonths)))),
    shortService: b.shortService === 'FULL' || b.shortService === 'NONE' ? b.shortService : 'PRORATA',
    roundTo,
    events,
  };
}

export async function getPolicy(tenantId: string): Promise<BonusPolicy> {
  await ensureBonusSchema();
  const r = await db().prepare('SELECT config FROM bonus_policy WHERE tenant_id = ?').get(tenantId) as { config: string } | undefined;
  if (!r) return structuredClone(DEFAULT_POLICY);
  try { return sanitizePolicy(JSON.parse(r.config)); } catch { return structuredClone(DEFAULT_POLICY); }
}

export async function savePolicy(tenantId: string, input: unknown, by?: string) {
  await ensureBonusSchema();
  const p = sanitizePolicy(input);
  await db().prepare(`INSERT INTO bonus_policy (tenant_id, config, updated_at, updated_by) VALUES (?,?,?,?)
    ON CONFLICT (tenant_id) DO UPDATE SET config = EXCLUDED.config, updated_at = EXCLUDED.updated_at, updated_by = EXCLUDED.updated_by`)
    .run(tenantId, JSON.stringify(p), nowIso(), by ?? null);
  return p;
}

/* ------------------------------------------------------------- calculation */

export interface BonusEmployee {
  id: string; name: string; branch: string | null; department: string | null; designation: string | null;
  joiningDate: string | null; status: string; basic: number; gross: number;
  religion: Religion | null; eligibleFlag: boolean; paymentMethod?: string | null;
}

export interface BonusLineCalc {
  employeeId: string; eligible: boolean; reason: string | null;
  salaryBase: number; ratePct: number; serviceMonths: number; factor: number; amount: number;
}

/** Completed months between joining and the payment date. */
export function serviceMonths(joining: string | null, payDate: string): number {
  if (!joining) return 0;
  const j = new Date(joining), p = new Date(payDate);
  if (isNaN(j.getTime()) || isNaN(p.getTime()) || p < j) return 0;
  let m = (p.getUTCFullYear() - j.getUTCFullYear()) * 12 + (p.getUTCMonth() - j.getUTCMonth());
  if (p.getUTCDate() < j.getUTCDate()) m -= 1;
  return Math.max(0, m);
}

export const roundTo = (v: number, step: number) => Math.round(v / step) * step;

/** Pure: one employee, one bonus event. */
export function calculateLine(emp: BonusEmployee, ev: BonusEvent, policy: BonusPolicy, payDate: string): BonusLineCalc {
  const base = policy.basis === 'GROSS' ? emp.gross : emp.basic;
  const months = serviceMonths(emp.joiningDate, payDate);
  const out = (eligible: boolean, reason: string | null, factor = 0): BonusLineCalc => ({
    employeeId: emp.id, eligible, reason, salaryBase: base, ratePct: ev.ratePct, serviceMonths: months, factor,
    amount: eligible ? roundTo(base * ev.ratePct / 100 * factor, policy.roundTo) : 0,
  });
  if (emp.status !== 'ACTIVE') return out(false, `Not active (${emp.status.toLowerCase()})`);
  if (!emp.eligibleFlag) return out(false, 'Marked not eligible');
  if (emp.joiningDate && new Date(emp.joiningDate) > new Date(payDate)) return out(false, 'Joins after the payment date');
  if (!ev.religions.includes('ALL')) {
    if (!emp.religion) return out(false, 'Religion not recorded');
    if (!ev.religions.includes(emp.religion)) return out(false, 'Not applicable to religion');
  }
  if (base <= 0) return out(false, 'No salary recorded');
  let factor = 1;
  let reason: string | null = null;
  if (policy.minServiceMonths > 0 && months < policy.minServiceMonths) {
    if (policy.shortService === 'NONE') return out(false, `Service ${months} of ${policy.minServiceMonths} months`);
    if (policy.shortService === 'PRORATA') {
      factor = Math.round((months / policy.minServiceMonths) * 10000) / 10000;
      if (factor <= 0) return out(false, 'Less than one month of service');
      reason = `Pro-rata ${months}/${policy.minServiceMonths} months`;
    }
  }
  return out(true, reason, factor);
}

/* ------------------------------------------------------------- employees */

export async function loadEmployees(tenantId: string): Promise<BonusEmployee[]> {
  await ensureBonusSchema();
  const rows = await db().prepare(`SELECT e.id, e.first_name, e.last_name, e.department_name, e.designation_name, e.joining_date,
      e.status, e.basic_salary, e.housing_allowance, e.transport_allowance, e.other_allowance, e.payment_method,
      b.name AS branch_name, p.religion, p.eligible
    FROM employees e
    LEFT JOIN branches b ON b.id = e.branch_id
    LEFT JOIN bonus_employee_profile p ON p.tenant_id = e.tenant_id AND p.employee_id = e.id
    WHERE e.tenant_id = ? ORDER BY b.name NULLS LAST, e.first_name, e.last_name`).all(tenantId) as any[];
  return rows.map(r => {
    const basic = num(r.basic_salary);
    const jd = r.joining_date ? new Date(r.joining_date) : null;
    return {
      id: r.id, name: `${r.first_name ?? ''} ${r.last_name ?? ''}`.trim(), branch: r.branch_name ?? null,
      department: r.department_name ?? null, designation: r.designation_name ?? null,
      joiningDate: jd && !isNaN(jd.getTime()) ? jd.toISOString().slice(0, 10) : null,
      status: String(r.status ?? 'ACTIVE'), basic,
      gross: basic + num(r.housing_allowance) + num(r.transport_allowance) + num(r.other_allowance),
      religion: (RELIGIONS as readonly string[]).includes(r.religion) ? r.religion : null,
      eligibleFlag: r.eligible === null || r.eligible === undefined ? true : Number(r.eligible) === 1,
      paymentMethod: r.payment_method ?? null,
    };
  });
}

export async function saveProfiles(tenantId: string, items: unknown) {
  await ensureBonusSchema();
  if (!Array.isArray(items) || !items.length) throw new BonusError('Nothing to save.');
  const known = new Set((await db().prepare('SELECT id FROM employees WHERE tenant_id = ?').all(tenantId) as { id: string }[]).map(r => r.id));
  const stmt = db().prepare(`INSERT INTO bonus_employee_profile (tenant_id, employee_id, religion, eligible, remarks, updated_at) VALUES (?,?,?,?,?,?)
    ON CONFLICT (tenant_id, employee_id) DO UPDATE SET religion = EXCLUDED.religion, eligible = EXCLUDED.eligible, remarks = EXCLUDED.remarks, updated_at = EXCLUDED.updated_at`);
  let n = 0;
  await db().transaction(async () => {
    for (const raw of items) {
      const it = (raw ?? {}) as Record<string, any>;
      const id = String(it.employeeId ?? '');
      if (!known.has(id)) continue;
      const rel = String(it.religion ?? '').toUpperCase();
      await stmt.run(tenantId, id, (RELIGIONS as readonly string[]).includes(rel) ? rel : null, it.eligible === false ? 0 : 1,
        it.remarks ? String(it.remarks).slice(0, 200) : null, nowIso());
      n++;
    }
  })();
  return n;
}

/* ------------------------------------------------------------------ runs */

const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);

export async function generateRuns(tenantId: string, input: { year: unknown; month: unknown; eventCode?: unknown; paymentDate?: unknown }, by?: string) {
  await ensureBonusSchema();
  const year = Math.trunc(num(input.year)), month = Math.trunc(num(input.month));
  if (year < 2000 || year > 2100 || month < 1 || month > 12) throw new BonusError('Choose a valid month and year.');
  const policy = await getPolicy(tenantId);
  const code = input.eventCode ? String(input.eventCode).toUpperCase() : '';
  const events = policy.events.filter(e => e.active && (code ? e.code === code : e.month === month));
  if (!events.length) throw new BonusError(code ? 'That bonus is not active in the policy.' : 'No bonus is scheduled for this month. Pick a bonus or change its month in Bonus Policy.');
  const payDate = /^\d{4}-\d{2}-\d{2}$/.test(String(input.paymentDate ?? '')) ? String(input.paymentDate) : lastDay(year, month);
  const emps = await loadEmployees(tenantId);
  if (!emps.length) throw new BonusError('No employees found.');
  const created: string[] = [];
  await db().transaction(async () => {
    for (const ev of events) {
      const old = await db().prepare('SELECT id, status FROM bonus_runs WHERE tenant_id = ? AND year = ? AND event_code = ?').get(tenantId, year, ev.code) as { id: string; status: string } | undefined;
      if (old && old.status !== 'DRAFT') throw new BonusError(`${ev.name} ${year} is already ${old.status.toLowerCase()}. Reopen it to regenerate.`, 409);
      if (old) {
        await db().prepare('DELETE FROM bonus_lines WHERE tenant_id = ? AND run_id = ?').run(tenantId, old.id);
        await db().prepare('DELETE FROM bonus_runs WHERE id = ?').run(old.id);
      }
      const id = randomUUID();
      const lines = emps.map(e => ({ e, c: calculateLine(e, ev, policy, payDate) }));
      const elig = lines.filter(l => l.c.eligible);
      const total = Math.round(elig.reduce((s, l) => s + l.c.amount, 0) * 100) / 100;
      await db().prepare(`INSERT INTO bonus_runs (id, tenant_id, run_no, event_code, event_name, year, month, payment_date, rate_pct, basis, status,
          employee_count, total_amount, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?, 'DRAFT', ?,?,?,?)`)
        .run(id, tenantId, `BON-${year}-${ev.code}`, ev.code, ev.name, year, month, payDate, ev.ratePct, policy.basis, elig.length, total, by ?? null, nowIso());
      const ins = db().prepare(`INSERT INTO bonus_lines (id, tenant_id, run_id, employee_id, employee_name, branch, department, designation, religion,
          joining_date, salary_base, rate_pct, service_months, factor, amount, eligible, reason, payment_method) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
      for (const { e, c } of lines) {
        await ins.run(randomUUID(), tenantId, id, e.id, e.name, e.branch, e.department, e.designation, e.religion, e.joiningDate,
          c.salaryBase, c.ratePct, c.serviceMonths, c.factor, c.amount, c.eligible ? 1 : 0, c.reason, e.paymentMethod ?? null);
      }
      created.push(id);
    }
  })();
  return created;
}

export async function listRuns(tenantId: string, year?: number) {
  await ensureBonusSchema();
  return year
    ? db().prepare('SELECT * FROM bonus_runs WHERE tenant_id = ? AND year = ? ORDER BY month, event_name').all(tenantId, year)
    : db().prepare('SELECT * FROM bonus_runs WHERE tenant_id = ? ORDER BY year DESC, month DESC, event_name').all(tenantId);
}

export async function getRun(tenantId: string, id: string) {
  await ensureBonusSchema();
  const run = await db().prepare('SELECT * FROM bonus_runs WHERE tenant_id = ? AND id = ?').get(tenantId, id);
  if (!run) throw new BonusError('Bonus run not found.', 404);
  const lines = await db().prepare('SELECT * FROM bonus_lines WHERE tenant_id = ? AND run_id = ? ORDER BY branch NULLS LAST, employee_name').all(tenantId, id);
  return { run, lines };
}

export async function changeRunStatus(tenantId: string, id: string, action: string, by?: string) {
  const { run } = await getRun(tenantId, id) as { run: any };
  const next: Record<string, [string, string]> = { approve: ['DRAFT', 'APPROVED'], pay: ['APPROVED', 'PAID'], reopen: ['APPROVED', 'DRAFT'] };
  const t = next[action];
  if (!t) throw new BonusError('Unknown action.');
  if (run.status !== t[0]) throw new BonusError(`Only a ${t[0].toLowerCase()} run can be ${action === 'pay' ? 'marked paid' : action + 'd'}.`, 409);
  const sets = action === 'approve' ? ', approved_by = ?, approved_at = ?' : action === 'pay' ? ', paid_by = ?, paid_at = ?' : ', approved_by = NULL, approved_at = NULL';
  const args = action === 'reopen' ? [] : [by ?? null, nowIso()];
  await db().prepare(`UPDATE bonus_runs SET status = ?${sets} WHERE tenant_id = ? AND id = ?`).run(t[1], ...args, tenantId, id);
  return getRun(tenantId, id);
}

export async function deleteRun(tenantId: string, id: string) {
  const { run } = await getRun(tenantId, id) as { run: any };
  if (run.status !== 'DRAFT') throw new BonusError('Only a draft run can be deleted.', 409);
  await db().transaction(async () => {
    await db().prepare('DELETE FROM bonus_lines WHERE tenant_id = ? AND run_id = ?').run(tenantId, id);
    await db().prepare('DELETE FROM bonus_runs WHERE tenant_id = ? AND id = ?').run(tenantId, id);
  })();
}

/** Annual statement: one row per employee, one column per bonus run of the year. */
export async function annualStatement(tenantId: string, year: number, employeeId?: string) {
  await ensureBonusSchema();
  const runs = await db().prepare('SELECT id, event_code, event_name, month, status, payment_date FROM bonus_runs WHERE tenant_id = ? AND year = ? ORDER BY month, event_name').all(tenantId, year) as any[];
  const lines = await db().prepare(`SELECT l.run_id, l.employee_id, l.employee_name, l.branch, l.department, l.designation, l.religion, l.salary_base, l.amount
      FROM bonus_lines l JOIN bonus_runs r ON r.id = l.run_id WHERE l.tenant_id = ? AND r.year = ? AND l.eligible = 1 ${employeeId ? 'AND l.employee_id = ?' : ''}`)
    .all(...(employeeId ? [tenantId, year, employeeId] : [tenantId, year])) as any[];
  const map = new Map<string, any>();
  for (const l of lines) {
    const row = map.get(l.employee_id) ?? { employeeId: l.employee_id, name: l.employee_name, branch: l.branch, department: l.department, designation: l.designation, religion: l.religion, basic: num(l.salary_base), amounts: {} as Record<string, number>, total: 0 };
    row.amounts[l.run_id] = num(l.amount);
    row.total = Math.round((row.total + num(l.amount)) * 100) / 100;
    map.set(l.employee_id, row);
  }
  const rows = [...map.values()].sort((a, b) => String(a.branch ?? '').localeCompare(String(b.branch ?? '')) || a.name.localeCompare(b.name));
  return { year, runs, rows };
}
