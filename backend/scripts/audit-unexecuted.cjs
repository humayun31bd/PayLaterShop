// Finds Drizzle query builders used as bare expression statements (never executed),
// e.g. `tx.insert(t).values(...)` without await. Lists, and with --fix adds `await`
// (marking enclosing function async). Uses the type checker: type name contains
// Pg*Base/QueryPromise.
const ts = require('typescript');
const path = require('path');
const fs = require('fs');
const FIX = process.argv.includes('--fix');

const cfgPath = ts.findConfigFile(process.cwd(), ts.sys.fileExists, 'tsconfig.json');
const cfg = ts.parseJsonConfigFileContent(ts.readConfigFile(cfgPath, ts.sys.readFile).config, ts.sys, path.dirname(cfgPath));
const program = ts.createProgram(cfg.fileNames, cfg.options);
const checker = program.getTypeChecker();

const isBuilder = (t) => {
  const s = checker.typeToString(t);
  return /^(Pg(Insert|Update|Delete|Select)[A-Za-z]*|PgRelationalQuery|PgRaw|QueryPromise)\b/.test(s) ||
    /Omit<Pg(Insert|Update|Delete|Select)/.test(s);
};
const isFn = (p) => ts.isArrowFunction(p) || ts.isFunctionDeclaration(p) || ts.isFunctionExpression(p) || ts.isMethodDeclaration(p);
const hasAsync = (fn) => !!fn.modifiers?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword);
function enclosingFn(node) { let p = node.parent; while (p) { if (isFn(p)) return p; p = p.parent; } return null; }
const fnStart = (fn, sf) => { const m = (fn.modifiers || []).filter((x) => x.kind !== ts.SyntaxKind.Decorator); return m.length ? m[m.length - 1].end + 1 : fn.getStart(sf); };

const byFile = new Map();
for (const sf of program.getSourceFiles()) {
  if (sf.isDeclarationFile || sf.fileName.includes('node_modules')) continue;
  const visit = (n) => {
    if (ts.isExpressionStatement(n)) {
      let e = n.expression;
      while (ts.isParenthesizedExpression(e)) e = e.expression;
      if (!ts.isAwaitExpression(e) && ts.isCallExpression(e) && isBuilder(checker.getTypeAtLocation(e))) {
        const rel = path.relative(process.cwd(), sf.fileName);
        console.log(`${rel}:${sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1}  ${e.getText(sf).replace(/\s+/g, ' ').slice(0, 100)}`);
        if (!byFile.has(sf.fileName)) byFile.set(sf.fileName, { sf, nodes: [] });
        byFile.get(sf.fileName).nodes.push(e);
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
}
if (FIX) {
  for (const [file, { sf, nodes }] of byFile) {
    let src = fs.readFileSync(file, 'utf8');
    const edits = [];
    const fns = new Set();
    for (const e of nodes) {
      edits.push({ pos: e.getStart(sf), text: 'await ' });
      const fn = enclosingFn(e); if (fn && !hasAsync(fn)) fns.add(fn);
    }
    for (const fn of fns) edits.push({ pos: fnStart(fn, sf), text: 'async ' });
    edits.sort((a, b) => b.pos - a.pos);
    for (const x of edits) src = src.slice(0, x.pos) + x.text + src.slice(x.pos);
    fs.writeFileSync(file, src);
  }
  console.log('fixed files:', byFile.size);
}
