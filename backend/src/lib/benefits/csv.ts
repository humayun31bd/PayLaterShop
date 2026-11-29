import { LoanError } from './loans';

/** Small RFC-4180-ish CSV parser (quoted cells, doubled quotes). Returns header keys normalised by `map`. */
export function parseCsvRows<T>(text: string, map: Record<string, keyof T>, required: (keyof T)[] = []): T[] {
  if (typeof text !== 'string') throw new LoanError('csv must be text.');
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
  const header = split(lines[0]).map(h => h.replace(/[\s_\-()]/g, '').toLowerCase());
  const keys = header.map(h => map[h]);
  for (const r of required) if (!keys.includes(r)) throw new LoanError(`CSV header must include a ${String(r)} column.`);
  return lines.slice(1).map(l => {
    const cells = split(l);
    const row: Record<string, string> = {};
    keys.forEach((k, i) => { if (k) row[k as string] = cells[i] ?? ''; });
    return row as unknown as T;
  });
}
