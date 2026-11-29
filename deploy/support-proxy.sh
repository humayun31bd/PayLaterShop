set -e
D=paylatershop.arggbd.com
V=/etc/nginx/sites-enabled/$D.conf
cp -a $V /root/backups/$D.conf.pre-support
python3 - "$V" <<'PY'
import sys
p=sys.argv[1]; s=open(p).read()
if 'PLS-SUPPORT' not in s:
    block='''# PLS-SUPPORT: shared ARGG support center, same-origin
  location = /support-widget.js {
    proxy_pass https://support.arggbd.com/widget.js;
    proxy_set_header Host support.arggbd.com;
    proxy_ssl_server_name on;
  }
  location /support-api/ {
    proxy_pass https://support.arggbd.com/;
    proxy_set_header Host support.arggbd.com;
    proxy_ssl_server_name on;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_read_timeout 120s;
  }
  '''
    i=s.find('# PLS-API')
    s=s[:i]+block+s[i:]
    open(p,'w').write(s)
PY
nginx -t 2>&1 | tail -1 && systemctl reload nginx || { cp /root/backups/$D.conf.pre-support $V; systemctl reload nginx; echo REVERTED; exit 1; }
curl -s -o /dev/null -w "widget %{http_code}\n" https://$D/support-widget.js
curl -s "https://$D/support-api/api/v1/widget/config?assistant_id=paylatershop" | head -c 150; echo
