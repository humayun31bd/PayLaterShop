#!/bin/bash
# Swap only the Angular build. Expects /tmp/pls-web.tgz
set -euo pipefail
U=plsarggbd; R=/home/$U/htdocs/paylatershop.arggbd.com
tar czf /root/backups/pls-web-$(date +%Y%m%d-%H%M%S).tgz -C $R/web dist
rm -rf $R/web/dist.new && mkdir -p $R/web/dist.new && tar xzf /tmp/pls-web.tgz -C $R/web/dist.new
rm -rf $R/web/dist && mv $R/web/dist.new/dist $R/web/dist && rm -rf $R/web/dist.new
chown -R $U:$U $R/web
su - $U -c "pm2 restart pls-web" >/dev/null
sleep 4
curl -s -o /dev/null -w "web %{http_code}\n" -H "Host: paylatershop.arggbd.com" http://127.0.0.1:3030/auth/login
rm -f /tmp/pls-web.tgz
