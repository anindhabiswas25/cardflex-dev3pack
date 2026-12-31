#!/usr/bin/env bash
# Resumable devnet deploy for the Card Flex program.
#
# Writes the program into a buffer whose keypair is SAVED, so a failed or
# interrupted upload can simply be re-run: the CLI resends only the chunks
# that are missing or differ. Then upgrades the program from that buffer and
# checks the on-chain bytes match the local build.
#
# Usage: scripts/deploy-devnet.sh            (builds the devnet POC variant)
#        scripts/deploy-devnet.sh --release  (default features, the live program)
#        scripts/deploy-devnet.sh --dev      (default features under the DEVELOPMENT
#                                             program ID, card_flex-dev-program-keypair.json;
#                                             first run creates the program; never the live ID)
#        scripts/deploy-devnet.sh --dev-public  (--dev, plus tables on MagicBlock's public Devnet
#                                             server: demo only, cards are NOT private there)
# Env:   CARDFLEX_KEYS (default ~/.config/cardflex), CARDFLEX_RPC (default MagicBlock devnet)
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
keys="${CARDFLEX_KEYS:-$HOME/.config/cardflex}"
rpc="${CARDFLEX_RPC:-https://rpc.magicblock.app/devnet}"
fallback_rpc="https://api.devnet.solana.com"
deployer="$keys/devnet-deployer.json"
program_kp="$keys/card_flex-program-keypair.json"
buffer_kp="$keys/upgrade-buffer.json"
if [[ "${1:-}" == --dev* ]]; then
  program_kp="$keys/card_flex-dev-program-keypair.json"
  buffer_kp="$keys/upgrade-buffer-dev.json"
fi
so="$root/target/deploy/card_flex.so"
program_id="$(solana-keygen pubkey "$program_kp")"

# Since SIMD-0500 (active on Devnet and Mainnet, 2026-12) the loader refuses
# new sBPF v0-v2 code, and the pinned Agave 3.1.10 builds v0. Until the pins
# move (ADR 0001), the file we DEPLOY is built as v3 with a newer
# cargo-build-sbf; local builds, tests and CI keep the pinned toolchain.
sbf="${CARDFLEX_BUILD_SBF:-$HOME/.local/share/solana/install/releases/4.4.2/solana-release/bin/cargo-build-sbf}"
# The pinned `solana` CLI refuses v3 files too: use the one next to that build tool.
solana() { "$(dirname "$sbf")/solana" "$@"; }
build_v3() {
  [[ -x "$sbf" ]] || { echo "need cargo-build-sbf >= 4.3.0 (set CARDFLEX_BUILD_SBF): $sbf not found"; exit 1; }
  CARGO_TARGET_DIR="$root/target/v3" "$sbf" --arch v3 --manifest-path programs/card-flex/Cargo.toml \
    --sbf-out-dir "$root/target/v3/deploy" ${1:+--features "$1"} -- --locked >/dev/null
  so="$root/target/v3/deploy/card_flex.so"
  readelf -h "$so" | grep -q 'Flags: *0x3' || { echo "$so is not sBPF v3"; exit 1; }
}
cd "$root"
case "${1:-}" in
  --release)
    echo "== build (public Devnet, default features)"
    anchor build >/dev/null
    node -e 'const idl=require("./target/idl/card_flex.json"); if (idl.instructions.some(i=>["poc_deal","local_vrf_deal"].includes(i.name))) process.exit(1)'
    build_v3 ""
    ;;
  --dev)
    echo "== build (development program ID, default features)"
    build_v3 dev-program-id
    ;;
  --dev-public)
    echo "== build (development program ID + PUBLIC Devnet server: cards not private)"
    build_v3 dev-program-id,public-er
    ;;
  "") echo "== build (devnet POC variant)"; anchor build -- --features poc-test-deck >/dev/null; build_v3 poc-test-deck ;;
  *) echo "usage: scripts/deploy-devnet.sh [--release|--dev|--dev-public]" >&2; exit 2 ;;
esac
size=$(stat -c %s "$so")
echo "   program size: $size bytes"

# Program space must hold the new binary (a new program has none yet).
slot=$(solana program show "$program_id" --url "$rpc" 2>/dev/null | awk '/Data Length/{print $3}' || true)
exists=1; [[ -n "$slot" ]] || { exists=0; slot=$size; echo "   program $program_id doesn't exist yet: first deploy"; }
if (( size > slot )); then
  extra=$(( (size - slot + 65535) / 65536 * 65536 ))
  echo "== extend program space by $extra bytes (slot $slot < $size)"
  solana program extend "$program_id" "$extra" --keypair "$deployer" --url "$rpc"
fi

[[ -f "$buffer_kp" ]] || solana-keygen new --no-bip39-passphrase --silent -o "$buffer_kp" >/dev/null
chmod 600 "$buffer_kp"
buffer="$(solana-keygen pubkey "$buffer_kp")"
echo "== write buffer $buffer (resumable)"
for attempt in 1 2 3 4 5 6; do
  url=$rpc; (( attempt % 2 == 0 )) && url=$fallback_rpc
  if out=$(solana program write-buffer "$so" --buffer "$buffer_kp" --keypair "$deployer" \
       --url "$url" --use-rpc --with-compute-unit-price 20000 --max-sign-attempts 50 2>&1); then
    echo "   buffer complete (attempt $attempt via $url)"; break
  fi
  # Don't retry what can't succeed (e.g. the deployer can't pay the buffer rent).
  if grep -q "insufficient funds" <<<"$out"; then
    echo "$out" | tail -1
    echo "   the buffer needs about $(solana rent "$size" --url "$rpc" | awk '{print $3}') SOL of rent (refunded by the upgrade); fund the deployer"
    exit 1
  fi
  echo "   attempt $attempt via $url incomplete ($(echo "$out" | tail -1 | cut -c1-120)); resuming"
  (( attempt == 6 )) && { echo "buffer upload failed; re-run this script to resume"; exit 1; }
done

if (( exists == 0 )); then
  echo "== deploy new program from buffer"
  solana program deploy --buffer "$buffer_kp" --program-id "$program_kp" --upgrade-authority "$deployer" \
    --keypair "$deployer" --url "$rpc" || solana program deploy --buffer "$buffer_kp" --program-id "$program_kp" \
    --upgrade-authority "$deployer" --keypair "$deployer" --url "$fallback_rpc"
else
echo "== upgrade program from buffer"
solana program upgrade "$buffer" "$program_id" --upgrade-authority "$deployer" \
  --keypair "$deployer" --url "$rpc" || solana program upgrade "$buffer" "$program_id" \
  --upgrade-authority "$deployer" --keypair "$deployer" --url "$fallback_rpc"
fi
# The upgrade consumes the buffer; use a fresh one next time.
rm -f "$buffer_kp"

echo "== verify on-chain bytes"
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
solana program dump "$program_id" "$tmp/onchain.so" --url "$rpc" >/dev/null
python3 -I - "$tmp/onchain.so" "$so" <<'EOF'
import sys
a, b = open(sys.argv[1], "rb").read(), open(sys.argv[2], "rb").read()
ok = a[:len(b)] == b and set(a[len(b):]) <= {0}
print("   on-chain program matches local build" if ok else "   MISMATCH between on-chain and local build")
sys.exit(0 if ok else 1)
EOF
# The --dev builds go to target/v3 only, so target/ still holds the default build.
