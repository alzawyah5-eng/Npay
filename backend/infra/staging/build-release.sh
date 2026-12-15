#!/usr/bin/env bash
# Build a Linux artifact from the selected Git commit; write it outside the checkout.
set -euo pipefail
[[ "$(uname -sm)" == "Linux x86_64" && $(node -p 'process.versions.node.split(".")[0]') == 24 ]]
commit=$(git rev-parse --verify "${1:-HEAD}^{commit}")
export NPAY_RELEASE_COMMIT="$commit" SOURCE_DATE_EPOCH="$(git show -s --format=%ct "$commit")"
export NEXT_TELEMETRY_DISABLED=1
output=$(realpath -m "${2:?Pass a new absolute output tar.gz path}")
[[ ! -e "$output" ]]
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
git archive "$commit" backend master-admin | tar -x -C "$work"
(
  cd "$work/backend"
  npm ci --include=dev
  npm run build
)
(
  cd "$work/master-admin"
  npm ci --include=dev
  NEXT_PUBLIC_NPAY_STAGING=true NPAY_SAME_ORIGIN_PROXY=true npm run build
)
if [[ ${NPAY_TEST_RELEASE:-0} == 1 ]]; then
  (cd "$work/master-admin" && npm exec -- playwright install --with-deps chromium)
  node "$work/backend/tests/integration/aws-staging.mjs"
fi
(cd "$work/backend" && npm prune --omit=dev --ignore-scripts)
(cd "$work/master-admin" && npm prune --omit=dev --ignore-scripts)
cd "$work"
printf '%s\n' "$commit" > RELEASE_COMMIT
tar --sort=name --mtime="@$SOURCE_DATE_EPOCH" --owner=0 --group=0 --numeric-owner \
  --exclude='*/.next/cache' --exclude='*/.next/diagnostics' --exclude='*/.next/trace*' \
  --exclude='*.bak' --exclude='*.backup' \
  -czf "$output" RELEASE_COMMIT backend/{dist,node_modules,package.json,api/package.json,worker/package.json} \
  backend/database/*.mjs backend/database/fixtures backend/database/accounts/[0-9]*.sql backend/database/dedicated/[0-9]*.sql \
  backend/database/dedicated/manifest.json backend/scripts/staging \
  backend/scripts/local/{bootstrap-dedicated,dedicated-container}.mjs backend/infra/staging \
  master-admin/{.next,node_modules,public,package.json,next.config.mjs}
test "$(tar -xOzf "$output" RELEASE_COMMIT)" = "$commit"
sha256sum "$output"
