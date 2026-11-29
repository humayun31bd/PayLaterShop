// Rewrites  X.map(async cb)  ->  (await mapSeq(X, async cb))  (also forEach/filter/reduce/some/every/find/flatMap)
// for callbacks that are async in the working tree. Skips calls already inside Promise.all(...).
// Adds the helper import. Prints names of functions that became async.
const ts = require('typescript');
const fs = require('fs');
const path = require('path');

const MAP = { map: 'mapSeq', forEach: 'forEachSeq', filter: 'filterSeq', reduce: 'reduceSeq', some: 'someSeq', every: 'everySeq', find: 'findSeq', flatMap: 'flatMapSeq' };
const isFn = (p) => ts.isArrowFunction(p) || ts.isFunctionDeclaration(p) || ts.isFunctionExpression(p) || ts.isMethodDeclaration(p);
const hasAsync = (fn) => !!fn.modifiers?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword);
function enclosingFn(node) { let p = node.parent; while (p) { if (isFn(p)) return p; p = p.parent; } return null; }
const fnStart = (fn, sf) => {
  const mods = (fn.modifiers || []).filter((m) => m.kind !== ts.SyntaxKind.Decorator);
  return mods.length ? mods[mods.length - 1].end + 1 : fn.getStart(sf);
};
function insidePromiseAll(node) {
  let p = node.parent;
  while (p && (ts.isParenthesizedExpression(p) || ts.isAsExpression(p))) p = p.parent;
  return p && ts.isCallExpression(p) && ts.isPropertyAccessExpression(p.expression) && p.expression.name.text.startsWith('all') &&
    ts.isIdentifier(p.expression.expression) && p.expression.expression.text === 'Promise';
}

const newlyAsync = new Set();
let total = 0;
for (const file of process.argv.slice(2)) {
  let src = fs.readFileSync(file, 'utf8');
  const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const edits = []; // {pos, del, text, order}
  let seq = 0;
  const used = new Set();
  const asyncFns = new Set();
  const visit = (node) => {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && MAP[node.expression.name.text]) {
      const cb = node.arguments[0];
      if (cb && (ts.isArrowFunction(cb) || ts.isFunctionExpression(cb)) && hasAsync(cb) && !insidePromiseAll(node)) {
        const helper = MAP[node.expression.name.text];
        used.add(helper);
        const recv = node.expression.expression;
        // "(await helper(" + RECV + ", " + args + "))"
        edits.push({ pos: recv.getStart(sf), del: 0, text: `(await ${helper}(`, order: -1e9 + seq++ });
        // replace ".map(" with ", "
        const dotPos = recv.end;
        const openParen = src.indexOf('(', node.expression.name.end);
        edits.push({ pos: dotPos, del: openParen + 1 - dotPos, text: ', ', order: seq++ });
        edits.push({ pos: node.end, del: 0, text: ')', order: seq++ });
        const fn = enclosingFn(node);
        if (fn && !hasAsync(fn)) asyncFns.add(fn);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  for (const fn of asyncFns) {
    edits.push({ pos: fnStart(fn, sf), del: 0, text: 'async ', order: 1e9 });
    let name = null;
    if (fn.name && ts.isIdentifier(fn.name)) name = fn.name.text;
    else if (fn.parent && ts.isVariableDeclaration(fn.parent) && ts.isIdentifier(fn.parent.name)) name = fn.parent.name.text;
    if (name) newlyAsync.add(name);
  }
  if (!edits.length) continue;
  edits.sort((a, b) => b.pos - a.pos || b.order - a.order);
  for (const e of edits) src = src.slice(0, e.pos) + e.text + src.slice(e.pos + e.del);
  // import
  const rel = path.relative(path.dirname(file), path.join(__dirname, '..', 'src', 'lib', 'db', 'async-array')).replace(/\\/g, '/');
  const spec = file.includes(`${path.sep}src${path.sep}`) ? '@/lib/db/async-array' : (rel.startsWith('.') ? rel : './' + rel);
  const importLine = `import { ${[...used].sort().join(', ')} } from '${spec}';\n`;
  const existing = new RegExp(`import \\{([^}]*)\\} from '${spec.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}';`);
  if (existing.test(src)) {
    src = src.replace(existing, (m, names) => `import { ${[...new Set([...names.split(',').map((s) => s.trim()).filter(Boolean), ...used])].sort().join(', ')} } from '${spec}';`);
  } else {
    src = importLine + src;
  }
  fs.writeFileSync(file, src);
  total += edits.length;
  console.error(`${edits.length}\t${file}`);
}
console.error('total', total);
console.log([...newlyAsync].join(','));
