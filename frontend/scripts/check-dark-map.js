// Quick unit check of the colour mapper in gen-dark-theme.js
const src = require('fs').readFileSync(__dirname + '/gen-dark-theme.js', 'utf8');
const body = src.slice(src.indexOf('// ---------- dark palette'), src.indexOf('const COLOR_RE'));
const fn = new Function(body + '\nreturn { parse, mapColor, fmt, lum };');
const { parse, mapColor, fmt, lum } = fn();
const cr = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const panel = parse('#151d2c');
const cases = [
  ['#ffffff', 'bg'], ['#f8fafc', 'bg'], ['#f1f5f9', 'bg'], ['#eff6ff', 'bg'], ['#f0fdf4', 'bg'], ['#fef2f2', 'bg'], ['#fffbeb', 'bg'], ['#2563eb', 'bg'],
  ['#0f172a', 'text'], ['#1e293b', 'text'], ['#334155', 'text'], ['#475569', 'text'], ['#64748b', 'text'], ['#2563eb', 'text'], ['#166534', 'text'], ['#991b1b', 'text'], ['#b45309', 'text'],
  ['#e2e8f0', 'border'], ['#cbd5e1', 'border'], ['#c7d2fe', 'border'],
];
let fail = 0;
for (const [c, role] of cases) {
  const m = mapColor(parse(c), role);
  const out = m ? fmt(m) : '(kept)';
  let note = '';
  if (role === 'text') { const r = cr(m || parse(c), panel); note = `contrast on panel ${r.toFixed(2)} ${r >= 4.5 ? 'AA' : 'FAIL'}`; if (r < 4.5) fail++; }
  console.log(`${role.padEnd(6)} ${c} -> ${out.padEnd(26)} ${note}`);
}
process.exit(fail ? 1 : 0);
