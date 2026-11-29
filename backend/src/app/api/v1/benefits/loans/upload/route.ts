import { handler, body } from '@/lib/benefits/http';
import { upload, LoanError, type UploadRow } from '@/lib/benefits/loans';

export const dynamic = 'force-dynamic';

/**
 * POST { rows: UploadRow[] , dryRun: boolean } or { csv: string, dryRun } (req 6).
 * CSV header: employeeEmail|employeeId|employeeCode, loanType, amount, installments, firstDueDate, purpose, status, alreadyPaid
 */
export const POST = handler(async (actor, req) => {
  const b = await body<{ rows?: UploadRow[]; csv?: string; dryRun?: boolean }>(req);
  const rows = b.rows ?? (typeof b.csv === 'string' ? parseCsv(b.csv) : null);
  if (!rows) throw new LoanError('Provide rows[] or csv text.');
  return (await upload(actor, rows, b.dryRun !== false));
});

function parseCsv(text: string): UploadRow[] {
  if (text.length > 2_000_000) throw new LoanError('CSV is too large (max 2 MB).');
  const lines = text.replace(/^\ufeff/, '').split(/\r?\n/).filter(l => l.trim());
  if (lines.length < 2) throw new LoanError('CSV needs a header row and at least one data row.');
  const split = (line: string) => {
    const out: string[] = [];
    let cur = '', q = false;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (q) {
        if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; }
        else if (c === '"') q = false;
        else cur += c;
      } else if (c === '"') q = true;
      else if (c === ',') { out.push(cur.trim()); cur = ''; }
      else cur += c;
    }
    out.push(cur.trim());
    return out;
  };
  const header = split(lines[0]).map(h => h.replace(/[\s_]/g, '').toLowerCase());
  const map: Record<string, keyof UploadRow> = {
    employeeid: 'employeeId', employeeemail: 'employeeEmail', email: 'employeeEmail', employeecode: 'employeeCode',
    loantype: 'loanType', type: 'loanType', amount: 'amount', installments: 'installments', months: 'installments',
    firstduedate: 'firstDueDate', purpose: 'purpose', status: 'status', alreadypaid: 'alreadyPaid',
  };
  if (!header.some(h => map[h] === 'loanType')) throw new LoanError('CSV header must include a loanType column.');
  return lines.slice(1).map(l => {
    const cells = split(l);
    const row: Record<string, string> = {};
    header.forEach((h, i) => { const k = map[h]; if (k) row[k] = cells[i] ?? ''; });
    return row as unknown as UploadRow;
  });
}
