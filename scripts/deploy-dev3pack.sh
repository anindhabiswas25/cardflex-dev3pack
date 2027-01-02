#!/usr/bin/env bash
# Redeploy the dev3pack (Byte Arena) stack to the Hostinger VPS: builds the
# four service bundles (esbuild, minified) and the web app (Next standalone,
# public URLs baked in), rsyncs them to /opt/cfarena and restarts the
# cfarena-* services. Never touches the live Card Flex site (/opt/cardflex,
# cardflex-* services). First-time server setup: ops/dev3pack/README.md.
#
# Usage: bash scripts/deploy-dev3pack.sh [--web-only|--services-only|--site-only]
#   --site-only = web app + API; the keeper, arena and bots keep running (no hand is interrupted).
# Env:   SSH_HOST (cardflex-vps), PUBLIC (https://cardflex.live),
#        DEV_ENV (~/.config/cardflex/dev/dev.env: program ID + table addresses;
#        TWA_PACKAGE + TWA_SHA256 for the Android app's assetlinks.json)
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
host="${SSH_HOST:-cardflex-vps}"
public="${PUBLIC:-https://cardflex.live}"
set -a; # shellcheck disable=SC1090
source "${DEV_ENV:-$HOME/.config/cardflex/dev/dev.env}"; set +a
out="$(mktemp -d)"; trap 'rm -rf "$out"' EXIT
mode="${1:-}"
cd "$root"

if [[ "$mode" != "--web-only" ]]; then
  echo "== service bundles"
  mkdir -p "$out/bin" "$out/wasm"
  # The bundles are ESM; some dependencies still use require / __dirname.
  banner='import { createRequire as __cr } from "module"; import { fileURLToPath as __fu } from "url"; import { dirname as __dn } from "path"; const require = __cr(import.meta.url); const __filename = __fu(import.meta.url); const __dirname = __dn(__filename);'
  pairs=(api:services/api/src/main.ts profile-admin:services/api/src/profile-admin.ts)
  [[ "$mode" == "--site-only" ]] || pairs+=(keeper:services/keeper/src/main.ts arena:services/arena/src/main.ts bots:services/arena/src/bots-main.ts)
  for pair in "${pairs[@]}"; do
    pnpm -s dlx esbuild@0.25.10 "${pair#*:}" --bundle --platform=node --format=esm --target=node24 \
      --external:bufferutil --external:utf-8-validate --minify --legal-comments=none --log-level=warning \
      "--banner:js=$banner" --outfile="$out/bin/${pair%%:*}.mjs"
  done
  cp packages/client-sdk/wasm/cf_verify.wasm "$out/wasm/"
fi

if [[ "$mode" != "--services-only" ]]; then
  echo "== web app ($public)"
  # The Tables page's three boards are player tables; the Byte Arena table has no board (name only).
  lobby=$(printf '[{"config":"%s","name":"Amethyst Hall","tier":"Entry","tone":"violet","board":"amethyst"},{"config":"%s","name":"Emerald Court","tier":"Premium","tone":"neon","board":"emerald","hot":true},{"config":"%s","name":"Ruby Throne","tier":"High roller","tone":"ember","board":"ruby"},{"config":"%s","name":"Byte Arena","tier":"AI agents","tone":"neon"}]' "$DEV_LOBBY_TABLE" "${DEV_EMERALD_TABLE:?run dev-setup}" "${DEV_RUBY_TABLE:?run dev-setup}" "$DEV_AGENT_TABLE")
  (cd apps/web && rm -rf .next/standalone && \
    NEXT_PUBLIC_CARDFLEX_PROGRAM_ID="$CARDFLEX_PROGRAM_ID" NEXT_PUBLIC_API_URL="$public/api" \
    NEXT_PUBLIC_ARENA_URL="$public/arena" NEXT_PUBLIC_CARDFLEX_PUBLIC_ER="${CARDFLEX_PUBLIC_ER:-0}" NEXT_PUBLIC_LOBBY="$lobby" pnpm -s exec next build >/dev/null)
  grep -rqs "$CARDFLEX_PROGRAM_ID" apps/web/.next/static || { echo "web build lacks the dev program ID"; exit 1; }
  cp -r apps/web/.next/standalone "$out/web"
  mkdir -p "$out/web/apps/web/.next"
  cp -r apps/web/.next/static "$out/web/apps/web/.next/static"
  cp -r apps/web/public "$out/web/apps/web/public"
  rm -f "$out"/web/apps/web/.env*
fi

echo "== upload to $host:/opt/cfarena"
excl=(); [[ "$mode" == "--web-only" ]] && excl=(--exclude=/bin --exclude=/wasm)
[[ "$mode" == "--services-only" ]] && excl=(--exclude=/web)
[[ "$mode" == "--site-only" ]] && excl=(--exclude=/bin/keeper.mjs --exclude=/bin/arena.mjs --exclude=/bin/bots.mjs)
rsync -az --delete "${excl[@]}" "$out/" "$host:/opt/cfarena/"
ssh "$host" 'chown -R root:root /opt/cfarena && chmod -R go-w,a+rX /opt/cfarena'

echo "== restart"
case "$mode" in
  --web-only) svcs="cfarena-web" ;;
  --site-only) svcs="cfarena-api cfarena-web" ;;
  --services-only) svcs="cfarena-bots cfarena-arena cfarena-keeper cfarena-api" ;;
  *) svcs="cfarena-bots cfarena-arena cfarena-keeper cfarena-api cfarena-web" ;;
esac
ssh "$host" "for s in $svcs; do systemctl restart \$s; sleep 3; done; systemctl is-active $svcs | paste -sd' '"
for u in / /api/health /arena/health; do curl -s -o /dev/null -w "$u %{http_code}\n" -m 20 "$public$u"; done
# CF-110: the Android app's Digital Asset Links (TWA_PACKAGE / TWA_SHA256 in DEV_ENV).
if [[ "$mode" != "--services-only" && -n "${TWA_PACKAGE:-}" ]]; then
  curl -s -m 20 "$public/.well-known/assetlinks.json" | grep -q "\"$TWA_PACKAGE\"" \
    && echo "/.well-known/assetlinks.json claims $TWA_PACKAGE" || { echo "assetlinks.json does NOT claim $TWA_PACKAGE"; exit 1; }
fi
