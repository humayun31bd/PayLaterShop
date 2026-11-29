// Finds remaining calls to .get()/.all()/.run()/.values() on Drizzle PG query builders
// (SQLite-only executors) using the type checker; --fix rewrites them like codemod-pg.
const ts = require('typescript');
const path = require('path');
const fs = require('fs');
const FIX = process.argv.includes('--fix');

const cfgPath = ts.findConfigFile(process.cwd(), ts.sys.fileExists, 'tsconfig.json');
const cfg = ts.parseJsonConfigFileContent(ts.readConfigFile(cfgPath, ts.sys.readFile).config, ts.sys, path.dirname(cfgPath));
const program = ts.createProgram(cfg.fileNames, cfg.options);
const checker = program.getTypeChecker();
const isFn = (p) => ts.isArrowFunction(p) || ts.isFunctionDeclaration(p) || ts.isFunctionExpression(p) || ts.isMethodDeclaration(p);
const hasAsync = (fn) => !!fn.modifiers?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword);
function enclosingFn(node) { let p = node.parent; while (p) { if (isFn(p)) return p; p = p.parent; } return null; }
const fnStart = (fn, sf) => { const m = (fn.modifiers || []).filter((x) => x.kind !== ts.SyntaxKind.Decorator); return m.length ? m[m.length - 1].end + 1 : fn.getStart(sf); };

const typeStr = (n) => checker.typeToString(checker.getTypeAtLocation(n), undefined, ts.TypeFormatFlags.NoTruncation);
const looksLikeBuilder = (n) => {
  const s = typeStr(n);
  return /\bPg(Select|Insert|Update|Delete|Raw|RelationalQuery|CountBuilder)/.test(s) || /QueryPromise/.test(s) || (s === 'any');
};
const looksLikeDbish = (n) => {
  // receiver chain starts at an identifier whose type is a drizzle db/tx, or any (untyped tx/db param)
  let e = n;
  while (ts.isPropertyAccessExpression(e) || ts.isCallExpression(e) || ts.isParenthesizedExpression(e) || ts.isNonNullExpression(e) || ts.isAsExpression(e)) e = e.expression;
  if (!ts.isIdentifier(e)) return false;
  const s = typeStr(e);
  return /NodePgDatabase|PgTransaction|PgDatabase/.test(s) || (s === 'any' && /db|tx|client|trx|conn|runner|database/i.test(e.text));
};

const hits = new Map();
for (const sf of program.getSourceFiles()) {
  if (sf.isDeclarationFile || sf.fileName.includes('node_modules')) continue;
  const visit = (n) => {
    if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && ['get', 'all', 'run'].includes(n.expression.name.text) && n.arguments.length === 0) {
      const recv = n.expression.expression;
      if (!ts.isIdentifier(recv) && looksLikeDbish(recv) && looksLikeBuilder(recv)) {
        const rel = path.relative(process.cwd(), sf.fileName);
        console.log(`${rel}:${sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1}  .${n.expression.name.text}()  ${recv.getText(sf).replace(/\s+/g, ' ').slice(0, 80)}`);
        if (!hits.has(sf.fileName)) hits.set(sf.fileName, { sf, nodes: [] });
        hits.get(sf.fileName).nodes.push(n);
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
}
if (FIX) {
  for (const [file, { sf, nodes }] of hits) {
    let src = fs.readFileSync(file, 'utf8');
    const edits = [];
    const fns = new Set();
    let seq = 0;
    for (const n of nodes) {
      const recv = n.expression.expression;
      const name = n.expression.name.text;
      edits.push({ pos: recv.getStart(sf), del: 0, text: '(await ', order: -1e9 + seq++ });
      edits.push({ pos: recv.end, del: n.end - recv.end, text: name === 'get' ? ')[0]' : ')', order: seq++ });
      const fn = enclosingFn(n); if (fn && !hasAsync(fn)) fns.add(fn);
    }
    for (const fn of fns) edits.push({ pos: fnStart(fn, sf), del: 0, text: 'async ', order: 1e9 });
    edits.sort((a, b) => b.pos - a.pos || b.order - a.order);
    for (const e of edits) src = src.slice(0, e.pos) + e.text + src.slice(e.pos + e.del);
    fs.writeFileSync(file, src);
  }
  console.log('fixed files', hits.size);
}
console.log('total', [...hits.values()].reduce((a, h) => a + h.nodes.length, 0));
