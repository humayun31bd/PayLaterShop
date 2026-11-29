export type BadgeTone = 'blue' | 'amber' | 'green' | 'red' | 'purple' | 'gray';

export function poStatusTone(status: string): BadgeTone {
  switch ((status || '').toUpperCase()) {
    case 'ISSUED':
      return 'blue';
    case 'PARTIAL_RECEIVED':
      return 'amber';
    case 'RECEIVED':
    case 'COMPLETED':
      return 'green';
    case 'CANCELLED':
      return 'red';
    default:
      return 'gray';
  }
}

export function grnStatusTone(status: string): BadgeTone {
  switch ((status || '').toUpperCase()) {
    case 'RECEIVED':
      return 'blue';
    case 'QC_PENDING':
      return 'amber';
    case 'QC_COMPLETED':
      return 'purple';
    case 'ACCEPTED':
      return 'green';
    case 'REJECTED':
      return 'red';
    default:
      return 'gray';
  }
}

export function qcStatusTone(status: string): BadgeTone {
  switch ((status || '').toUpperCase()) {
    case 'PASSED':
      return 'green';
    case 'PARTIAL_PASSED':
    case 'EXCHANGED':
      return 'amber';
    case 'FAILED':
    case 'REJECTED':
      return 'red';
    default:
      return 'gray';
  }
}

export function paymentStatusTone(status: string): BadgeTone {
  switch ((status || '').toUpperCase()) {
    case 'PAID':
      return 'green';
    case 'PARTIAL':
      return 'blue';
    case 'UNPAID':
      return 'amber';
    case 'OVERDUE':
      return 'red';
    default:
      return 'gray';
  }
}

export type DateRangeFilter = 'ALL' | 'TODAY' | 'WEEK' | 'MONTH';

export function inDateRange(iso: string | null | undefined, range: DateRangeFilter): boolean {
  if (range === 'ALL') return true;
  if (!iso) return false;
  const d = new Date(iso);
  if (isNaN(d.getTime())) return false;
  const now = new Date();
  if (range === 'TODAY') return d.toDateString() === now.toDateString();
  if (range === 'WEEK') return now.getTime() - d.getTime() <= 7 * 86400000 && d.getTime() <= now.getTime() + 86400000;
  return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
}

export function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Converts a yyyy-MM-dd input value to an ISO string, or null if empty. */
export function dateInputToIso(v: string | null | undefined): string | null {
  if (!v) return null;
  const d = new Date(`${v}T00:00:00`);
  return isNaN(d.getTime()) ? null : d.toISOString();
}

export function errMsg(e: unknown): string {
  const err = e as { error?: { error?: string; message?: string }; message?: string };
  return err?.error?.error || err?.error?.message || err?.message || 'Unexpected error';
}
