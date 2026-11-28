#!/usr/bin/env bash
# Local MagicBlock stack for development (Byte Arena work, ADR 0008): runs on
# this machine only, never touches Devnet.
#
#   bash scripts/local-stack.sh start [--vrf]   base 8899 (Agave 4.5 if installed), ER 7799, QFS 6699
#                                               (+ local VRF stand-in with --vrf, ADR 0008)
#   bash scripts/local-stack.sh deploy [--poc] [--vrf]  build with feature local-stack (+ poc-test-deck),
#                                               restart the LOCAL stack with it preloaded (fresh ledger)
#   bash scripts/local-stack.sh status | stop | logs
#
# Base layer: MagicBlock's rollup sends commit transactions the local Agave
# 4.0.3 can't decode ("failed to fill whole buffer"); Devnet runs 4.5, so a
# local 4.5 (~/.local/share/agave-4.5, AGAVE_BIN to override) is preferred.
# State and logs: ~/.local/share/cardflex/local-stack (CARDFLEX_LOCAL_DIR).
# After `deploy`, rebuild the default program (`anchor build`) before
# `pnpm verify` or deploying anywhere: the local build has test features.
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
bin="$root/node_modules/.bin"
dir="${CARDFLEX_LOCAL_DIR:-$HOME/.local/share/cardflex/local-stack}"
mkdir -p "$dir"
agave=""
for c in "${AGAVE_BIN:-}" "$HOME/.local/share/agave-4.5/solana-release/bin" "$HOME/.local/share/agave-4.0.3/solana-release/bin"; do
  if [[ -n "$c" && -x "$c/solana-test-validator" ]]; then agave="$c"; break; fi
done
health() { curl -s --retry "${2:-90}" --retry-connrefused --retry-delay 1 -m 3 -H 'content-type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"getHealth"}' "$1" >/dev/null; }
up() { [[ -f "$dir/$1.pid" ]] && kill -0 "$(cat "$dir/$1.pid")" 2>/dev/null; }
start_one() { # name, args...
  local name=$1; shift
  if up "$name"; then echo "   $name already running"; return; fi
  setsid "$@" > "$dir/$name.log" 2>&1 &
  echo $! > "$dir/$name.pid"
}
payer="$dir/local-payer.json"
keys="${CARDFLEX_KEYS:-$HOME/.config/cardflex}"
[[ -f "$payer" ]] || solana-keygen new --no-bip39-passphrase --silent -o "$payer" >/dev/null

case "${1:-}" in
  start)
    cd "$dir"
    if ! up base; then rm -rf "$dir/test-ledger" "$dir/magicblock-test-storage"; fi
    if [[ -n "$agave" ]]; then
      ver="$("$agave/solana-test-validator" --version | cut -d' ' -f2)"
      echo "== base layer: solana-test-validator $ver"
      # Our program is SBPF v0 (pinned platform tools), like every program on
      # Devnet. A fresh 4.5 test validator refuses to DEPLOY v0 (SIMD-0500
      # on at genesis; turning that gate off breaks MagicBlock's preloaded
      # programs), but it runs v0. So the program is loaded at genesis, like
      # MagicBlock's own: `deploy` = build + restart with it preloaded.
      prog=()
      if [[ -f "$dir/card_flex.so" ]]; then
        prog=(--upgradeable-program "$(solana-keygen pubkey "$keys/card_flex-program-keypair.json")" "$dir/card_flex.so" "$(solana-keygen pubkey "$payer")")
      fi
      start_one base env PATH="$agave:$PATH" "$bin/mb-test-validator" --rpc-port 8899 "${prog[@]}"
    else
      echo "== WARNING: no local Agave 4.x; commits to the base layer will fail"
      start_one base "$bin/mb-test-validator" --rpc-port 8899
    fi
    health http://127.0.0.1:8899
    # The rollup sets up its fee vault on the base layer at start; right after a
    # fresh genesis that can fail ("Unsupported program id") and it exits. Give
    # the base a moment, and retry the rollup once if it dies at once.
    up er || sleep 5
    for attempt in 1 2; do
      start_one er env RUST_LOG="${RUST_LOG:-info}" "$bin/ephemeral-validator" --no-tui --listen 127.0.0.1:7799 \
        --remotes http://127.0.0.1:8899 --remotes ws://127.0.0.1:8900
      health http://127.0.0.1:7799 20 || true
      sleep 2
      up er && break
      echo "   rollup exited at start (attempt $attempt); retrying"; rm -f "$dir/er.pid"; sleep 5
    done
    up er || { echo "rollup won't start: see $dir/er.log"; exit 1; }
    start_one qfs "$bin/query-filtering-service" --listen-addr 127.0.0.1:6699 --listen-addr-ws 127.0.0.1:6700 \
      --ephemeral-url http://127.0.0.1:7799 --ephemeral-url-ws ws://127.0.0.1:7800
    health http://127.0.0.1:6699
    if [[ "${2:-}" == "--vrf" ]]; then
      # MagicBlock's local vrf-oracle serves only the base queue; the program
      # pins the ephemeral one, which locally belongs to MagicBlock's own key.
      # Our stand-in (local-stack builds only) fulfils it through local_vrf_deal.
      start_one vrf env ER_RPC=http://127.0.0.1:7799 node "$root/packages/probes/src/local-vrf.mjs"
    fi
    solana airdrop 100 "$(solana-keygen pubkey "$payer")" --url http://127.0.0.1:8899 >/dev/null
    echo "== up: base http://127.0.0.1:8899, ER http://127.0.0.1:7799, PER/QFS http://127.0.0.1:6699"
    echo "   payer $payer (100 local SOL)"
    echo "   env: CARDFLEX_BASE_RPC=http://127.0.0.1:8899 CARDFLEX_TEE_RPC=http://127.0.0.1:6699 CARDFLEX_TEE_WS=ws://127.0.0.1:6700 CARDFLEX_VALIDATOR=mAGicPQYBMvcYveUZA5F5UNNwyHvfYh5xkLS2Fr1mev"
    ;;
  deploy)
    feats="local-stack"; [[ "${2:-}" == "--poc" ]] && feats="local-stack,poc-test-deck"
    cd "$root"
    echo "== anchor build --features $feats (LOCAL ONLY build)"
    anchor build -- --features "$feats" >/dev/null 2>&1
    cp target/deploy/card_flex.so "$dir/card_flex.so"
    echo "== restart the local stack with it preloaded (fresh local ledger)"
    "$0" stop >/dev/null
    sleep 2
    rm -rf "$dir/test-ledger" "$dir/magicblock-test-storage"
    "$0" start ${3:-}
    echo "   program $(solana-keygen pubkey "$keys/card_flex-program-keypair.json") on the local validator."
    echo "   Run \`anchor build\` before pnpm verify or any real deploy (this build has test features)."
    ;;
  status)
    for s in base er qfs vrf; do if up "$s"; then echo "$s: running (pid $(cat "$dir/$s.pid"))"; else echo "$s: stopped"; fi; done
    ;;
  logs)
    echo "$dir"; ls -la "$dir"/*.log 2>/dev/null
    ;;
  stop)
    for s in vrf qfs er base; do
      if up "$s"; then kill -TERM -- "-$(cat "$dir/$s.pid")" 2>/dev/null || kill "$(cat "$dir/$s.pid")" 2>/dev/null || true; fi
      rm -f "$dir/$s.pid"
    done
    echo "stopped"
    ;;
  *)
    sed -n 2,17p "$0"; exit 2
    ;;
esac
