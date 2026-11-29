#!/bin/bash
# Deploy Paylatershop. Expects /tmp/pls-api.tgz, /tmp/pls-web.tgz, /tmp/pls.env. Args: <adminPass>
set -euo pipefail
ADMIN_PASS="$1"
U=plsarggbd
R=/home/$U/htdocs/paylatershop.arggbd.com
TS=$(date +%Y%m%d-%H%M%S)
[ -d $R/api/.next ] && tar czf /root/backups/pls-$TS.tgz -C $R api/.next web/dist 2>/dev/null || true

# API (Next.js)
tar xzf /tmp/pls-api.tgz -C $R/api
install -m 600 /tmp/pls.env $R/api/.env
# Web (Angular SSR)
rm -rf $R/web/dist && tar xzf /tmp/pls-web.tgz -C $R/web
chown -R $U:$U $R

su - $U -c "cd $R/api && npm ci --omit=dev --ignore-scripts --no-audit --no-fund >/tmp/pls-npm.log 2>&1 || (tail -20 /tmp/pls-npm.log; exit 1)"
su - $U -c "cd $R/api && npm i --no-save --ignore-scripts --no-audit --no-fund drizzle-kit tsx bcrypt >/dev/null 2>&1; npx drizzle-kit push --force 2>&1 | tail -5"
su - $U -c "cd $R/api && npx tsx scripts/ensure-extra-schema.ts 2>&1 | tail -3"
# minimal bootstrap: one tenant + admin (only if no users yet)
su - $U -c "cd $R/api && ADMIN_PASS='$ADMIN_PASS' npx tsx scripts/bootstrap-admin.ts"
su - $U -c "cd $R/web && npm ci --omit=dev --ignore-scripts --no-audit --no-fund >/tmp/pls-web-npm.log 2>&1 || (tail -20 /tmp/pls-web-npm.log; exit 1)"

cat > $R/ecosystem.config.cjs <<EOF
module.exports = { apps: [
  { name: 'pls-api', cwd: '$R/api', script: 'node_modules/next/dist/bin/next', args: 'start -p 3031 -H 127.0.0.1', env: { NODE_ENV: 'production' }, max_memory_restart: '700M' },
  { name: 'pls-web', cwd: '$R/web', script: 'dist/erp-angular/server/server.mjs', env: { NODE_ENV: 'production', PORT: 3030, HOST: '127.0.0.1', NG_ALLOWED_HOSTS: 'paylatershop.arggbd.com' }, max_memory_restart: '400M' },
]};
EOF
chown $U:$U $R/ecosystem.config.cjs
su - $U -c "cd $R && (pm2 describe pls-api >/dev/null 2>&1 && pm2 reload ecosystem.config.cjs || pm2 start ecosystem.config.cjs) && pm2 save" >/dev/null
sleep 10
curl -s -o /dev/null -w "api health %{http_code}\n" http://127.0.0.1:3031/api/v1/health
curl -s -o /dev/null -w "web %{http_code}\n" http://127.0.0.1:3030/auth/login
rm -f /tmp/pls-api.tgz /tmp/pls-web.tgz /tmp/pls.env
echo DEPLOYED
