#!/usr/bin/env bash
# Run as root on a fresh dedicated Ubuntu 24.04 Npay host after staging the release and TLS certificate.
set -euo pipefail
source /etc/os-release
[[ "$ID" == ubuntu && "$VERSION_ID" == 24.04 && "$EUID" == 0 ]]
: "${AWS_REGION:?Set AWS_REGION to the staging stack region}"
[[ "$AWS_REGION" =~ ^[a-z0-9-]+$ ]]
src=/opt/npay/current/backend/infra/staging
test -s /etc/npay/tls/fullchain.pem && test -s /etc/npay/tls/privkey.pem
test -x /usr/local/bin/node && [[ $(/usr/local/bin/node -p 'process.versions.node.split(".")[0]') == 24 ]]
command -v aws nginx curl >/dev/null
test -x /opt/aws/amazon-cloudwatch-agent/bin/amazon-cloudwatch-agent-ctl
install -d -m 0755 /etc/npay /var/log/npay /var/www/acme
curl --fail --silent --show-error --location --proto '=https' --proto-redir '=https' \
  "https://truststore.pki.rds.amazonaws.com/$AWS_REGION/$AWS_REGION-bundle.pem" -o /etc/npay/rds-ca.new
openssl crl2pkcs7 -nocrl -certfile /etc/npay/rds-ca.new | openssl pkcs7 -print_certs -noout >/dev/null
chmod 0644 /etc/npay/rds-ca.new
mv /etc/npay/rds-ca.new /etc/npay/rds-ca.pem
printf 'AWS_REGION=%s\n' "$AWS_REGION" >/etc/npay/host.env
for service in api worker web; do
  id "npay-$service" >/dev/null 2>&1 || useradd --system --no-create-home --shell /usr/sbin/nologin "npay-$service"
done
install -d -o npay-web -g npay-web -m 0700 /opt/npay/current/master-admin/.next/cache
install -m 0644 "$src"/npay-*.service /etc/systemd/system/
install -m 0644 "$src/logrotate" /etc/logrotate.d/npay
# The packaged default site also binds default_server. Disable only the Ubuntu default symlink.
if [[ -L /etc/nginx/sites-enabled/default && $(readlink -f /etc/nginx/sites-enabled/default) == /etc/nginx/sites-available/default ]]; then
  unlink /etc/nginx/sites-enabled/default
fi
install -m 0644 "$src/nginx.conf" /etc/nginx/sites-available/npay
ln -sfn /etc/nginx/sites-available/npay /etc/nginx/sites-enabled/npay
nginx -t
systemctl daemon-reload
systemctl enable --now npay-api npay-worker npay-web
systemctl enable --now nginx
systemctl reload nginx
/opt/aws/amazon-cloudwatch-agent/bin/amazon-cloudwatch-agent-ctl -a fetch-config -m ec2 -s -c "file:$src/cloudwatch.json"
for unit in npay-secrets npay-api npay-worker npay-web nginx amazon-cloudwatch-agent; do
  systemctl is-active --quiet "$unit"
done
curl --fail --silent --show-error --retry 10 --retry-connrefused \
  --retry-delay 1 http://127.0.0.1:4100/v1/health >/dev/null
