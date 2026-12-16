#!/usr/bin/env bash
# Executed by SSM on the initialized staging instance.
set -euo pipefail
bucket=${1:?}
commit=${2:?}
digest=${3:?}
[[ "$commit" =~ ^[a-f0-9]{40}$ && "$digest" =~ ^[a-f0-9]{64}$ ]]
base=/opt/npay
exec 9>/run/lock/npay-staging-release.lock
flock -w 60 9
previous=$(readlink -e "$base/current")
[[ -L "$base/current" && -d "$previous" ]]
install -d -m 0755 "$base/releases"
work=$(mktemp -d "$base/releases/.deploy.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
release="$base/releases/$commit-$digest"
if [[ ! -d "$release" ]]; then
  aws s3 cp "s3://$bucket/releases/$commit/$digest.tar.gz" "$work/release.tar.gz" --only-show-errors --region eu-north-1
  echo "$digest  $work/release.tar.gz" | sha256sum --check --status
  mkdir -m 0755 "$work/tree"
  tar --no-same-owner -xzf "$work/release.tar.gz" -C "$work/tree"
  [[ $(cat "$work/tree/RELEASE_COMMIT") == "$commit" ]]
  install -d -o npay-web -g npay-web -m 0700 "$work/tree/master-admin/.next/cache"
  mv -T "$work/tree" "$release"
fi
switch_to() {
  ln -s "$1" "$work/current"
  mv -Tf "$work/current" "$base/current"
}
restart() {
  systemctl restart npay-api npay-worker npay-web
}
healthy() {
  for attempt in {1..30}; do
    if systemctl is-active --quiet npay-api && systemctl is-active --quiet npay-worker &&
       systemctl is-active --quiet npay-web &&
       [[ $(curl -s -o /dev/null -w '%{http_code}' --max-time 3 http://127.0.0.1:4100/v1/admin/me) == 401 ]] &&
       [[ $(curl -s -o /dev/null -w '%{http_code}' --max-time 3 http://127.0.0.1:4300/) == 200 ]]; then
      return 0
    fi
    sleep 2
  done
  return 1
}
diagnose() {
  echo "API status: $(curl -s -o /dev/null -w '%{http_code}' --max-time 3 http://127.0.0.1:4100/v1/admin/me || true)"
  echo "Dashboard status: $(curl -s -o /dev/null -w '%{http_code}' --max-time 3 http://127.0.0.1:4300/ || true)"
  systemctl --no-pager --full status npay-api npay-worker npay-web || true
  journalctl --no-pager -n 40 -u npay-api -u npay-worker -u npay-web || true
  tail -n 100 /var/log/npay/api.log || true
}
switch_to "$release"
if restart && healthy; then
  echo "Activated $commit"
else
  echo "Activation failed. Restoring previous application release." >&2
  diagnose >&2
  switch_to "$previous"
  restart && healthy || echo "Previous release also failed health checks." >&2
  exit 1
fi
