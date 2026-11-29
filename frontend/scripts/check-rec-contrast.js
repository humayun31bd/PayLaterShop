// WCAG AA check of the recruitment theme text colours against their surfaces.
const fs = require('fs');
const css = fs.readFileSync('E:/aiprojects/Zatca_website/erp-angular/src/recruitment-theme.css', 'utf8');
const L = h => { const c = [0, 2, 4].map(i => parseInt(h.slice(i + 1, i + 3), 16) / 255).map(v => v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const ratio = (a, b) => { const [x, y] = [L(a), L(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const fails = [];
for (const m of css.matchAll(/\.rec-(light|dark) \.(text-[a-z]+-\d+)[^{]*\{ color: (#[0-9a-f]{6})/g)) {
  const [, mode, cls, col] = m;
  const surfaces = mode === 'light' ? ['#ffffff', '#f8fafc', '#f1f5f9'] : ['#020617', '#0f172a', '#1e293b'];
  const worst = Math.min(...surfaces.map(s => ratio(col, s)));
  if (worst < 4.5) fails.push(`${mode} ${cls} ${col} ${worst.toFixed(2)}`);
}
// white text on remapped solid fills
for (const m of css.matchAll(/\.rec-light \.(bg-[a-z]+-\d+)[^{]*\{ background-color: (#[0-9a-f]{6})/g)) {
  const [, cls, col] = m; const s = Number(cls.split('-').pop());
  if (s >= 500 && s <= 700 && !/slate-7/.test(cls)) { const r = ratio('#ffffff', col); if (r < 4.5) fails.push(`light white-on ${cls} ${col} ${r.toFixed(2)}`); }
}
console.log(fails.length ? fails.join('\n') : 'all AA');
