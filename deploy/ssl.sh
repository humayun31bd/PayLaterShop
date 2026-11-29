set -e
D=paylatershop.arggbd.com
mkdir -p /home/plsarggbd/htdocs/$D/.well-known/acme-challenge && echo ok > /home/plsarggbd/htdocs/$D/.well-known/acme-challenge/t
chown -R plsarggbd:plsarggbd /home/plsarggbd/htdocs/$D/.well-known
curl -s -o /dev/null -w 'acme local %{http_code}\n' -H "Host: $D" http://127.0.0.1/.well-known/acme-challenge/t
clpctl lets-encrypt:install:certificate --domainName=$D
openssl x509 -in /etc/nginx/ssl-certificates/$D.crt -noout -issuer -enddate
rm -f /home/plsarggbd/htdocs/$D/.well-known/acme-challenge/t
