const fs = require('fs');
const f = process.argv[2];
let s = fs.readFileSync(f, 'utf8');
const before = s.length;
const lines = s.split(/\r?\n/);
const out = [];
let skip = 0;
for (let i = 0; i < lines.length; i++) {
  const l = lines[i];
  if (/route: '\/(copilot|orders\/delivery|whatsapp)'/.test(l)) continue;
  // drop whole group blocks for Recruitment and Communication
  if (/^\s*\{\s*$/.test(l) && /label: '(Recruitment|Communication & Integrations)',/.test(lines[i + 1] || '')) {
    let depth = 0;
    for (; i < lines.length; i++) {
      depth += (lines[i].match(/\{/g) || []).length - (lines[i].match(/\}/g) || []).length;
      if (depth === 0) break;
    }
    continue;
  }
  out.push(l);
}
// fix trailing comma before ] after removing copilot line
s = out.join('\r\n').replace(/,(\r\n\s*\])/g, '$1');
fs.writeFileSync(f, s);
console.log('bytes', before, '->', s.length);
