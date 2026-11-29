#!/bin/bash
set -uo pipefail
APP=/home/intelligenterp-erp/htdocs/backend-pg
NB=/home/jcodeagent/.nvm/versions/node/v22.23.5/bin
cd $APP
pkill -u jcodeagent -f 'next start -p 3002' 2>/dev/null; sleep 1
sudo -u jcodeagent -H env PATH=$NB:/usr/bin:/bin NODE_ENV=production bash -c "cd $APP && nohup npx next start -p 3002 > /tmp/erp-pg-3002.log 2>&1 &"
for i in $(seq 1 30); do curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:3002/api/v1/health | grep -q 200 && break; sleep 1; done
echo "health: $(curl -s http://127.0.0.1:3002/api/v1/health | head -c 300)"
PW=$(cat /root/.erp_pg_pass)
sudo -u jcodeagent -H env PATH=$NB:/usr/bin:/bin BASE_URL=http://127.0.0.1:3002 DATABASE_URL="postgresql://erp:$PW@127.0.0.1:5432/erp" bash -c "cd $APP && set -a && . ./.env && set +a && npx tsx scripts/smoke-pg.ts 2>&1 | grep -v ' OK ' | tail -30"
echo "== server errors"; grep -iE 'error|exception' /tmp/erp-pg-3002.log | sort | uniq -c | sort -rn | head -20
