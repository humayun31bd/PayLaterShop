// Run a legacy better-sqlite3 E2E test against the PostgreSQL backend.
// Rewrites the test's direct DB calls to the async pg compat layer.
// Usage: DATABASE_URL=... node scripts/run-legacy-test-pg.cjs scripts/test-x.mjs <baseUrl>
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const [, , testFile, ...rest] = process.argv;
let src = fs.readFileSync(testFile, 'utf8');

src = src.replace(/import Database from 'better-sqlite3';/, "import { pgCompatDb as Database } from './_pgtest-db.mjs';");
// await every direct .get/.all/.run on prepared statements
src = src.replace(/(?<!await )((?:db|DB)\s*\.prepare\((?:`[^`]*`|'[^']*'|"[^"]*")\)\s*\.(?:get|all|run)\()/g, 'await $1');
src = src.replace(/(?<!await )(db\.close\(\))/g, 'await $1');
// SQLite date helpers used by test fixtures
src = src.replace(/joining_date < strftime\('%s','now','-(\d+) months'\)/g, "joining_date < now() - interval '$1 months'");
src = src.replace(/joining_date < strftime\('%s','(\d{4}-\d{2}-\d{2})'\)/g, "joining_date < '$1'::timestamptz");
// tests refuse to run without SQLITE_DB_PATH
process.env.SQLITE_DB_PATH = process.env.SQLITE_DB_PATH || 'pg';

const out = path.join(path.dirname(testFile), '_pg_' + path.basename(testFile));
fs.writeFileSync(out, src);
const r = spawnSync(process.execPath, [out, ...rest], { stdio: 'inherit', env: process.env });
fs.unlinkSync(out);
process.exit(r.status ?? 1);
