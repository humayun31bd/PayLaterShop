#!/bin/bash
# Provision paylatershop.arggbd.com on CloudPanel VPS. Idempotent.
# Usage: provision.sh <siteUserPass> <dbPass>
set -euo pipefail
SITE_PASS="$1"; DB_PASS="$2"
DOMAIN=paylatershop.arggbd.com
U=plsarggbd
WEB_PORT=3030   # Angular SSR (CloudPanel app port)
API_PORT=3031   # Next.js API
ss -ltn | grep -qE ":($WEB_PORT|$API_PORT)\b" && ! [ -d /home/$U ] && { echo "PORT IN USE"; ss -ltnp | grep -E ":($WEB_PORT|$API_PORT)\b"; exit 1; }
if [ ! -d /home/$U ]; then
  clpctl site:add:nodejs --domainName=$DOMAIN --nodejsVersion=22 --appPort=$WEB_PORT --siteUser=$U --siteUserPassword="$SITE_PASS"
fi
sudo -u postgres psql -v ON_ERROR_STOP=1 <<SQL
do \$\$ begin
  if not exists (select from pg_roles where rolname='paylater') then create role paylater login password '$DB_PASS';
  else alter role paylater password '$DB_PASS'; end if;
end \$\$;
SQL
sudo -u postgres psql -tc "select 1 from pg_database where datname='paylatershop'" | grep -q 1 || sudo -u postgres createdb -O paylater paylatershop
sudo -u postgres psql -d paylatershop -c "create extension if not exists pgcrypto;" >/dev/null
mkdir -p /home/$U/htdocs/$DOMAIN/{api,web}
chown -R $U:$U /home/$U/htdocs/$DOMAIN

# nginx: /api -> Next API, rest -> Angular SSR (CloudPanel default proxies everything to WEB_PORT)
V=/etc/nginx/sites-enabled/$DOMAIN.conf
mkdir -p /root/backups; [ -f /root/backups/$DOMAIN.conf.orig ] || cp -a $V /root/backups/$DOMAIN.conf.orig
python3 - "$V" "$API_PORT" <<'PY'
import sys,re
p,port=sys.argv[1],sys.argv[2]; s=open(p).read()
if 'PLS-API' not in s:
    block=f'''  # PLS-API
  location /api/ {{
    proxy_pass http://127.0.0.1:{port};
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto https;
    proxy_read_timeout 120s;
    client_max_body_size 25m;
  }}
'''
    # insert before the first generic "location / {" in the 443 server
    i=s.find('location / {')
    s=s[:i]+block.lstrip()+'\n  '+s[i:]
# acme challenge must not be redirected to https
old='''  if ($scheme != "https") {
    rewrite ^ https://$host$request_uri permanent;
  }'''
new='''  set $redir_https 0;
  if ($scheme != "https") { set $redir_https 1; }
  if ($uri ~ ^/\\.well-known/acme-challenge/) { set $redir_https 0; }
  if ($redir_https = 1) {
    rewrite ^ https://$host$request_uri permanent;
  }'''
s=s.replace(old,new)
s=s.replace('^/\\\\.well-known/acme-challenge/','^/\\.well-known/acme-challenge/')
open(p,'w').write(s)
PY
if ! grep -q real_ip_header $V && grep -qE 'real_ip_header' /etc/nginx/sites-enabled/arggbd.com.conf; then
  grep -E 'set_real_ip_from|real_ip_header' /etc/nginx/sites-enabled/arggbd.com.conf > /tmp/plscf.inc
  sed -i "\#root /home/$U/htdocs/$DOMAIN;#r /tmp/plscf.inc" $V
fi
nginx -t && systemctl reload nginx || { cp /root/backups/$DOMAIN.conf.orig $V; systemctl reload nginx; echo NGINX_REVERTED; exit 1; }
grep -n 'PLS-API\|proxy_pass\|redir_https' $V | head
echo PROVISIONED
