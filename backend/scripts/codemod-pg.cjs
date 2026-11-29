// AST codemod: convert better-sqlite3 style Drizzle calls to async node-postgres style.
//   X.get()   -> (await X)[0]
//   X.all()   -> (await X)
//   X.run()   -> (await X)
//   db.get(q) -> (await db.execute(q)).rows[0]   (all -> .rows, run -> result)
//   db.transaction((tx) => {...}) -> (await db.transaction(async (tx) => {...}))
// Enclosing functions are marked async. Uses positional edits so nesting composes.
const ts = require('typescript');
const fs = require('fs');

const DB_ROOTS = /^(db|tx|trx|database)$/;

function rootIdent(expr) {
  let e = expr;
  while (e) {
    if (ts.isIdentifier(e)) return e.text;
    if (ts.isPropertyAccessExpression(e) || ts.isCallExpression(e) || ts.isParenthesizedExpression(e) || ts.isNonNullExpression(e) || ts.isAwaitExpression(e) || ts.isAsExpression(e)) {
      e = e.expression;
      continue;
    }
    return null;
  }
  return null;
}
const isFn = (p) => ts.isArrowFunction(p) || ts.isFunctionDeclaration(p) || ts.isFunctionExpression(p) || ts.isMethodDeclaration(p);
function enclosingFn(node) {
  let p = node.parent;
  while (p) { if (isFn(p)) return p; p = p.parent; }
  return null;
}
const hasAsync = (fn) => !!fn.modifiers?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword);

function processFile(file) {
  const src = fs.readFileSync(file, 'utf8');
  const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  // edit: {pos, del, text, order}; inserts at same pos: lower order applied last (ends up first)
  const edits = [];
  const asyncFns = new Set();
  let seq = 0;
  const ins = (pos, text, order) => edits.push({ pos, del: 0, text, order: order ?? seq++ });
  const rep = (pos, end, text) => edits.push({ pos, del: end - pos, text, order: seq++ });

  function markAsync(node) { const fn = enclosingFn(node); if (fn && !hasAsync(fn)) asyncFns.add(fn); }

  function visit(node) {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const pa = node.expression;
      const name = pa.name.text;
      const recv = pa.expression;
      const root = rootIdent(recv);
      const dbRooted = root && DB_ROOTS.test(root);
      if (['get', 'all', 'run'].includes(name) && dbRooted) {
        if (node.arguments.length === 0 && !ts.isIdentifier(recv)) {
          // (await RECV)[0]
          ins(recv.getStart(sf), '(await ', -1e9 + seq++);
          rep(pa.expression.end, node.end, name === 'get' ? ')[0]' : ')');
          markAsync(node);
        } else if (node.arguments.length === 1 && ts.isIdentifier(recv)) {
          ins(node.getStart(sf), '(await ', -1e9 + seq++);
          rep(pa.name.getStart(sf), pa.name.end, 'execute');
          ins(node.end, name === 'get' ? ')).rows[0]' : name === 'all' ? ')).rows' : '))');
          // close paren for (await ...: we used "))" pattern: '(await db.execute(q))' + suffix
          edits[edits.length - 1].text = name === 'get' ? ').rows[0]' : name === 'all' ? ').rows' : ')';
          markAsync(node);
        }
      } else if (name === 'transaction' && dbRooted && node.arguments.length >= 1) {
        const cb = node.arguments[0];
        if ((ts.isArrowFunction(cb) || ts.isFunctionExpression(cb)) && !hasAsync(cb)) {
          ins(cb.getStart(sf), 'async ');
          if (!(node.parent && ts.isAwaitExpression(node.parent))) {
            ins(node.getStart(sf), '(await ', -1e9 + seq++);
            ins(node.end, ')');
            markAsync(node);
          }
          asyncFns.delete(cb);
        }
      }
    }
    ts.forEachChild(node, visit);
  }
  ts.forEachChild(sf, visit);

  for (const fn of asyncFns) {
    if (hasAsync(fn)) continue;
    // callbacks already given 'async ' via transaction handling are skipped above
    const already = edits.some((e) => e.pos === fn.getStart(sf) && e.text === 'async ');
    if (!already) ins(fn.getStart(sf), 'async ', 1e9);
  }

  // Apply from the end. For equal pos, apply higher order first so lower order ends up leftmost.
  edits.sort((a, b) => b.pos - a.pos || b.order - a.order);
  let out = src;
  for (const e of edits) out = out.slice(0, e.pos) + e.text + out.slice(e.pos + e.del);
  return { out, count: edits.length };
}

let total = 0;
for (const f of process.argv.slice(2)) {
  const { out, count } = processFile(f);
  if (count > 0) {
    fs.writeFileSync(f, out);
    total += count;
    console.log(`${count}\t${f}`);
  }
}
console.log('total edits', total);
