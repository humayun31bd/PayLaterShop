// Generates erp-angular/src/app-dark-theme.css: dark-mode overrides for every component stylesheet.
// Each component SCSS (and inline `styles: [...]`) is compiled, every colour in a colour property is
// mapped to the dark palette, and the rule is re-emitted under `html.app-dark` with !important so it
// beats Angular's encapsulated selectors. Printable documents (payslips, letters, receipts) stay paper.
// Usage: node scripts/gen-dark-theme.js   (also prints a short report)
const fs = require('fs');
const path = require('path');
const sass = require('sass');
const postcss = require('postcss');

const ROOT = path.resolve(__dirname, '..');
const APP = path.join(ROOT, 'src', 'app');
const OUT = path.join(ROOT, 'src', 'app-dark-theme.css');
const SKIP_DIRS = [/[\\/]recruitment[\\/]/, /[\\/]layout[\\/]main-layout[\\/]/];
const PAPER = /print|slip|receipt|payslip|letter|admit|a4|thermal|invoice-paper|paper|certificate|voucher-print|pdf/i;

// ---------- dark palette (matches recruitment board tokens) ----------
const P = { page: '#0e1420', panel: '#151d2c', sunken: '#111827', raised: '#1b2536', ink: '#e7ecf3', ink2: '#c3cbd8', ink3: '#9aa5b8', rule: '#243046', ruleStrong: '#33415c' };

// ---------- colour helpers ----------
const NAMED = { white: '#ffffff', black: '#000000' };
function parse(c) {
  c = c.trim().toLowerCase();
  if (NAMED[c]) c = NAMED[c];
  let m;
  if ((m = c.match(/^#([0-9a-f]{3,8})$/))) {
    let h = m[1];
    if (h.length === 3 || h.length === 4) h = h.split('').map(x => x + x).join('');
    const a = h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1;
    return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16), a };
  }
  if ((m = c.match(/^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+%?))?\s*\)$/))) {
    let a = m[4] === undefined ? 1 : m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
    return { r: +m[1], g: +m[2], b: +m[3], a };
  }
  return null;
}
const hex2 = n => Math.round(Math.max(0, Math.min(255, n))).toString(16).padStart(2, '0');
const fmt = ({ r, g, b, a }) => (a >= 0.999 ? `#${hex2(r)}${hex2(g)}${hex2(b)}` : `rgba(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)}, ${+a.toFixed(3)})`);
const lum = ({ r, g, b }) => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
function toHsl({ r, g, b }) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
  if (mx === mn) return { h: 0, s: 0, l };
  const d = mx - mn, s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  let h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: h * 60, s, l };
}
function fromHsl(h, s, l, a = 1) {
  const k = n => (n + h / 30) % 12, q = s * Math.min(l, 1 - l);
  const f = n => l - q * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return { r: f(0) * 255, g: f(8) * 255, b: f(4) * 255, a };
}
const mix = (fg, bg, t) => ({ r: fg.r * t + bg.r * (1 - t), g: fg.g * t + bg.g * (1 - t), b: fg.b * t + bg.b * (1 - t), a: 1 });
const PANEL = parse(P.panel);

/** Map one colour for a role: bg | text | border | shadow. Returns null when it should stay as is. */
function mapColor(c, role) {
  const L = lum(c), { h, s } = toHsl(c);
  // chroma, not HSL saturation: slate greys (#0f172a, #64748b) have high saturation but are neutral.
  // Very light colours have little chroma even when clearly tinted (#eff6ff), so they use a lower bar.
  const chroma = (Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b)) / 255;
  const neutral = L > 0.8 ? s < 0.5 : chroma < 0.17;
  if (role === 'shadow') return { r: 0, g: 0, b: 0, a: Math.min(0.6, c.a * 2.6) };
  if (c.a < 0.999 && role !== 'text') {
    // translucent tints already sit on whatever is below; only fix white/black veils
    if (neutral && L > 0.8) return { ...parse(P.ink), a: Math.min(0.08, c.a) };
    return null;
  }
  if (role === 'bg') {
    if (neutral) {
      if (L > 0.94) return parse(P.panel);
      if (L > 0.86) return parse(P.sunken);
      if (L > 0.6) return parse(P.raised);
      if (L > 0.3) return parse(P.ruleStrong);
      return null; // already dark (dark buttons, headers)
    }
    if (L > 0.75) return mix(fromHsl(h, Math.min(1, s), 0.55), PANEL, 0.16); // pale tint -> dim tint
    return null; // saturated fills (primary buttons) keep their colour
  }
  if (role === 'text') {
    if (neutral) {
      if (L < 0.035) return parse(P.ink);
      if (L < 0.09) return parse(P.ink2);
      if (L < 0.3) return parse(P.ink3);
      return null; // already light
    }
    if (L < 0.3) return fromHsl(h, Math.min(s, 0.78), 0.74, c.a); // dark brand/semantic text -> readable light tone
    return null;
  }
  // border / outline
  if (neutral) {
    if (L > 0.75) return parse(P.rule);
    if (L > 0.4) return parse(P.ruleStrong);
    return null;
  }
  if (L > 0.55) return mix(fromHsl(h, Math.min(0.6, s), 0.55), PANEL, 0.35);
  return null;
}

