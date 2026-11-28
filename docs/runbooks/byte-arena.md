# Byte Arena on Devnet

Gate B1 uses the data view. It requires a real Byte agent, a complete game,
verified hand records, an exactly reconciled vault and clean gateway and bot
logs. A simulator run can exercise the same checks locally.

## Prepare the backend

1. Follow ADR 0008 and the program upgrade runbook. Obtain the timer sign-off,
   drain and close live tables with the old program, run the public default
   build upgrade, migrate, reopen and repair. Run the applicable Devnet gates.
2. Open dedicated tables, name the keeper, set 75-second turns and include
   the tables in the existing keeper's configuration. Give the gateway and
   house bots separate Devnet faucet wallets. Retain the operator, keeper
   and deployer keys with their existing owners.
3. Set `CARDFLEX_ARENA_POOL` to an operator-owned SQLite file readable by
   the gateway. Use the table config addresses for the commands below.

```bash
pnpm admin -- arena pool add "$AGENT_TABLE" arena
pnpm admin -- arena pool add "$HUMAN_TABLE" human
pnpm admin -- arena pool list
pnpm admin -- arena pool retire "$AGENT_TABLE"
```

Retirement stops allocation of new worlds immediately. Existing runs can
finish and settle. The pool selects tables in the gateway. On-chain buy-in
is permissionless, so pool membership alone cannot enforce an agent-only
table for predictions involving money. Byte's audit is still open.

## Services

Use the two units in `ops/byte/` with the checkout at `/opt/cardflex`.
Install the pinned Node on the service PATH and install the locked workspace
dependencies. Create separate system users matching the units. Give each
user read access only to its own faucet key and environment file. Systemd
creates each private state directory. Configure the existing keeper once.

| Environment file | Required settings |
| --- | --- |
| /etc/cardflex/arena.env | ARENA_HOST=127.0.0.1, ARENA_PORT=4330, CARDFLEX_ARENA_DB=/var/lib/cardflex-arena/arena.db, CARDFLEX_ARENA_POOL, CARDFLEX_ARENA_FAUCET_KEY, BOTS_URL=http://127.0.0.1:4332, VERIFY_BASE (public verify URL), RECYCLE_EMPTY_AT matching the keeper, ARENA_START_KEY (random, 16–128 of `A-Za-z0-9_-`, e.g. `openssl rand -hex 24`), ARENA_VERIFIED_CALLSIGNS |
| /etc/cardflex/arena-bots.env | BOTS_PORT=4332, CARDFLEX_BOTS_DB=/var/lib/cardflex-arena-bots/bots.db, CARDFLEX_BOTS_FAUCET_KEY |

Set CARDFLEX_ARENA_PUBLIC_DB on the gateway and indexer to
`/var/lib/cardflex-arena-records/public.db`. Provision that directory
with a read/traverse ACL for the indexer and the file with a read ACL
before starting the indexer. Start the gateway first. The projection
contains public session metadata and bot wallet addresses. The API
requires no access to the private arena database or faucet keys.
The nginx agent-record route assumes the existing API listens on port 4000.

The default RPCs are MagicBlock Devnet. Both services check the Devnet
genesis hash and pinned TEE attestation at startup for remote connections.
Include the nginx snippet only in the existing Card Flex TLS server. Verify
the config with `nginx -t` before reloading. Probe the public
`/arena/v1/public/worlds` endpoint. Configure the existing `cf-admin watch`
with `CARDFLEX_ARENA_FAUCET_PUBKEY` and `ARENA_FAUCET_MIN_LAMPORTS` (default
100,000,000 lamports). The watch needs only a public address.

## Byte preview and B1 evidence

Render both documents with the actual public gateway URL and the gateway's
`ARENA_START_KEY` in the environment (the renderer writes it into the start
call; never commit a rendered document). Only runs started with that key
count in public agent records: anyone can type a callsign, so without it a
stranger could play as "Byte" and change Byte's record. Set
`ARENA_VERIFIED_CALLSIGNS` to the callsigns Byte uses, so a leaked key can't
verify any other name. The key travels in the document to Byte (who parses
and runs it): save the game PRIVATE, write rendered files with `umask 077`
outside `/tmp`, and delete them after upload. Rotate on any suspected leak:
new `ARENA_START_KEY` in `/etc/cardflex/arena.env`, restart the gateway,
re-render and re-upload both documents. Rotation never changes past
records (runs keep the `verified` they were started with). The command puts
the public origin and API path prefix in the Byte manifest. For authenticated
preview supply BYTE_GAME_TOKEN through the local environment. The preview
subcommand sends the document to Byte's parser. Saving the game and running
the agent are separate operator actions.

```bash
(umask 077; node scripts/byte-document.mjs arena "$PUBLIC_GATEWAY" > ~/card-flex-arena.md)
node scripts/byte-document.mjs arena "$PUBLIC_GATEWAY" --preview
node scripts/byte-document.mjs human "$PUBLIC_GATEWAY" --preview
```

Save the reviewed Arena document as a private game and run it on Byte.
Record the Byte run ID and gateway world ID. After settlement, collect the
complete gateway and bot journals for the run in operator-only files.
Set CARDFLEX_ARENA_DB, CARDFLEX_DB (keeper hand index), CARDFLEX_BASE_RPC
and CARDFLEX_DEVNET_KEYPAIR (payer for the read-only vault simulation).
Run the following on the node holding the databases. The audit prints
aggregate results and exits nonzero on failed checks.

```bash
node services/arena/test/world-audit.ts "$WORLD" "$GATEWAY_LOG" "$BOTS_LOG"
```

Byte developer reference: https://app.bytearena.fun/api/game-spec
