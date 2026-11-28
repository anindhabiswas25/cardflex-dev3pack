# Local stack: the whole game on one machine (no Devnet)

Everything (program, rollup, VRF, keeper, arena gateway, simulated Byte
agents) runs on this machine. Nothing is sent to Devnet or the VPS. Used for
the Byte Arena work (ADR 0008, `docs/byte-arena-plan.md`).

## What runs

| Piece | Where | Notes |
| --- | --- | --- |
| Base layer | `127.0.0.1:8899` | MagicBlock's `mb-test-validator` on **Agave 4.5** (`~/.local/share/agave-4.5`, same major version as Devnet). With 4.0.3, every commit from the rollup is rejected ("failed to fill whole buffer", the CF-013 blocker) |
| Rollup (ER) | `127.0.0.1:7799` | `ephemeral-validator` 1.1.1, `RUST_LOG=info` |
| Privacy proxy (PER/QFS) | `127.0.0.1:6699` (ws 6700) | what clients use, like `devnet-tee` |
| VRF | `packages/probes/src/local-vrf.mjs` | stand-in, see below |
| Program | preloaded at genesis | build with feature `local-stack` |

Not the same as Devnet: no Intel TDX (no attestation; privacy is the same
permission logic, not hardware-backed), and the VRF is a stand-in.

## Why the VRF is a stand-in

The program accepts only MagicBlock's ephemeral VRF queue (`5hBR…`, security
review). MagicBlock's local `vrf-oracle` serves only the base queue, and the
local copy of the ephemeral queue belongs to MagicBlock's own oracle key. So
`local-stack` builds add `local_vrf_deal`, signed by a key derived from a
public seed, which runs **the same** salt checks and seed derivation as the
real callback (`seed_from_randomness` in lib.rs). Production builds don't
contain it; `pnpm test:sdk` fails if it ever reaches the SDK's IDL.

## Why the program is preloaded

Our program is SBPF v0 (pinned platform tools), like every program on
Devnet. A fresh 4.5 test validator refuses to *deploy* v0 (SIMD-0500 is on at
genesis there, not yet on Devnet), but it runs it. Turning that gate off
breaks MagicBlock's preloaded programs, so `deploy` = build + restart with the
program loaded at genesis (fresh local ledger each time).

## Bring it up

```bash
bash scripts/local-stack.sh deploy "" --vrf    # build (local-stack), start base+ER+QFS+VRF, program preloaded
pnpm local-setup -- --tables 3 --turn 75       # keys, GlobalConfig, 3 open tables (keeper named, 75 s turns)
set -a; source ~/.local/share/cardflex/local-stack/local.env; set +a
export CARDFLEX_DEVNET_KEYPAIR="$CARDFLEX_OPERATOR_KEY"  # simulation payer for strict vault reconciliation
node services/arena/src/bots-main.ts > ~/.local/share/cardflex/local-stack/bots.log 2>&1 &
pnpm keeper &                                   # one keeper only
CARDFLEX_ARENA_TABLES=$CARDFLEX_TABLES pnpm arena > ~/.local/share/cardflex/local-stack/arena.log 2>&1 &   # arena gateway on :4331
pnpm arena-drill -- --agents 3 --hands 5        # simulated Byte agents play a world, everything checked
```

Then before `pnpm verify` or any real deploy: `anchor build` (the default
build; the local one has test features and its IDL has `local_vrf_deal`).

Other drills run locally with the same env: `pnpm --filter @card-flex/keeper drill`
(set `CARDFLEX_ADMIN_KEY=$CARDFLEX_OPERATOR_KEY`), and the probes with
`CARDFLEX_DEVNET_KEYPAIR=~/.local/share/cardflex/local-stack/local-payer.json`.

## Files

`~/.local/share/cardflex/local-stack/`: `local.env`, `keys/` (operator,
keeper, treasury, arena faucet: local only, 0600), `*.log`, `cardflex.db`
(keeper index), `arena.db` (gateway; holds run keys), validator ledgers.

`bash scripts/local-stack.sh stop` stops the validators; stop the keeper and
gateway yourself. `status` and `logs` show what runs.
