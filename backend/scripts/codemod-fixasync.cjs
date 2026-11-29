// Post-fix: move "async" after modifiers (export/default/...), and wrap declared
// return types of async functions in Promise<...>.
const ts = require('typescript');
const fs = require('fs');

for (const file of process.argv.slice(2)) {
  let src = fs.readFileSync(file, 'utf8');
  let changed = false;
  // 1) textual fix for misplaced async before modifiers
  const re = /\basync ((?:(?:export|default|public|private|protected|static|readonly)\s+)+)(?=(function|[A-Za-z_$]))/g;
  const fixed = src.replace(re, (m, mods) => `${mods}async `).replace(/\basync async\b/g, 'async');
  if (fixed !== src) { src = fixed; changed = true; }

  // 2) Promise-wrap return types of async functions
  const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const edits = [];
  const visit = (n) => {
    if ((ts.isFunctionDeclaration(n) || ts.isArrowFunction(n) || ts.isFunctionExpression(n) || ts.isMethodDeclaration(n)) &&
        n.modifiers?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword) && n.type) {
      const t = n.type;
      const isPromise = ts.isTypeReferenceNode(t) && ts.isIdentifier(t.typeName) && t.typeName.text === 'Promise';
      if (!isPromise) edits.push({ s: t.getStart(sf), e: t.end, text: `Promise<${src.slice(t.getStart(sf), t.end)}>` });
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  edits.sort((a, b) => b.s - a.s);
  // skip nested (inner edits inside an outer edit range)
  let lastS = Infinity;
  for (const e of edits) {
    if (e.e > lastS) continue;
    src = src.slice(0, e.s) + e.text + src.slice(e.e);
    lastS = e.s;
    changed = true;
  }
  if (changed) { fs.writeFileSync(file, src); console.log('fixed', file); }
}
