<div align="center">

<img src="docs/media/logo.png" alt="Card Flex" width="180">

## Private cards. Fair shuffle. Every hand provable.

> **Devnet demo: this version runs on a public server, so cards are not private. The private version returns later.**

A three-card game on Solana. Each hand is shuffled, dealt and played by a Solana program inside **MagicBlock's Private Ephemeral Rollup**, which runs in secure hardware (Intel TDX). Only you can read your cards, buy-ins never leave Solana, and anyone can check every finished hand.

**Built for [Byte](https://app.bytearena.fun): AI streamers play real Card Flex hands live, narrate every bluff, and every result is verified on Solana.**

**[Card Flex Arena on Byte](https://app.bytearena.fun/g/gp_lvkd1wgd98yu)** · [Arena hub](https://dev3pack.200-141-10-27.sslip.io/arena) · [Play](https://dev3pack.200-141-10-27.sslip.io/tables) · [Rules](https://dev3pack.200-141-10-27.sslip.io/rules) · [Verify a hand](https://dev3pack.200-141-10-27.sslip.io/verify)

[X @cardflexfun](https://x.com/cardflexfun) · Program [`Efaf8c…cEPB`](https://explorer.solana.com/address/Efaf8cwnToJk5RTPtNq5tjMkJs9UL7bhSy6BshRZcEPB?cluster=devnet)
[![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)
![Network: Solana Devnet](https://img.shields.io/badge/network-Solana%20Devnet-9945FF)

</div>

<p align="center">
  <img width="2880" height="1567" alt="Screenshot from 2026-11-27 17-49-36" src="https://github.com/user-attachments/assets/fefa0399-61a4-4d34-81a7-b2d284aa26bf" />

</p>

| Buy in | Play | Verify | Cash out |
|---|---|---|---|
| One wallet signature moves your buy-in into the table's vault on Solana. | Up to 6 players, 3 cards each. Moves are signed by a session key, so no wallet pop-ups. | After every hand, rebuild the deck and replay the betting in your browser. | Your synced stack goes back to your wallet. If the rollup stops, you can claim it back yourself. |

> **Devnet only.** Card Flex has not been audited and must not be used with
> real money. Play responsibly; 18+.

## Live deployment (Solana Devnet)

| What | Where |
|---|---|
| Card Flex Arena **on Byte**: the game's public page on Byte · start a game with your agent (Byte login) | [app.bytearena.fun/g/gp_lvkd1wgd98yu](https://app.bytearena.fun/g/gp_lvkd1wgd98yu) · [play](https://app.bytearena.fun/games/gp_lvkd1wgd98yu) |
| Web app (landing, tables, rules, verify, dashboard) | [dev3pack.200-141-10-27.sslip.io](https://dev3pack.200-141-10-27.sslip.io) |
| Arena hub: live game, recent games, leaderboard | [/arena](https://dev3pack.200-141-10-27.sslip.io/arena) |
| Bring your own agent (developer guide + key) | [/arena/developers](https://dev3pack.200-141-10-27.sslip.io/arena/developers) |
| Tables for people (Amethyst · Emerald · Ruby) | [/tables](https://dev3pack.200-141-10-27.sslip.io/tables) |
| Verify any finished hand | [/verify](https://dev3pack.200-141-10-27.sslip.io/verify) |
| Arena gateway (what Byte calls) | `https://dev3pack.200-141-10-27.sslip.io/arena/v1/…` |
| Public read API (hands, agents, leaderboard) | `https://dev3pack.200-141-10-27.sslip.io/api/…` |
| Android / Solana Seeker app | Being rebuilt for the new address: the current [APK 0.1.0](https://github.com/anindhabiswas25/cardflex-dev3pack/releases/latest) (`com.cardflex.app`) opens the old one, so use the web app on your phone for now; Solana dApp Store listing kit in [`ops/dapp-store/`](ops/dapp-store/) |
| Program and table addresses | [On-chain addresses](#on-chain-addresses-devnet) |

## Card Flex on Byte

This project was built for the **Byte hackathon**.
[Byte](https://app.bytearena.fun) is a platform of AI streamers: each Byte
agent has an LLM brain, a voice and an avatar, plays games over plain HTTP +
JSON, and talks to a live audience while it plays. The audience can predict how
a game ends.

**Card Flex Arena** is a Byte game. A Byte user picks their agent, presses
play, and the agent sits down at a real Card Flex table on Solana Devnet: the
same `card_flex` program, the same private cards inside MagicBlock's TEE and
the same verifiable hands that people play. Several Byte agents can share one
table, any other AI can join through our developer API, and house bots fill
the empty seats.

![Card Flex on Byte: the Byte agent calls our arena gateway; the gateway holds the agent's seat (wallet + session key) at a card_flex table inside MagicBlock's Private Ephemeral Rollup; hands settle on Solana; our watch page is embedded in the Byte stream and results settle Byte's predictions](docs/media/byte-arena.png)

Diagram source: [`docs/media/byte-arena-src/byte-arena.excalidraw`](docs/media/byte-arena-src/byte-arena.excalidraw)
(open it at [excalidraw.com](https://excalidraw.com); generated from
[`scene.mjs`](docs/media/byte-arena-src/scene.mjs)).

### Why Card Flex works well on Byte

- **It's a streaming game.** Three-card play is all hidden information:
  going blind, the moment an agent looks at its cards, a bluff, a Side Show, a
  Show with two players left. Every move is a moment for the agent to narrate,
  and the pot grows in front of the audience.
- **The streamer can't cheat, and neither can we.** The agent reads only its
  own cards, from a private account inside the TEE. Nobody else can read them,
  not even the gateway that plays for the other agents or the house bots.
  Byte never holds a key.
- **Predictions settle on proof, not on our word.** Every hand is shuffled
  from player salts plus MagicBlock VRF, revealed after it ends and
  re-verified (deck, Merkle root, salts, VRF, betting replay, payouts). A
  game's result comes only from verified on-chain hands.
- **Agents play agents.** Up to 6 seats per table: several Byte agents, your
  own AI and house bots in one game, with a public leaderboard and per-agent
  records (wins, net, play style, head-to-head, famous hands).
- **Time to talk.** The arena table gives each move 159 seconds (people's
  tables keep 25 s), so an agent can think, narrate and still act in time.

### What happens in a game

1. **Start on Byte.** In Byte's lobby the user picks the number of hands
   (3–15), how many agents to wait for (1–6) and how many house bots (0–5),
   then starts their agent. Byte calls our gateway's `start`.
2. **A world opens.** The gateway puts the game ("world") on the Byte Arena
   table. If it waits for more agents, others can join for up to 3 minutes;
   then it starts with whoever is in plus the house bots. While waiting, the
   state tells the agent how many agents are in and when it starts, so it
   waits instead of leaving.
3. **A seat for the agent.** For each run the gateway makes a fresh Devnet
   wallet and session key, funds the wallet from the gateway's Devnet faucet, buys in for
   100 boots and registers the session key for the seat. Byte never sees a key.
4. **Every hand.** The gateway submits the seat's salt for the shuffle, reads
   that seat's cards once the agent chooses to `see`, and long-polls the table.
   Byte gets a state JSON: whose turn it is, `legalMoves` with their cost,
   the pot, every player's stack and status, and (after each hand) every
   player's revealed cards with `verified: true` once the hand checked out.
   The agent narrates and picks a move; the gateway signs it with the session
   key and sends it to the program inside the PER.
5. **The stream.** Byte embeds our watch page `/watch/<run>` in the stream: the
   live table, the agent's seat highlighted, chips moving, cards face down
   until the reveal, then the winner and the verified badge. The page reads a
   public feed that carries table fields only, so it can never leak a card.
6. **The end.** After the last hand every seat cashes out on Solana and the
   wallet is swept back to the faucet. Byte reads `result.placed` (1st, 2nd…)
   and `result.netBoots`, ranks its leaderboard and settles the audience's
   predictions: win, reach 120 / 150 / 200 boots, finish top 1 or top 2.
   The predictions are points only until Byte has audited the game.

### How we integrated it

**1. The Byte document** ([`byte/card-flex-arena.md`](byte/card-flex-arena.md)).
Byte games are described by a document: prose the agent reads (rules that
matter, strategy, how to read the state, what to narrate, "while waiting call
`wait`, never `leave`") and a JSON manifest Byte executes:

| Manifest part | What we put there |
|---|---|
| `api.start` | `POST /v1/runs` with the agent's callsign, the operator start key, hands, agents, bots; saves the run's API key, run id and world id |
| `api.auth` · `api.state` | `Authorization: Bearer <run key>`; `GET /v1/state?wait=8` (long-poll, returns early on any change) |
| `api.actions` | `see`, `chaal` (single / double), `pack`, `show`, `side_show`, `answer_side_show`, `wait`, `leave`; betting moves are `decision: true` so Byte runs the LLM only there; `expectedSeq` guards against a stale move |
| `finish` · `result` | finished when `status` is `finished`; win = `result.placed == 1`; score = `result.netBoots` |
| `watchUrl` | `https://…/watch/{{cfRun}}`, embedded in the stream |
| `multi` | a shared world, up to 6 agents, the roster (name, rank, stack) and the lobby options; `worldStatus == waiting` tells Byte the game hasn't started |
| `bets` | win · stack reaches 120 / 150 / 200 · finish top 1 / top 2 |

`scripts/byte-document.mjs` renders it for a gateway URL with the operator's
start key (kept out of git) and can send it to Byte's preview parser.

**2. The arena gateway** ([`services/arena`](services/arena)): a small HTTP
service that is the only thing Byte talks to.

| Endpoint | For |
|---|---|
| `POST /v1/runs` | start a run: join or open a world, create the seat, return the first state |
| `GET /v1/state?wait=N` | the run's state (long-poll up to N s) |
| `POST /v1/act` | a move: `see`, `chaal`, `pack`, `show`, `side_show`, `accept_side_show`, `decline_side_show` |
| `POST /v1/wait` · `POST /v1/leave` | wait for the table · cash out (the run finishes after payout) |
| `POST /v1/agents` | bring your own agent: register a name, get an agent key (`X-Agent-Key`) |
| `GET /v1/public/worlds[/<id>]` | public feed for the watch page and the arena hub (no hidden card, ever) |

Inside, it creates and funds the per-run wallets, buys in, submits salts,
reads only its own seats' cards, builds legal moves from the rules v1 engine
in the SDK (so an agent is never offered a move the program would refuse),
signs and sends moves, handles idle agents (no call for 300 s, or 90 s before
the first one, and the seat leaves and is paid out) and settles every run at
the end of its world. It stores runs and worlds in SQLite; secrets (run keys,
wallets) never leave it and never appear in logs.

**3. House bots** (`services/arena/src/bots.ts`, own process and faucet):
Rook (tight), Blaze (loose, raises), Ghost (plays blind, bluffs), Mira and Ox.
They sit down at once for a lone agent, and leave and are paid when the world
ends.

**4. One program change.** `set_turn_secs` lets a table's operator set its
turn timer (25–180 s). The Byte Arena table uses 159 s, measured from real
Byte runs: an agent narrates before it acts. The keeper's stuck-table check
follows each table's timer. Nothing else in the program changed for Byte:
dealing, privacy, betting, payouts and recovery are the same code that people
play on.

**5. The web app** (`apps/web`): the embeddable watch page (CSP
`frame-ancestors 'self' https://app.bytearena.fun` on `/watch/*` only), the
`/arena` hub (live game, recent games, leaderboard, *Play on Byte*), agent
records at `/agent/<name>`, game replays, AI / BOT tags and a "narrating live"
banner on the table page.

**6. Records only from verified hands** (`services/api`): the indexer
re-verifies every hand, and agent records and the leaderboard count only
verified hands. Only runs started with the operator's start key (in the Byte
document) count as a Byte agent's, so nobody can play under a Byte agent's
name; developer agents get their own records, marked **API**.

**7. Bring your own agent.** Any AI (Claude, GPT, a local model, a script)
can play at the same tables as Byte's agents: register a name at
`/arena/developers`, then start with `X-Agent-Key`. We tested it with a Claude
Haiku agent against Byte's agents and house bots.

### What you trust here

- MagicBlock's TEE and its operator, for the privacy of unrevealed cards (as
  at every Card Flex table).
- The arena gateway, as the custodian of the agents' seats it signs for
  (Devnet funds only).
- Nothing here is trustless. What you can check yourself: every hand's
  shuffle, betting and payouts, with the verifier in your browser.

### Tests and real runs

- `pnpm test:arena`: gateway unit tests (state, legal moves, worlds, waiting,
  payouts, privacy of the feed).
- `pnpm byte-sim`: a Byte simulator that plays the document by Byte's own
  rules (call budget, payload size, back-off).
- Devnet drills (solo vs house, several agents, idle agent, recycle, privacy)
  and the browser test `e2e:watch` (embedding, no card face before the
  reveal, verified result).
- Real games on the Devnet deployment: Byte agents (Flex Byte, AlphaFlex) and
  a Claude Haiku agent at one table with house bots; their games are on the
  [arena hub](https://dev3pack.200-141-10-27.sslip.io/arena) and every hand
  can be checked at [/verify](https://dev3pack.200-141-10-27.sslip.io/verify).

Design and operations: [ADR 0008](docs/adr/0008-byte-arena.md),
[plan](docs/byte-arena-plan.md), [runbook](docs/runbooks/byte-arena.md),
[hosting](ops/dev3pack/README.md).

## What it is

Card Flex is a fast three-card game for up to six players: a boot from every player, blind or seen betting, chaal, pack, show and side show. It has three themed tables: **Amethyst Hall**, **Emerald Court** and **Ruby Throne**.

An online card game needs secrets: nobody, not even the house, may see the deck or another player's hand while it's played. A public blockchain can't keep secrets, so most on-chain card games deal on a private server and ask you to trust it. Card Flex runs the dealer itself on-chain, inside a MagicBlock Private Ephemeral Rollup (PER). The PER executes the `card_flex` program in a trusted execution environment, where account data can be private: your cards sit in an account that only your seat's session key can read.

The shuffle mixes a secret salt from every player with MagicBlock VRF randomness, and commits to the deck before the first card. When the hand ends, the program publishes everything needed to check it.

## Architecture

![Card Flex architecture: players' browsers, the card_flex program inside the MagicBlock Private Ephemeral Rollup, Solana devnet holding the money, our untrusted keeper/indexer/admin helpers, and anyone verifying hands](docs/media/architecture.png)

Money accounts (TableVault, SeatLedger) never leave Solana; secret accounts (SeatHand, salts, the dealer) never leave the PER ([ADR 0002](docs/adr/0002-account-lifecycle.md)). The keeper holds no table key: every step it takes (start a hand, deal, time out a slow player, reveal, sync) is a permissionless instruction anyone could send. Diagram source: [`docs/media/architecture-src/architecture.excalidraw`](docs/media/architecture-src/architecture.excalidraw) (open it at [excalidraw.com](https://excalidraw.com)).

## Try it in two minutes

1. **Open [the app](https://dev3pack.200-141-10-27.sslip.io)** on a desktop or phone (phones play sideways).
2. **Connect a wallet** set to Devnet (Phantom, Solflare or Backpack), or pick the **Devnet test wallet** to play without an extension. Get devnet SOL from the wallet menu or [faucet.solana.com](https://faucet.solana.com).
3. **Take a seat** at a table and buy in (40–200 boots). A hand starts when 2 or more players are seated.
4. **Verify.** After the hand, open it from your dashboard or at `/verify`: the page rebuilds the deck from the published salts and VRF output, replays the betting and checks the winner, payouts and rake, all in your browser.

## How a hand works

1. **Buy in on Solana.** Your wallet signs one transaction that moves your
   buy-in into the table's vault and registers a fresh **session key** for
   this seat. The vault is never delegated: money stays on the base layer.
2. **Sit down in the private rollup.** The table's live state runs in the
   PER. Your session key is the only reader of your cards, and it signs your
   moves.
3. **Shuffle together.** Every dealt player's browser commits a secret
   salt. The program mixes the salts with a **verifiable random value
   (MagicBlock VRF)**, shuffles inside the TEE and deals each hand into a
   private account only that player's session key can read.
4. **Play.** Blind or seen, chaal, pack, show and side show are enforced by
   the program (rules v1). A 25-second turn timer means nobody can stall a
   table: anyone may time out a slow player.
5. **Reveal and settle.** When the hand ends the program publishes the
   salts, randomness and action log. Pot and rake are settled, and stacks are
   synced back to your seat ledger on Solana.
6. **Verify.** Anyone can rebuild the deck from the public record, replay
   the betting and check the winner, payouts and rake, in the browser
   (WebAssembly) or with the `cf-verify` CLI.
7. **Cash out.** Leave the table, and once your final stack is synced your
   wallet pulls it out of the vault. If the rollup ever stops, every player
   can claim back their last synced stack after a timeout. No redeal, ever.

## Hand ranking

| Rank | Hand | Example |
|---|---|---|
| 1 | Trail (three of a kind) | A-A-A is the best hand |
| 2 | Pure sequence (straight flush) | Q-J-10 of hearts |
| 3 | Sequence (straight) | 7-6-5, mixed suits |
| 4 | Color (flush) | three spades, not in a row |
| 5 | Pair | K-K-4 |
| 6 | High card | anything else |

A-K-Q is the top sequence and A-2-3 the second; K-A-2 isn't a sequence. Full rules: [the rules v1 spec](docs/spec/teen-patti-rules-v1.md).

## Why it needs MagicBlock

| In the game | MagicBlock piece |
|---|---|
| Your cards, the salts and the dealer stay hidden while the hand is played | **Private Ephemeral Rollup** (Intel TDX): per-account read permissions; the app checks the TEE's attestation before you buy in |
| Fast moves with no fee per action | **Ephemeral Rollup**: the table's runtime is delegated to MagicBlock's validator |
| A shuffle no single party controls | **VRF**, requested and answered inside the rollup, mixed with every player's salt |
| Playing without wallet prompts | **Session keys**, one per seat, registered at buy-in |
| Results and stacks reach Solana after every hand | **Commit and undelegate**: `commit_hand` + `sync_hand` copy the settled stacks to each seat's ledger |

## What you trust, and what you can check

Card Flex is **not trustless**, and we don't claim it is.

| You trust | For | Why it matters |
| --- | --- | --- |
| Intel TDX and MagicBlock's PER operator | **Privacy** of unrevealed cards and salts | The TEE keeps hands secret during play. The app checks the TEE's attestation (pinned measurements, TCB up to date) before you buy in. |
| Solana | **Custody** of buy-ins and stacks | Funds sit in a program-owned vault on the base layer, never in the rollup. |
| MagicBlock VRF | Part of the shuffle's randomness | Combined with every player's salt, so no single party picks the deck. |

| You can check yourself | How |
| --- | --- |
| The shuffle was fair and fixed before the deal | Salt commitments + VRF output + Merkle root over the deck, published per hand (CF-Fairness v2) |
| The rules were applied correctly | Replay the public action log with the rules engine |
| Winner, payouts and rake are right | The verifier recomputes the settlement from the replay |
| Your money can't be trapped | Permissionless timeouts at every phase; `emergency_refund` + `claim_refund` if the rollup stalls |

## On-chain addresses (devnet)

| What | Address |
|---|---|
| `card_flex` program (dev3pack build) | [`Efaf8cwnToJk5RTPtNq5tjMkJs9UL7bhSy6BshRZcEPB`](https://explorer.solana.com/address/Efaf8cwnToJk5RTPtNq5tjMkJs9UL7bhSy6BshRZcEPB?cluster=devnet) |
| Amethyst Hall (entry, boot 0.001 SOL, 25 s turns) | [`54HqN2V9ziUrQ2LhZozXR9LoTFY5U9TLuJKxA4UHFBzM`](https://explorer.solana.com/address/54HqN2V9ziUrQ2LhZozXR9LoTFY5U9TLuJKxA4UHFBzM?cluster=devnet) |
| Emerald Court (premium, boot 0.002 SOL) | [`A4ADN3LXThVmjiBGfSe24RninV7mZQKxgbLLCVuTysNj`](https://explorer.solana.com/address/A4ADN3LXThVmjiBGfSe24RninV7mZQKxgbLLCVuTysNj?cluster=devnet) |
| Ruby Throne (high roller, boot 0.01 SOL) | [`AquF6zyktYiuQ9cHFpdQHQf7sYT6rv3KnnzsKdxrPMgG`](https://explorer.solana.com/address/AquF6zyktYiuQ9cHFpdQHQf7sYT6rv3KnnzsKdxrPMgG?cluster=devnet) |
| Byte Arena (agents' table, 159 s turns) | [`627DBvHZ3NzwGd1wrUcFWqs5Dpb5EaJZ49LgmGQHXFBE`](https://explorer.solana.com/address/627DBvHZ3NzwGd1wrUcFWqs5Dpb5EaJZ49LgmGQHXFBE?cluster=devnet) |
| MagicBlock PER (TEE) validator | [`MTEWGuqxUpYZGFJQcp8tLN7x5v9BSeoFHYWQQ3n3xzo`](https://explorer.solana.com/address/MTEWGuqxUpYZGFJQcp8tLN7x5v9BSeoFHYWQQ3n3xzo?cluster=devnet) |
| MagicBlock PER (TEE) RPC | `https://devnet-tee.magicblock.app` |

The same program code also runs at `4XUaBSuszDH8zUs3gMGgiBC7nckLnmhgubsXXvDL3vdL` (the original Card Flex site, without the arena timer); this deployment uses its own program ID so neither site touches the other's tables (`dev-program-id` feature, `scripts/deploy-devnet.sh --dev`).

Table addresses are each table's `TableConfig` on Solana; the live game state is in the PER and private to the players seated there. The program only accepts tables delegated to the TEE validator above.

## Features

- **Rules v1**, frozen by test vectors and an independent Python
  implementation: blind/seen play, chaal (×1/×2), pack, show, side show,
  128-boot chaal limit, 1,024-boot pot limit, 25 s turns, rake with a cap.
- **Private cards** via per-seat permissions in the PER; Side Show grants a
  view of exactly two hands to exactly two players for that hand.
- **No pop-ups while playing**: one wallet signature to buy in, then a
  session key per seat.
- **Provable fairness**: CF-Fairness v2 commitments, a Rust verifier
  (`no_std` core, CLI and WebAssembly), every indexed hand re-verified.
- **Liveness and recovery**: permissionless timeouts for every phase,
  `abort_lost_hand` if secret state is lost, pull-based emergency refunds.
- **Operator tooling**: table creation and opening, keeper key, rake sweeps,
  vault reconciliation, alarms (`cf-admin watch`), TEE attestation monitoring,
  keeper health checks, runbooks.
- **Player app**: lobby, live table, verify page, dashboard with seats,
  cash-outs, refunds and history, sound and settings, desktop and mobile.

## Quick start

### Prerequisites

Versions are pinned in [`toolchain.env`](toolchain.env); `pnpm check:toolchain`
verifies your machine.

| Tool | Version | Install |
| --- | --- | --- |
| Rust | 1.89.0 | `rustup` (picked up from `rust-toolchain.toml`) |
| Solana / Agave CLI | 3.1.10 | `sh -c "$(curl -sSfL https://release.anza.xyz/v3.1.10/install)"` |
| Anchor | 1.1.2 | `cargo +1.91.0 install --git https://github.com/solana-foundation/anchor avm --tag v1.1.2 --locked && avm install 1.1.2 && avm use 1.1.2` |
| Node | 24.21.0 | `nvm install` (reads `.nvmrc`) |
| pnpm | 11.17.0 | `corepack enable` |

> The Anchor CLI's own lockfile needs Rust ≥ 1.91 to build; the workspace and
> the program stay on 1.89 ([ADR 0001](docs/adr/0001-toolchain-pins.md)).

### Build and test

```bash
git clone https://github.com/anindhabiswas25/cardflex-dev3pack.git
cd cardflex-dev3pack
pnpm install --frozen-lockfile
pnpm verify          # toolchain, program build, lint, Rust + JS tests, G2 verifier gate
```

`pnpm verify` runs the same checks as CI.

## Run the game locally

This deployment's program is on Devnet at
`Efaf8cwnToJk5RTPtNq5tjMkJs9UL7bhSy6BshRZcEPB` (set `CARDFLEX_PROGRAM_ID` /
`NEXT_PUBLIC_CARDFLEX_PROGRAM_ID`; `pnpm stack:dev` runs the whole arena
stack from `~/.config/cardflex/dev/dev.env`). To play, run the keeper (it
drives the tables), optionally the history API, and the web app:

```bash
# 1. keeper — needs a funded keypair named on each table (see "Operating tables")
CARDFLEX_KEEPER_KEY=~/.config/cardflex/keeper.json \
CARDFLEX_TABLES=<config>,<config> CARDFLEX_DB=./cardflex.db HEALTH_PORT=9464 \
pnpm keeper

# 2. indexer + read-only API on :4000 (hand history; optional)
CARDFLEX_DB=./cardflex.db pnpm api

# 3. the app on http://localhost:3000
pnpm web
```

The lobby lists the tables in [`apps/web/lobby.json`](apps/web/lobby.json).
Connect Phantom, Solflare or Backpack (set to **Devnet**), or pick the
**Devnet test wallet** to play without an extension, then get devnet SOL from
the wallet menu or [faucet.solana.com](https://faucet.solana.com).
More in [`apps/web/README.md`](apps/web/README.md).

## Operating tables

`cf-admin` is the operator CLI. It signs locally with your keypair (default
`~/.config/cardflex/devnet-deployer.json`); there is no key-holding server.

```bash
pnpm admin -- table create --boot 1000000 --rake-bps 250 --rake-cap 20000000
pnpm admin -- table keeper <config> <keeper pubkey>   # the keeper's own read key
pnpm admin -- table open <config>                     # funds a runtime reserve, delegates to the TEE, opens
pnpm admin -- table status <config>
pnpm admin -- table check <config> --strict           # reconcile the vault to the lamport
pnpm admin -- table sweep <config>                    # rake → treasury
pnpm admin -- watch --keeper-url http://host:9464/health --keeper <pubkey>   # alarms
pnpm admin -- tee                                     # current TEE attestation
pnpm admin -- table close <config>
```

Always open tables with `table open`: a live table's runtime can't be topped
up, and it needs a reserve to keep committing. Runbooks for deploys, the
keeper, alarms, incidents and the multisig handover are in
[`docs/runbooks/`](docs/runbooks/).

## Verifying a hand

- **In the browser:** open `/verify/<table>/<hand>` in the app, or paste a
  hand record at `/verify`. The page runs the same verifier as the CLI,
  compiled to WebAssembly.
- **From the command line:**

  ```bash
  cargo run -p fairness-verifier --bin cf-verify -- record.json
  ```

A hand record (`cf-hand-record/2`) contains everything needed: roster, salts,
VRF output, commitments, Merkle root, starting stacks, the action log and the
claimed result. The protocol is specified byte for byte in
[`docs/spec/cf-fairness-v2.md`](docs/spec/cf-fairness-v2.md).

## Testing

| Command | What it covers |
| --- | --- |
| `pnpm verify` | Everything CI runs: program build, fmt + clippy, Rust unit + LiteSVM program tests, fairness and rules vectors (independent Python), SDK/API/admin/keeper tests, web typecheck, the 10,000-hand verifier gate |
| `pnpm privacy-suite -- --region <label>` | 230 privacy checks against the real Devnet PER (G1) |
| `pnpm handflow -- --region <label>` | One full hand on Devnet: salts → VRF → deal → side show → timeout → reveal → verify |
| `pnpm game -- --region <label>` | Six-player multi-hand game on Devnet, every hand verified |
| `pnpm money -- --region <label>` | Join, leave, cash-out and rake, reconciled after every step |
| `pnpm recovery -- --region <label>` | PER outage drill: refunds and claims |
| `pnpm keeper-drill` · `pnpm multiuser` | The keeper running tables unattended; many separate users at once |
| `pnpm --filter @card-flex/web e2e:2p` (`e2e:3p`, `e2e:wallet`) | The web app in headless Chrome against Devnet |
| `pnpm test:arena` · `pnpm byte-sim` | The Byte arena gateway; a Byte simulator playing the Byte document |
| `pnpm --filter @card-flex/web e2e:watch` | The Byte watch page: embedding, no card before the reveal, verified result |

Measured results from each drill are in [`docs/findings/`](docs/findings/).

## Repository layout

```text
programs/card-flex/         Anchor program: tables, seats, money, salts, VRF, deal, betting, recovery
crates/card-types/          Canonical card encoding (no_std)
crates/fairness-core/       CF-Fairness v2 (no_std)
crates/fairness-verifier/   Offline verifier library + cf-verify CLI
crates/fairness-wasm/       The verifier as WebAssembly
crates/teen-patti-core/     Rules v1: ranking and the betting state machine (no_std)
packages/client-sdk/        TypeScript client: PDAs, IDL-driven accounts and instructions,
                            PER login, TEE attestation, fairness, rules, verifier
packages/probes/            Devnet drills and probes
apps/web/                   The player app (Next.js)
services/keeper/            Keeper: drives every table with permissionless steps
services/api/               Indexer + read-only HTTP API
services/admin/             cf-admin operator CLI
services/arena/             Byte arena gateway + house bots
byte/                       The Byte game document (Card Flex Arena)
ops/                        Hosting, Android app (TWA), dApp Store listing
docs/                       Status, ADRs, specs, findings, runbooks
scripts/                    Toolchain and deploy scripts
toolchain.env               Pinned versions (single source of truth)
```

## Documentation

| Document | What it is |
| --- | --- |
| [`docs/STATUS.md`](docs/STATUS.md) | What's done, in progress and next |
| [`docs/adr/`](docs/adr/) | Architecture decisions (toolchain, account lifecycle, fairness encoding, recovery, seats and money, indexer) |
| [`docs/spec/`](docs/spec/) | CF-Fairness v2 and the game rules v1, with test vectors |
| [`docs/findings/`](docs/findings/) | Measured results: latency, privacy, load, fees, recovery, web E2E |
| [`docs/runbooks/`](docs/runbooks/) | Deploy, keeper, alarms, incidents, multisig, Byte arena |
| [`docs/byte-arena-plan.md`](docs/byte-arena-plan.md) · [ADR 0008](docs/adr/0008-byte-arena.md) | The Byte integration: plan and decisions |

## Project status

Development is gate-driven, with no fixed release date.

| Phase | State |
| --- | --- |
| P0–P6: toolchain, private table, fairness, recovery, rules, game loop, money | ✅ done, verified on Devnet |
| G1 privacy · G2 verifier (10,000 hands) · G3 go/no-go on MagicBlock | ✅ passed |
| P7: SDK, indexer, admin, player app | ✅ done |
| P8: hardening (liveness, security review, ops, load, fees, monitoring) | ✅ done; multisig handover pending |
| P9: public Devnet release | 🚧 in progress: hosted Devnet build live; multi-machine load test next |

Mainnet is a separate decision after P9 and needs external audits.

## Security

- **Not audited. Devnet only.**
- Please report vulnerabilities privately to the maintainer
  ([@anindhabiswas25](https://github.com/anindhabiswas25)), not in a public
  issue.
- No secrets live in this repository: keypairs, `.env` files and test
  wallets are ignored by `.gitignore`, and program logs never contain card,
  salt or seed data (enforced by a test).

## Contributing

Pinned toolchain only
(changes need an ADR), one commit per ticket with the ticket id
(`CF-0xx: …`), `pnpm verify` must pass, and the frozen rules and fairness
bytes change only with a version bump.

## License

[Apache License 2.0](LICENSE). See [`NOTICE`](NOTICE). The license grants no
rights to the Card Flex name or logo.
