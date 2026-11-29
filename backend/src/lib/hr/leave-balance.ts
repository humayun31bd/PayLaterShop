/**
 * Yearly leave entitlement per leavepolicy.md:
 *   Casual 10 days, Sick 14 days, Unpaid 30 days a year.
 *   Earned (Annual) leave accrues 1 day for every 18 days present in the year.
 *   Other types (maternity, paternity, Hajj/Umrah, marriage, ...) have no fixed yearly
 *   quota and are granted case by case through the approval workflow.
 * Used = approved days in the year, pending = days awaiting approval.
 */
import { rawDb } from '@/lib/db';

export interface LeaveTypeRule { type: string; label: string; quota: number | null; accrual?: 'PRESENT_DAYS' }

export const PRESENT_DAYS_PER_EARNED_DAY = 18;

export const LEAVE_TYPES: LeaveTypeRule[] = [
  { type: 'Annual', label: 'Earned / Annual leave', quota: null, accrual: 'PRESENT_DAYS' },
  { type: 'Casual', label: 'Casual leave', quota: 10 },
  { type: 'Sick', label: 'Sick leave', quota: 14 },
  { type: 'Unpaid', label: 'Unpaid leave', quota: 30 },
  { type: 'Maternity', label: 'Maternity leave', quota: null },
  { type: 'Paternity', label: 'Paternity leave', quota: null },
  { type: 'Hajj/Umrah', label: 'Hajj / Umrah leave', quota: null },
  { type: 'Emergency', label: 'Emergency leave', quota: null },
  { type: 'Marriage', label: 'Marriage leave', quota: null },
  { type: 'Educational', label: 'Educational leave', quota: null },
];

export interface LeaveBalance {
  type: string; label: string; entitled: number | null; used: number; pending: number; available: number | null; note: string | null;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/** Pure calculation, used by the API and tests. */
export function computeBalances(presentDays: number, usage: Record<string, { used: number; pending: number }>): LeaveBalance[] {
  return LEAVE_TYPES.map(t => {
    const u = usage[t.type.toLowerCase()] ?? { used: 0, pending: 0 };
    const entitled = t.accrual === 'PRESENT_DAYS' ? Math.floor(presentDays / PRESENT_DAYS_PER_EARNED_DAY) : t.quota;
    return {
      type: t.type, label: t.label, entitled, used: round1(u.used), pending: round1(u.pending),
      available: entitled == null ? null : round1(Math.max(0, entitled - u.used - u.pending)),
      note: t.accrual === 'PRESENT_DAYS' ? `1 day per ${PRESENT_DAYS_PER_EARNED_DAY} days present (${presentDays} present this year)` : entitled == null ? 'Granted on approval' : null,
    };
  });
}

export async function leaveBalances(tenantId: string, employeeId: string, year = new Date().getUTCFullYear()) {
  const from = `${year}-01-01`, to = `${year + 1}-01-01`;
  const present = (await rawDb.prepare(`SELECT COUNT(*) AS c FROM attendance WHERE tenant_id = ? AND employee_id = ? AND status IN ('PRESENT','LATE') AND date >= ?::timestamptz AND date < ?::timestamptz`)
    .get(tenantId, employeeId, from, to)) as { c: number | string } | undefined;
  const rows = (await rawDb.prepare(`SELECT lower(leave_type) AS t, status, COALESCE(SUM(duration_days),0) AS d FROM leave_requests
    WHERE tenant_id = ? AND employee_id = ? AND start_date >= ?::timestamptz AND start_date < ?::timestamptz GROUP BY lower(leave_type), status`)
    .all(tenantId, employeeId, from, to)) as Array<{ t: string; status: string; d: number | string }>;
  const usage: Record<string, { used: number; pending: number }> = {};
  for (const r of rows) {
    const u = (usage[r.t] ??= { used: 0, pending: 0 });
    if (r.status === 'APPROVED') u.used += Number(r.d);
    else if (r.status === 'PENDING' || r.status === 'MANAGER_APPROVED') u.pending += Number(r.d);
  }
  return { year, presentDays: Number(present?.c ?? 0), balances: computeBalances(Number(present?.c ?? 0), usage) };
}
