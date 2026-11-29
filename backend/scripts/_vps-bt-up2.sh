#!/bin/bash
set -uo pipefail
H=/home/intelligenterp-erp/htdocs/backend
NB=/home/jcodeagent/.nvm/versions/node/v22.23.5/bin
PW=$(cat /root/.erp_pg_pass)
P=$(ss -ltnp | grep ':3002 ' | grep -oP 'pid=\K[0-9]+' | head -1)
[ -n "$P" ] && kill $P && sleep 2
ss -ltnp | grep -q ':3002 ' && { echo "3002 still busy"; exit 1; }
sudo -u jcodeagent -H env PATH=$NB:/usr/bin:/bin NODE_ENV=production DATABASE_URL="postgresql://erp:$PW@127.0.0.1:5432/erp_bt" \
  bash -c "cd $H && setsid nohup $NB/node node_modules/next/dist/bin/next start -p 3002 > /tmp/erp-bt.log 2>&1 < /dev/null &"
for i in $(seq 1 40); do [ "$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:3002/api/v1/health)" = 200 ] && break; sleep 1; done
P=$(ss -ltnp | grep ':3002 ' | grep -oP 'pid=\K[0-9]+' | head -1)
echo "3002 pid=$P db=$(tr '\0' '\n' < /proc/$P/environ | grep '^DATABASE_URL=' | sed 's#.*/##')"
# prove it: a write via 3002 must land in erp_bt, not erp
before=$(sudo -u postgres psql -d erp -tAc "select count(*) from login_attempts")
curl -s -o /dev/null -X POST -H 'content-type: application/json' -d '{"email":"bt-probe@example.com","password":"wrongpass123"}' http://127.0.0.1:3002/api/v1/auth/login
echo "erp login_attempts before=$before after=$(sudo -u postgres psql -d erp -tAc "select count(*) from login_attempts")"
echo "erp_bt bt-probe rows=$(sudo -u postgres psql -d erp_bt -tAc "select count(*) from login_attempts")"
