// Build artifacts are expected to exist already (backend .next, frontend dist). Usage: node deploy/deploy.mjs
import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1');
const s = JSON.parse(readFileSync(join(root, 'deploy/.secrets.json'), 'utf8'));
const key = join(process.env.USERPROFILE, '.ssh', 'vps_83_ed25519');
const host = 'root@83.136.219.88';
const ssh = `ssh -i "${key}" -o BatchMode=yes ${host}`;
const scp = `scp -i "${key}" -o BatchMode=yes`;
const run = (c, o = {}) => execSync(c, { stdio: 'inherit', cwd: root, ...o });
const t = tmpdir();

const env = [
  'NODE_ENV=production',
  `DATABASE_URL=postgresql://paylater:${s.dbPass}@127.0.0.1:5432/paylatershop`,
  `SESSION_SECRET=${s.sessionSecret}`,
  'USE_MOCK_API=false',
  'PORT=3031',
].join('\n') + '\n';
writeFileSync(join(t, 'pls.env'), env);

run(`tar czf "${join(t, 'pls-api.tgz')}" --exclude=.next/cache -C backend .next package.json package-lock.json next.config.mjs drizzle.config.ts tsconfig.json src scripts`);
run(`tar czf "${join(t, 'pls-web.tgz')}" -C frontend dist package.json package-lock.json`);
run(`${scp} "${join(t, 'pls-api.tgz')}" "${join(t, 'pls-web.tgz')}" "${join(t, 'pls.env')}" ${host}:/tmp/`);
run(`${ssh} "bash -s -- '${s.adminPass}'"`, { input: readFileSync(join(root, 'deploy/remote-deploy.sh')), stdio: ['pipe', 'inherit', 'inherit'] });
