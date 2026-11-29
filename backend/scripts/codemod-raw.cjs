// Codemod pass for the benefits/recruitment modules that use the better-sqlite3 raw API.
//  - await every  <expr>.prepare(...).get|all|run(...)
//  - await every  <expr>.transaction(fn)(...)  and make fn async
//  - await calls to functions in --async-names (comma list), i.e. helpers that became async
//  - mark enclosing functions async
// Usage: node codemod-raw.cjs --async-names a,b,c file...
const ts = require('typescript');
const fs = require('fs');

const argv = process.argv.slice(2);
let asyncNames = new Set();
const files = [];
const GENERIC = new Set(['all', 'run', 'get', 'q', 'one', 'tx', 'body', 'apply', 'resolve', 'group', 'upload', 'map', 'filter', 'find', 'then', 'catch', 'push', 'set', 'has', 'delete', 'query', 'exec', 'execute', 'transaction', 'prepare', 'json', 'parse', 'stringify', 'handler', 'modify', 'cancel', 'reject', 'approve', 'notify', 'calculate', 'employees', 'ledger', 'balances', 'grouped', 'settle', 'repay', 'disburse']);
// Names that are generic but safe when called as a bare identifier imported/declared in benefits/recruitment
const BARE_OK = new Set(['approve', 'reject', 'cancel', 'modify', 'notify', 'calculate', 'employees', 'ledger', 'balances', 'grouped', 'settle', 'repay', 'disburse']);
const readList = (p) => fs.readFileSync(p, 'utf8').split(/[\r\n,]+/).map((s) => s.trim()).filter(Boolean);
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === '--async-names') { asyncNames = new Set(argv[++i].split(',').filter(Boolean)); continue; }
  if (argv[i] === '--async-names-file') { asyncNames = new Set(readList(argv[++i])); continue; }
  if (argv[i] === '--files-file') { files.push(...readList(argv[++i])); continue; }
  files.push(argv[i]);
}

const isFn = (p) => ts.isArrowFunction(p) || ts.isFunctionDeclaration(p) || ts.isFunctionExpression(p) || ts.isMethodDeclaration(p);
const hasAsync = (fn) => !!fn.modifiers?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword);
function enclosingFn(node) { let p = node.parent; while (p) { if (isFn(p)) return p; p = p.parent; } return null; }
function isAwaited(node) {
  let p = node.parent;
  while (p && ts.isParenthesizedExpression(p)) p = p.parent;
  return p && ts.isAwaitExpression(p);
}
function calleeName(call) {
  const e = call.expression;
  if (ts.isIdentifier(e)) return e.text;
  if (ts.isPropertyAccessExpression(e)) return e.name.text;
  return null;
}

const fnStart = (fn, sf) => {
  const mods = (fn.modifiers || []).filter((m) => m.kind !== ts.SyntaxKind.Decorator);
  if (!mods.length) return fn.getStart(sf);
  return mods[mods.length - 1].end + 1; // after the last modifier + space
};
let total = 0;
const newlyAsync = new Set();
for (const file of files) {
  const src = fs.readFileSync(file, 'utf8');
  const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const edits = [];
  const asyncFns = new Set();
  let seq = 0;
  const ins = (pos, text, order) => edits.push({ pos, text, order: order ?? seq++ });

  function needsAwait(call) {
    const e = call.expression;
    if (ts.isPropertyAccessExpression(e) && ['get', 'all', 'run'].includes(e.name.text)) {
      const inner = e.expression;
      if (ts.isCallExpression(inner) && ts.isPropertyAccessExpression(inner.expression) && inner.expression.name.text === 'prepare') return true;
      // stmt variable: const stmt = db().prepare(...); stmt.run(...)
      if (ts.isIdentifier(inner) && /stmt|Stmt|insert|update|ins|upd|sel|q$/i.test(inner.text)) return true;
    }
    // db().transaction(fn)(...)
    if (ts.isCallExpression(e) && ts.isPropertyAccessExpression(e.expression) && e.expression.name.text === 'transaction') return true;
    const name = calleeName(call);
    if (name && asyncNames.has(name)) {
      if (!GENERIC.has(name)) return true;
      // generic names: only bare calls (e.g. approve(...)) or module-namespace calls (svc.approve, pf.calculate)
      if (BARE_OK.has(name) && ts.isIdentifier(call.expression)) return true;
      if (BARE_OK.has(name) && ts.isPropertyAccessExpression(call.expression) && ts.isIdentifier(call.expression.expression) && /^(svc|service|pf|gratuity|loans|reports|benefits|rec|recruitment)$/i.test(call.expression.expression.text)) return true;
      return false;
    }
    return false;
  }

  function visit(node) {
    if (ts.isCallExpression(node)) {
      // transaction(fn): make fn async
      if (ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'transaction' && node.arguments[0] && isFn(node.arguments[0]) && !hasAsync(node.arguments[0])) {
        ins(node.arguments[0].getStart(sf), 'async ', 1e9);
      }
      if (needsAwait(node) && !isAwaited(node)) {
        ins(node.getStart(sf), '(await ', -1e9 + seq++);
        ins(node.end, ')');
        const fn = enclosingFn(node);
        if (fn && !hasAsync(fn)) asyncFns.add(fn);
      }
    }
    ts.forEachChild(node, visit);
  }
  ts.forEachChild(sf, visit);

  for (const fn of asyncFns) {
    if (edits.some((e) => e.pos === fnStart(fn, sf) && e.text === 'async ')) continue;
    ins(fnStart(fn, sf), 'async ', 1e9);
    // record names of functions that became async so callers can be updated
    let name = null;
    if (fn.name && ts.isIdentifier(fn.name)) name = fn.name.text;
    else if (fn.parent && ts.isVariableDeclaration(fn.parent) && ts.isIdentifier(fn.parent.name)) name = fn.parent.name.text;
    else if (fn.parent && ts.isPropertyAssignment(fn.parent) && ts.isIdentifier(fn.parent.name)) name = fn.parent.name.text;
    if (name) newlyAsync.add(name);
  }
  edits.sort((a, b) => b.pos - a.pos || b.order - a.order);
  // Report every async function declared in the raw-SQL modules (idempotent reruns).
  if (/[\\/]lib[\\/](benefits|recruitment)[\\/]/.test(file)) {
    const walk = (n) => {
      if (isFn(n) && (hasAsync(n) || asyncFns.has(n))) {
        let name = null;
        if (n.name && ts.isIdentifier(n.name)) name = n.name.text;
        else if (n.parent && ts.isVariableDeclaration(n.parent) && ts.isIdentifier(n.parent.name)) name = n.parent.name.text;
        if (name && !['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(name)) newlyAsync.add(name);
      }
      ts.forEachChild(n, walk);
    };
    walk(sf);
  }
  let out = src;
  for (const e of edits) out = out.slice(0, e.pos) + e.text + out.slice(e.pos);
  if (edits.length) { fs.writeFileSync(file, out); total += edits.length; console.error(`${edits.length}\t${file}`); }
}
console.error('total edits', total);
console.log([...newlyAsync].join(','));
