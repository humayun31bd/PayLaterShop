// Reports (does not edit):
//  1. Expression statements that call a known-async function without await (floating promises)
//  2. `if (asyncFn(...))` / `!asyncFn(...)` conditions without await
//  3. SQLite-only SQL inside template/string literals
// Uses the TypeScript type checker for (1)/(2).
const ts = require('typescript');
const path = require('path');

const cfgPath = ts.findConfigFile(process.cwd(), ts.sys.fileExists, 'tsconfig.json');
const cfg = ts.parseJsonConfigFileContent(ts.readConfigFile(cfgPath, ts.sys.readFile).config, ts.sys, path.dirname(cfgPath));
const program = ts.createProgram(cfg.fileNames, cfg.options);
const checker = program.getTypeChecker();

const SQLITE_SQL = [
  [/\bstrftime\s*\(/i, 'strftime()'],
  [/\bjulianday\s*\(/i, 'julianday()'],
  [/\bdatetime\s*\(/i, 'datetime()'],
  [/\bdate\s*\(\s*'now'/i, "date('now')"],
  [/\bIFNULL\s*\(/i, 'IFNULL()'],
  [/\bGROUP_CONCAT\s*\(/i, 'GROUP_CONCAT()'],
  [/\bINSERT\s+OR\s+(IGNORE|REPLACE)\b/i, 'INSERT OR IGNORE/REPLACE'],
  [/\bPRAGMA\b/i, 'PRAGMA'],
  [/\bsqlite_master\b/i, 'sqlite_master'],
  [/\blast_insert_rowid\s*\(/i, 'last_insert_rowid()'],
  [/\bAUTOINCREMENT\b/i, 'AUTOINCREMENT'],
  [/\bsubstr\s*\(/i, 'substr() (ok in pg, check arg types)'],
  [/\binstr\s*\(/i, 'instr()'],
  [/\bCAST\s*\([^)]*\bAS\s+REAL\b/i, 'CAST AS REAL'],
  [/=\s*1\b.*\bis_[a-z_]+|\bis_[a-z_]+\s*=\s*[01]\b/i, 'boolean compared to 0/1'],
];

const isPromiseType = (t) => {
  if (!t) return false;
  if (t.isUnion && t.isUnion()) return t.types.some(isPromiseType);
  const s = t.getSymbol();
  return !!s && (s.getName() === 'Promise' || s.getName() === 'PromiseLike');
};

const out = { floating: [], cond: [], sql: [] };
for (const sf of program.getSourceFiles()) {
  if (sf.isDeclarationFile || sf.fileName.includes('node_modules')) continue;
  if (!/[\\/](src|scripts)[\\/]/.test(sf.fileName)) continue;
  const rel = path.relative(process.cwd(), sf.fileName);
  const loc = (n) => `${rel}:${sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1}`;
  const visit = (n) => {
    if (ts.isExpressionStatement(n)) {
      let e = n.expression;
      while (ts.isParenthesizedExpression(e)) e = e.expression;
      if (ts.isCallExpression(e) && !ts.isAwaitExpression(e)) {
        const t = checker.getTypeAtLocation(e);
        if (isPromiseType(t)) {
          const txt = e.getText(sf).replace(/\s+/g, ' ').slice(0, 110);
          if (!/\.(then|catch|finally)\(/.test(txt) && !/^void /.test(n.getText(sf))) out.floating.push(`${loc(n)}  ${txt}`);
        }
      }
    }
    if ((ts.isIfStatement(n) || ts.isWhileStatement(n) || ts.isConditionalExpression(n)) ) {
      const c = ts.isConditionalExpression(n) ? n.condition : n.expression;
      const t = checker.getTypeAtLocation(c);
      if (isPromiseType(t)) out.cond.push(`${loc(c)}  ${c.getText(sf).slice(0, 110)}`);
    }
    if (ts.isPrefixUnaryExpression(n) && n.operator === ts.SyntaxKind.ExclamationToken) {
      const t = checker.getTypeAtLocation(n.operand);
      if (isPromiseType(t)) out.cond.push(`${loc(n)}  ${n.getText(sf).slice(0, 110)}`);
    }
    if (ts.isNoSubstitutionTemplateLiteral(n) || ts.isTemplateExpression(n) || ts.isStringLiteral(n)) {
      const txt = n.getText(sf);
      if (/\b(SELECT|INSERT|UPDATE|DELETE|CREATE|ALTER)\b/i.test(txt)) {
        for (const [re, label] of SQLITE_SQL) if (re.test(txt)) out.sql.push(`${loc(n)}  [${label}]`);
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
}
const uniq = (a) => [...new Set(a)];
console.log(`== floating promises (${out.floating.length})`); uniq(out.floating).forEach((l) => console.log(l));
console.log(`== promise used as condition (${out.cond.length})`); uniq(out.cond).forEach((l) => console.log(l));
console.log(`== SQLite-only SQL (${out.sql.length})`); uniq(out.sql).forEach((l) => console.log(l));
