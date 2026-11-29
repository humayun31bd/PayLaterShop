const L = h => { const c = [1,3,5].map(i => parseInt(h.slice(i,i+2),16)/255).map(v => v<=.03928?v/12.92:((v+.055)/1.055)**2.4); return .2126*c[0]+.7152*c[1]+.0722*c[2]; };
const cr = (a,b) => { const x=L(a), y=L(b); return (Math.max(x,y)+.05)/(Math.min(x,y)+.05); };
const pairs = [
  ['light page text', '#14213d', '#f6f5f1'], ['light ink-3 on page', '#5f6b80', '#f6f5f1'], ['light ink-3 on sunken', '#5f6b80', '#f4f2ec'],
  ['light accent btn', '#ffffff', '#0f6e5c'], ['light eyebrow on panel', '#0f6e5c', '#ffffff'],
  ['dark page text', '#e7ecf3', '#0b111c'], ['dark ink-3 on page', '#9aa5b8', '#0b111c'], ['dark ink-3 on sunken', '#9aa5b8', '#111827'],
  ['dark accent btn', '#06261f', '#3fbf9b'], ['dark eyebrow on panel', '#3fbf9b', '#151d2c'],
  ['sidebar primary (light)', '#eef2f7', '#101a2e'], ['sidebar secondary (light)', '#a9b3c4', '#101a2e'], ['sidebar muted (light)', '#7d889c', '#101a2e'],
  ['sidebar primary (dark)', '#eef2f7', '#0a0f19'], ['sidebar secondary (dark)', '#a9b3c4', '#0a0f19'], ['sidebar muted (dark)', '#7d889c', '#0a0f19'],
  ['active nav text', '#ffffff', '#1a3d3a'],
];
let fail = 0;
for (const [n, f, b] of pairs) { const r = cr(f, b); const ok = r >= 4.5; if (!ok) fail++; console.log(`${n.padEnd(28)} ${r.toFixed(2)} ${ok ? 'AA' : 'FAIL'}`); }
process.exit(fail ? 1 : 0);