const COLOR_RE = /#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)|\b(?:white|black)\b/g;
function roleOf(prop) {
  if (/^background/.test(prop)) return 'bg';
  if (prop === 'color' || prop === 'fill' || prop === 'caret-color' || prop === '-webkit-text-fill-color') return 'text';
  if (/^border|^outline/.test(prop) || prop === 'stroke' || prop === 'column-rule-color') return 'border';
  if (prop === 'box-shadow' || prop === 'text-shadow') return 'shadow';
  return null;
}
function mapValue(prop, value) {
  const role = roleOf(prop);
  if (!role || /var\(/.test(value) && !COLOR_RE.test(value)) return null;
  COLOR_RE.lastIndex = 0;
  let changed = false;
  const out = value.replace(COLOR_RE, tok => {
    const c = parse(tok);
    if (!c) return tok;
    const m = mapColor(c, role);
    if (!m) return tok;
    changed = true;
    return fmt(m);
  });
  return changed ? out : null;
}

// ---------- selector rewriting ----------
function rewriteSelector(sel, hostTag) {
  return sel.split(',').map(s => {
    s = s.trim().replace(/::ng-deep\s*/g, '').replace(/:host-context\(([^)]*)\)/g, '$1').replace(/:host\(([^)]*)\)/g, `${hostTag}$1`).replace(/:host\b/g, hostTag).trim();
    if (!s) return null;
    if (PAPER.test(s)) return null;
    if (/^(html|:root)\b/.test(s)) return s.replace(/^(html|:root)/, 'html.app-dark');
    if (/^body\b/.test(s)) return `html.app-dark ${s}`;
    return `html.app-dark ${s}`;
  }).filter(Boolean).join(',\n');
}

// ---------- collect sources ----------
const sources = [];
(function walk(d) {
  for (const f of fs.readdirSync(d)) {
    const p = path.join(d, f);
    if (fs.statSync(p).isDirectory()) { walk(p); continue; }
    if (SKIP_DIRS.some(r => r.test(p))) continue;
    if (/\.component\.scss$/.test(f)) sources.push({ file: p, kind: 'scss' });
    else if (/\.component\.ts$/.test(f)) {
      const t = fs.readFileSync(p, 'utf8');
      const m = t.match(/styles\s*:\s*\[\s*`([\s\S]*?)`\s*\]/);
      if (m) sources.push({ file: p, kind: 'inline', css: m[1] });
    }
  }
})(APP);

function hostTagFor(file) {
  const ts = file.endsWith('.ts') ? file : file.replace(/\.scss$/, '.ts');
  try { const m = fs.readFileSync(ts, 'utf8').match(/selector\s*:\s*['"]([^'"]+)['"]/); return m ? m[1] : 'body'; } catch { return 'body'; }
}

let rulesOut = 0, declsOut = 0;
const failures = [];
const chunks = [];
for (const src of sources) {
  let css;
  try {
    css = src.kind === 'scss'
      ? sass.compile(src.file, { loadPaths: [path.join(ROOT, 'src'), path.join(ROOT, 'node_modules')], style: 'expanded', quietDeps: true, silenceDeprecations: ['import', 'global-builtin', 'color-functions'] }).css
      : sass.compileString(src.css, { syntax: 'scss', style: 'expanded', silenceDeprecations: ['import'] }).css;
  } catch (e) { failures.push(`${path.relative(ROOT, src.file)}: ${String(e.message).split('\n')[0]}`); continue; }
  const host = hostTagFor(src.file);
  const root = postcss.parse(css);
  const outRoot = postcss.root();
  root.walkRules(rule => {
    // skip keyframes and print media
    for (let p = rule.parent; p && p.type !== 'root'; p = p.parent) {
      if (p.type === 'atrule' && (/keyframes$/.test(p.name) || (p.name === 'media' && /\bprint\b/.test(p.params) && !/\bscreen\b/.test(p.params)))) return;
    }
    const decls = [];
    rule.walkDecls(d => { const v = mapValue(d.prop.toLowerCase(), d.value); if (v) decls.push(postcss.decl({ prop: d.prop, value: v, important: true })); });
    if (!decls.length) return;
    const selector = rewriteSelector(rule.selector, host);
    if (!selector) return;
    const nr = postcss.rule({ selector });
    decls.forEach(d => nr.append(d));
    // re-wrap in media/supports parents
    let node = nr;
    for (let p = rule.parent; p && p.type !== 'root'; p = p.parent) {
      if (p.type === 'atrule' && (p.name === 'media' || p.name === 'supports')) { const w = postcss.atRule({ name: p.name, params: p.params }); w.append(node); node = w; }
    }
    outRoot.append(node);
    rulesOut++; declsOut += decls.length;
  });
  if (outRoot.nodes.length) chunks.push(`/* ${path.relative(APP, src.file).replace(/\\/g, '/')} */\n${outRoot.toString()}`);
}

const header = `/* AUTO-GENERATED by scripts/gen-dark-theme.js. Do not edit by hand.
   Dark-mode overrides for ${sources.length} component stylesheets (${rulesOut} rules, ${declsOut} declarations).
   Active only when <html> has class "app-dark". */\n`;
fs.writeFileSync(OUT, header + chunks.join('\n\n') + '\n');
console.log(`sources=${sources.length} rules=${rulesOut} decls=${declsOut} out=${path.relative(ROOT, OUT)} bytes=${fs.statSync(OUT).size}`);
if (failures.length) { console.log(`compile failures (${failures.length}):`); failures.forEach(f => console.log('  ' + f)); }
