#!/usr/bin/env bash
# First-time setup of a fresh Ubuntu 24.04 server for the dev3pack stack
# (run as root ON the server, from a folder holding this repo's ops/dev3pack
# files plus etc/: stack.env, arena.env, bots.env, keys/*.json and
# arena-pool.db). Safe to run again: it never replaces existing state.
# Then deploy with scripts/deploy-dev3pack.sh and run certbot for TLS.
#   bash setup.sh <node version, e.g. 24.21.0>
set -euo pipefail
node_version="${1:?node version}"
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
export DEBIAN_FRONTEND=noninteractive

echo "== packages"
apt-get update -qq
apt-get install -y -qq --no-install-recommends nginx certbot python3-certbot-nginx rsync xz-utils ca-certificates curl >/dev/null

echo "== node $node_version"
if [[ "$(/opt/node/bin/node -v 2>/dev/null || true)" != "v$node_version" ]]; then
  tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
  f="node-v$node_version-linux-x64.tar.xz"
  curl -fsSL -o "$tmp/$f" "https://nodejs.org/dist/v$node_version/$f"
  curl -fsSL "https://nodejs.org/dist/v$node_version/SHASUMS256.txt" | grep " $f\$" > "$tmp/sum"
  (cd "$tmp" && sha256sum -c sum)
  mkdir -p /opt/node/bin
  # Only the runtime: no npm, headers or docs.
  tar --no-same-owner -xJf "$tmp/$f" -C /opt/node --strip-components=1 "node-v$node_version-linux-x64/bin/node" "node-v$node_version-linux-x64/LICENSE"
fi
chown -R root:root /opt/node && chmod -R go-w /opt/node

echo "== users, state, secrets"
for u in cfarena cfarena-web cfarena-gw cfarena-bots; do
  id "$u" >/dev/null 2>&1 || useradd --system --no-create-home --shell /usr/sbin/nologin "$u"
done
install -d -m 755 /opt/cfarena
install -d -m 755 /etc/cfarena /etc/cfarena/keys
# The gateway writes the public projection; the API (group cfarena) reads it.
install -d -m 2750 -o cfarena-gw -g cfarena /var/lib/cfarena-records
install -d -m 700 -o cfarena-gw -g cfarena-gw /var/lib/cfarena-gw
put() { install -m 640 -o root -g "$2" "$here/etc/$1" "/etc/cfarena/$1"; }
put stack.env cfarena; put arena.env cfarena-gw; put bots.env cfarena-bots
put keys/keeper.json cfarena; put keys/operator.json cfarena
put keys/arena-faucet.json cfarena-gw; put keys/bots-faucet.json cfarena-bots
[[ -e /var/lib/cfarena-gw/arena-pool.db ]] || install -m 600 -o cfarena-gw -g cfarena-gw "$here/etc/arena-pool.db" /var/lib/cfarena-gw/arena-pool.db

# Ubuntu's automatic updates restart services that use an updated library, which
# would cut a live game. Ours pick updates up at the next deploy instead.
install -d /etc/needrestart/conf.d
echo '$nrconf{override_rc}{qr(^cfarena-)} = 0;' > /etc/needrestart/conf.d/cfarena.conf

echo "== services + nginx"
install -m 644 "$here"/cfarena-*.service /etc/systemd/system/
systemctl daemon-reload
systemctl enable -q cfarena-bots cfarena-arena cfarena-keeper cfarena-api cfarena-web
# certbot edits the installed site, so don't overwrite it on a second run.
[[ -e /etc/nginx/sites-available/cfarena ]] || install -m 644 "$here/nginx.conf" /etc/nginx/sites-available/cfarena
ln -sfn /etc/nginx/sites-available/cfarena /etc/nginx/sites-enabled/cfarena
nginx -t
systemctl enable -q --now nginx
systemctl reload nginx
echo "setup done"
