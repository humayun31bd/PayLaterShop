// Post-process src/recruitment-utilities.css so Tailwind utilities win over PrimeFlex inside recruitment screens.
// PrimeFlex ships the same class names (w-12 = 100%, p-4 = 1.5rem, gap-3, text-xs...) with !important.
// Every utility rule is scoped to `.rec-theme` (screen root or any descendant) and marked !important,
// so it beats PrimeFlex there and nowhere else in the ERP. Base/preflight and non-class rules are left alone.
const fs = require('fs');
const path = require('path');
const postcss = require('postcss');
const FILE = path.resolve(__dirname, '..', 'src', 'recruitment-utilities.css');
const root = postcss.parse(fs.readFileSync(FILE, 'utf8'));
let rules = 0;
// Only layout / sizing / spacing / typography-size utilities. Colour utilities (bg-, text-<colour>, border-<colour>,
// from-/to-/via-, ring-, shadow-) stay as Tailwind emits them, because the light/dark theme files remap those
// with !important and must keep winning.
const COLOR = /^\.(?:[\w-]+\\:)*(?:bg|from|via|to|ring|ring-offset|shadow|divide|placeholder|accent|caret|fill|stroke|outline|decoration)-|^\.(?:[\w-]+\\:)*(?:text|border(?:-[trblxy])?)-(?:inherit|current|transparent|black|white|slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)\b/;
root.walkRules(rule => {
  for (let p = rule.parent; p && p.type !== 'root'; p = p.parent) if (p.type === 'atrule' && /keyframes$/.test(p.name)) return;
  const sel = rule.selector;
  if (!/^\s*\./.test(sel) || /^\s*\.(rec-|custom-scrollbar|inp\b|printable-sheet|no-print|print-control-bar|page-break-after)/.test(sel)) return;
  if (/rec-theme/.test(sel)) return;
  if (rule.selectors.some(s => COLOR.test(s.trim()))) return;
  rule.selector = rule.selectors.map(s => `.rec-theme ${s}, .rec-theme${s.startsWith('.') ? s : ' ' + s}`).join(', ');
  rule.walkDecls(d => { if (!d.prop.startsWith('--')) d.important = true; });
  rules++;
});
fs.writeFileSync(FILE, root.toString());
console.log(`scoped ${rules} utility rules to .rec-theme with !important`);
