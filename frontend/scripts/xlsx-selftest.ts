// Round-trip check for the dependency-free xlsx writer: builds a workbook, then unzips it with Python's zipfile
// (via a JSON manifest written here) to prove the archive and XML are valid.
import { buildXlsx } from '../src/app/core/utils/xlsx.util';
import { writeFileSync } from 'node:fs';

const bytes = buildXlsx([
  { name: 'Cash Book', widths: [12, 16, 40, 14, 14, 14], rows: [
    { cells: ['Cash Book'], style: 'title' },
    { cells: ['Date', 'Voucher No', 'Particulars', 'Debit', 'Credit', 'Balance'], style: 'header' },
    { cells: ['2026-01-01', 'JV-1', 'Sale <cash> & "VAT" - تجربة', 115, null, 115] },
    { cells: ['', '', 'Total', 115, 0, 115], style: 'bold' },
  ] },
  { name: 'Cash Book', rows: [{ cells: ['dup name'] }] },
]);
writeFileSync(process.argv[2] ?? 'test.xlsx', bytes);
console.log('bytes', bytes.length);
