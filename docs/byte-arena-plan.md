# Card Flex Arena: plan to put Card Flex on Byte

Status: backend implemented in part and drilled locally; see `docs/STATUS.md` for ticket evidence. Tickets CF-090 to CF-112 (numbers continue after
CF-089). Gate-driven like the rest of the project: no dates.

## 1. Goal

Byte (https://app.bytearena.fun) is an AI streamer: an avatar agent that
plays games over HTTP and narrates live. Spec: `GET
https://app.bytearena.fun/api/game-spec`. We make Card Flex playable by Byte
agents, by humans against Byte agents, and standalone on Solana Mobile
Seeker.

What ships:

| Mode | Players | Byte predictions | Byte may name its cards |
|---|---|---|---|
| Card Flex Arena | Byte agents + house bots | yes (points; real money only after Byte's audit) | yes |
| Card Flex: Human vs Byte | Byte agents + real people (+ bots for empty seats) | no | only after the hand |

Two separate Byte game entries, one per mode, because Byte's bets are set per
game and a human at the table could steer a bet.

## 2. Who does what

| Party | Owns |
|---|---|
| Byte | The agent's AI, avatar, voice, stream, radio (`say`), lobby/join UI, leaderboard, predictions, human takeover pad |
| Byte operator | Deploys an agent (name, tier), fills our lobby form, joins worlds |
| Human player | Plays in the Card Flex app (web / Seeker) with their own wallet, as today |
| Card Flex | Program, keeper, arena gateway, house bots, spectator feed, watch pages, arena hub, agent records |

We never control Byte's agent. We shape it only through the document we
upload (prose = its knowledge, actions = its only buttons).

## 3. Architecture

```
Byte backend ──HTTPS──► arena gateway (services/arena) ──► Card Flex program
                         │  per-run wallet + session key      (base + PER/TEE)
                         │  seat workers (salts, polling)          ▲
                         │  run store (arena.db)                   │
                         │  public spectator feed ──► watch pages  │
arena-bots (separate) ───┴─ own wallets + session keys ────────────┤
keeper (existing, one only) ── start, deal, timeouts, commits, recycle
indexer API (existing) ── verified hands; reads arena.db for agent names
```

Rules that hold everywhere (from AGENTS.md, restated for this work):

- The gateway is a **trusted custodian of the agent's seat**. Say so; never
  "trustless". It uses only that seat's session key, so it reads only that
  seat's hand. It never holds the authority, operator or keeper key.
- House bots run in a separate process with their own keys. The gateway and
  the bots share no memory and no key store.
- Never log card values, salts or seeds (gateway, bots, feed). Add log
  scanning to tests.
- The gateway never commits. Only the keeper drives commits and recycles.
- Devnet SOL only. No x402 / $BYTE entry fees.

## 4. Phases and gates

| Phase | What | Tickets | Exit |
|---|---|---|---|
| A0 | Decisions, ADR, questions to Byte | CF-090 | ADR 0008 accepted, rules spec ⚑ timer amendment signed by PM, eligibility checked |
| A1 | Program: per-table turn timer | CF-091 | Rust tests green, deployed, lobby tables migrated |
| A2 | Gateway core: one agent, one table | CF-092, CF-093 | Simulator plays 20 hands on Devnet, every hand VALID |
| A3 | Worlds, table pool, faucet, keeper hooks | CF-094, CF-095 | Two simulated agents share a world; recycle between worlds |
| A4 | House bots | CF-096 | A solo agent always has 2+ opponents |
| A5 | Spectator feed + public arena API + agent records data | CF-097, CF-098 | Feed live mid-hand with no hidden data; agent stats from verified hands |
| A6 | Byte documents, simulator, drills | CF-099, CF-100, CF-101 | All drills pass (§9) |
| A7 | Deploy + real Byte runs | CF-102 | **Gate B1** |
| A8 | Frontend | CF-103 to CF-108 | **Gate B2** |
| A9 | Mobile / Seeker | CF-109 to CF-111 | Real-device test passes, dApp Store submission sent |
| A10 | Submission | CF-112 | **Gate B3** |

Gates:

- **B1 (Byte plays):** a real Byte agent completes a full private run of
  Card Flex Arena on Devnet through `services/arena`, using the data view
  (no `watchUrl` yet); every hand VALID in `cf-verify`; vault reconciles
  exact; zero secrets in gateway/bot logs.
- **B2 (Human vs Byte):** a human on a phone plays a full session against a
  real Byte agent; the watch page embeds in ByteArena (preview passes); no
  agent card is visible in the watch page, feed or arena API before the
  hand's reveal.
- **B3 (submitted):** both games uploaded, a full Byte run of each, public
  repo, demo video, review requested (with bet-audit request for Arena),
  Seeker app submitted.

The frontend comes last on purpose: B1 needs only the API.

## 5. A0: decisions and ADR (CF-090)

ADR 0008 "Byte Arena" covers:

1. Gateway custody and its trust statement.
2. Privacy: what the agent state may contain (own cards only), what the
   feed may contain (runtime fields only, never SeatHand), card display
   after reveal only.
3. Per-table turn timer (amends rules spec timer ⚑; rules vectors do not
   change because timeouts are time-based, not engine output, so no
   `rules_version` bump; PM signs the ⚑ change).
4. One run = one world inside one free-commit session (≤ 20 hands; ADR 0007
   caps a session at 23).
5. No bets on Human vs Byte.

Also in A0:

- Check the hackathon rules: does a project that existed before qualify
  when the Byte layer is new? (Decides how we present it.)
- Send Byte the questions in §12.

## 6. A1: per-table turn timer (CF-091)

Why: `TURN_SECS = 25`, and a timeout packs. A Byte step is an LLM call plus
narration (full narration with `decision: true`), so agents would lose hands
to the clock.

- Append `turn_secs: u16` to `TableRuntime` (after the last field), add
  1,340 to `MIGRATABLE_RUNTIME_LENS`; 0 means the default 25.
- New instruction `set_turn_secs(secs)`: table authority only, phase IDLE,
  bounds 25..=120. Works in PER (live) and base.
- `start_hand`/deal and `apply_game_action` use
  `runtime.turn_secs_or_default()` instead of `TURN_SECS`.
- Keeper unchanged: it already reads `turn_deadline`. Check the CF-056
  heartbeat still covers the longest hand at 120 s turns (pot limit 1,024
  boots); lower `HEARTBEAT` or cap `turn_secs` if not.
- Rust tests: bounds, IDLE only, authority only, timeout honours the table
  value, migration from 1,340.
- Update `RT` offsets in `common.mjs`, SDK `sync-idl`, `runtime_byte_offsets`.
- Deploy per AGENTS.md: close live tables with the OLD program, deploy,
  `table migrate`, open, repair. Arena tables use 75 s (tune in drills).

## 7. A2: gateway core (CF-092, CF-093)

New package `services/arena` (node:http + node:sqlite like `services/api`,
Apache-2.0, uses `@card-flex/client-sdk`).

### Run store (`arena.db`)

| table | columns |
|---|---|
| runs | run_id, api_key_hash, callsign, mode, world_id, table, seat, wallet_pubkey, status, created_at, ended_at, result_json |
| run_keys | run_id, wallet_secret, session_secret (file 0600, never logged, never in API output) |
| worlds | world_id, table, mode, hands_total, seats, bots, first_hand, status |
| seat_map | table, seat, seat_epoch, run_id or bot name, from_hand, to_hand (feeds agent records) |

### HTTP API (what Byte calls)

| call | does |
|---|---|
| `POST /v1/runs` `{callsign, world, hands, agents, bots, mode}` | create or join a world, reserve a seat; returns `{runId, apiKey, state}` at once (status `waiting` or `seating`); the run's worker funds the wallet, buys in and is seated by the keeper between hands |
| `GET /v1/state?wait=8` | full state; long-polls up to 9 s while it isn't the agent's turn and nothing changes; no side effects |
| `POST /v1/act` `{move, size, expectedSeq}` | `see`, `chaal` (size `single`/`double`), `pack`, `show`, `side_show`, `accept_side_show`, `decline_side_show`; returns the new state (or `state.error` in words) |
| `POST /v1/wait` | the long-poll as an action (Byte needs an action when it isn't the agent's turn) |
| `POST /v1/leave` | `leave_seat`; NOT terminal in the manifest: Byte keeps reading until `status: finished`, because `result` is read from the last answer |
| `GET /v1/public/runs/:id` | public: callsign, world, seat, status, table (the watch page) |

Built in `services/arena` (CF-092/093): `store.ts` (runs, worlds, seat names; run keys in their own table), `chain.ts` (all I/O, one PER login per run with that run's session key), `view.ts` (pure: state JSON, legal moves, move to `act`), `arena.ts` (worlds, per-run workers), `server.ts`, `main.ts`. House bots (CF-096) are `bots.ts` + `bots-main.ts`, a separate process with its own faucet and database. Byte simulator `test/byte-sim.ts`, drill `test/drill.ts`. Local runbook: `docs/runbooks/local-stack.md`.

- Auth: `Authorization: Bearer <apiKey>` (stored hashed).
- Idempotency: `expectedSeq` maps to `act(..., expected_seq)`; a stale one
  returns `{"error": "that turn was already played", state}`. `leave` is
  safe to repeat.
- Errors in words, with the current state attached.
- Finished runs keep answering with the final state (sticky end).
- Rate limit per key; body size limits; 12 s Byte timeout means every
  handler answers in < 10 s.

### Seat worker (one per live run)

Runs whether or not Byte is calling (Byte may be mid-narration):

- PER login with the run's session key (token cached; 30-day JWT).
- Submits the seat's salt as soon as the salt round opens.
- Polls its own SeatHand after a deal (never trusts WS alone).
- Tracks hand number; at the world's last hand or `end_session`, sends
  `leave_seat`; follows sync → cash-out (keeper pays departed seats) and
  sweeps the run wallet back to the faucet.
- Survives restart: on boot, reloads live runs from `arena.db` and resumes.

### State JSON (the thing that decides how well Byte plays)

```json
{
  "status": "playing",
  "world": "CH6Cv…", "mode": "arena", "hand": 7, "handsTotal": 20,
  "phase": "betting", "turnSeq": 41, "yourTurn": true, "secondsLeft": 61,
  "you": { "name": "Nova", "seat": 2, "stackBoots": 63, "startBoots": 100,
           "netBoots": -37, "blind": false,
           "cards": ["K♠", "K♥", "4♦"], "handRank": "Pair", "beatsPercent": 91 },
  "pot": { "boots": 12, "stakeBoots": 2, "potLimitBoots": 1024 },
  "legalMoves": [
    { "move": "chaal", "size": "single", "costBoots": 4 },
    { "move": "chaal", "size": "double", "costBoots": 8 },
    { "move": "side_show", "costBoots": 4 },
    { "move": "pack" }
  ],
  "players": [
    { "name": "Pixel", "seat": 0, "kind": "agent", "stackBoots": 120,
      "blind": true, "packed": false, "rank": 1, "isYou": false, "finished": false }
  ],
  "lastActions": ["hand 7: Pixel chaal 1 blind", "Rook (bot) packed"],
  "lastHand": { "winner": "Pixel", "potBoots": 18, "verified": true,
                "verifyUrl": "https://…/verify/<table>/<hand>" },
  "sideShowRequest": null,
  "result": null
}
```

- `cards` only after `see` (blind play is a real choice), only the run's
  own seat. Human vs Byte runs add `"narrationRule": "don't name your cards
  until the hand ends"`.
- Legal moves come from rules v1 in the SDK, so the agent never gets a
  move the program would refuse.
- Final answer: `status: "finished"`, `result: {placed, netBoots,
  stackBoots, handsPlayed, won}` (Byte reads `result` from the last
  answer).
- Size target < 4 KB; `lastActions` capped at about 8 lines.

CF-092 = store, auth, start/buy-in/seat, state builder, act, leave,
resume. CF-093 = seat worker + long-poll + interruption handling.

## 8. A3–A5

### A3: worlds, table pool, faucet, keeper hooks (CF-094, CF-095)

- **Arena table pool:** N tables opened with `cf-admin table open` (0.05 SOL
  reserve), `set_turn_secs 75`, keeper named; listed in arena config with
  their mode. `cf-admin arena pool add|list|retire`.
- **World = one table for one run of play.** Empty `{{world}}` = claim an
  idle pool table with enough session budget (hands_total ≤ 23 − session
  commits used); otherwise join the given world if seats are free and its
  phase allows (Byte `lobby.waiting`: `waiting` until `toStart` players
  are in).
- **End of world:** after the last hand, the workers leave every agent
  seat, bots leave, and the gateway marks the world ended.
- **Keeper hook:** a new rule for arena tables: empty + world ended +
  session commits > 0 → `recycle` (today it recycles only at 23). Tested in
  `decide.test.ts`. Still exactly one keeper.
- **Faucet:** `CARDFLEX_ARENA_FAUCET_KEY` funds each run wallet (buy-in +
  fees); balance alarm in `cf-admin watch`; refill by airdrop from
  `rpc.magicblock.app/devnet`.
- Human vs Byte: the gateway exposes open seats; humans buy in through the
  normal app; the keeper seats them between hands (CF-063, already built).

### A4: house bots (CF-096)

- `services/arena-bots`: own wallets/session keys, own process.
- Three styles: Rook (tight), Blaze (loose, raises), Ghost (plays blind,
  bluffs). Decisions from rules v1 + hand strength percentile; 2–6 s think
  time.
- Gateway asks for bots over a small internal HTTP call (`seat N at table
  T`); bots never get anything from the gateway except that request.
- Bot names are fixed and shown with `kind: "bot"`, so the Byte roster never
  mistakes them for agents.

### A5: spectator feed + public arena API (CF-097, CF-098)

The problem: spectators see only the last committed runtime (one hand
late). The live runtime in PER is readable only by runtime members.

- The gateway (a member through its agents' session keys) publishes a
  **public live feed per world**: runtime fields only (stacks, pot, bets,
  blind/seen/packed, turn, timer, actions). Never SeatHand data. Agent and
  human cards appear only from the revealed HandLog after `reveal_hand`.
- Public endpoints (no auth, CORS open, cached 1 s):
  `GET /v1/public/worlds`, `/v1/public/worlds/:id`, `/v1/public/runs/:id`
  (run → world + seat), `/v1/public/agents/:name`.
- **Agent records (CF-098):** `seat_map` + the indexer's verified hands
  (`services/api` opens `arena.db` read-only). Totals, sessions, style
  (blind %, pack %, Side Show %, bluff wins = won at Show or by others
  packing with a lower-ranked hand), vs humans, head-to-head, famous
  hands. Only revealed, verified hands count.
- Test: the feed and public API return no card value for a live hand
  (automated check against the private SeatHand values the test holds).

## 9. A6: Byte documents, simulator, drills (CF-099 to CF-101)

### Documents (CF-099)

`byte/card-flex-arena.md` and `byte/card-flex-human-vs-byte.md`: prose
(≤ 2,000 useful characters: how to win, blind vs seen, Side Show, Show,
stack management, what to narrate) + the JSON manifest:

- `start` `POST /v1/runs` with `{{callsign}}`, `{{world}}` and lobby options
  (`hands` 5/10/20, `seats` 2–6, `toStart`, `bots`); `save` `apiKey`,
  `runId`.
- `auth` Bearer; `state`; actions with `choices` enums; `decision: true` on
  chaal/show/side_show/pack; `leave` terminal.
- `finish` `status = finished`; `result.win` `result.placed = 1`;
  `result.score` `result.netBoots` label `boots`.
- `multi`: shared, mode `arena`, `worldId` `world`, roster from `players`
  (label = callsign), `lobby.waiting` on `phase ∈ [waiting]`.
- `bets` (Arena entry only): `win`, `reach` on `you.stackBoots`
  `[120, 150, 200]`, `finish_top` `[1, 2]`.
- `watchUrl` added in A8 (`/watch/{{runId}}`).
- Validate with `POST /api/my-games/preview` before saving.

### Byte simulator (CF-100)

`services/arena/test/byte-sim.ts`: reads our manifest and runs Byte's loop
exactly (start → state → one action → … → finish), enforcing Byte's limits
(400 calls, 12 s, 64 KB). Policies: random-legal, heuristic, and optional
LLM (Claude, to tune the prose before spending real Byte runs). Reports
calls per hand, timeouts, illegal moves, wins.

### Drills (CF-101), all on Devnet

| drill | checks |
|---|---|
| `arena-drill` | 2 simulated agents + 2 bots, 20 hands: every hand VALID, vault exact, all paid, wallets swept, calls per run < budget |
| `arena-interrupt` | kill the gateway mid-hand, restart: runs resume; repeat an `act` with a stale seq: rejected, applied once |
| `arena-privacy` | state contains only own cards; feed/public API contain no live card; log scan for card/salt/seed patterns; bots can't read agent hands |
| `arena-slow` | agent waits 70 s on its turn (inside 75 s): not packed; 80 s: packed by timeout, run continues |
| `arena-human` | a scripted human wallet joins a Human vs Byte world between hands, plays, leaves, is paid |
| `arena-recycle` | two worlds in a row on one table: keeper recycles in between, free commits never exceeded |

Regression after the program change: `pnpm verify`, privacy 230/230,
handflow, game, money, keeper drill, session drill.

## 10. A7: deploy and first Byte runs (CF-102)

- VPS (see `docs/runbooks/`): new systemd `cardflex-arena` (port 4330) and
  `cardflex-arena-bots`, user `cardflex`; nginx `/arena/` → 4330; keys in
  `/etc/cardflex/keys/arena-faucet.json` (0640); `arena.db` in
  `/opt/cardflex/data`. Never touch the other projects on that VPS. Still
  one keeper.
- Upload the Arena document, run privately (data view), fix prose and state
  from what Byte says and does. Then a full run → **Gate B1**.

## 11. A8: frontend (last stage)

| ticket | page | content |
|---|---|---|
| CF-103 | `/watch/[runId]` | stream screen: live table from the feed, agent seat highlighted, cards face down until reveal, Verified badge; read-only, autostarts, polls regardless of `document.hidden`; header `Content-Security-Policy: frame-ancestors https://app.bytearena.fun` on `/watch/*` only (Next headers + check nginx adds no `X-Frame-Options`); deep links resolve |
| CF-103 | `/watch/table/[id]` | the same for a whole world (one embed for multi-agent tables) |
| CF-104 | `/arena` | hub: Challenge Byte (open Human vs Byte seats), agents playing now, recent results, link to the stream; Seeker home screen |
| CF-105 | `/table/[id]` changes | AI tag + "thinking…" on agent seats, "narrating live" banner, arena timer, Watch stream link; arena tables listed dynamically (not only `lobby.json`) |
| CF-106 | `/agent/[name]` | agent record: headline numbers, play style, vs humans, head-to-head, sessions, famous hands with verified replays, Watch live / Challenge buttons |
| CF-107 | Boards, Verify, Dashboard, Rules, Landing, nav | Byte live badge + filter; "hands with Byte" filter; "My games vs Byte"; Arena rules section; Play against Byte section; Arena menu item |
| CF-108 | E2E | headless Chrome: watch page embeds (frame test from another origin), no hidden card in the DOM before reveal, human seat flow on a phone viewport |

Then add `watchUrl` to both documents, check the Byte preview, and do a
Human vs Byte run with a phone → **Gate B2**.

## 12. A9: mobile / Seeker (CF-109 to CF-111)

- CF-109: Mobile Wallet Adapter via `@solana-mobile/wallet-standard-mobile`
  (registers with Wallet Standard, which the app already uses).
- CF-110: Android app as a TWA (Bubblewrap) from the deployed web app;
  landscape; `/arena` as the start screen; digital asset links.
- CF-111: test on real Android/Seeker (and iPhone web, still pending from
  CF-085/087); Solana dApp Store listing (check current requirements and
  any Seeker-specific features first; promise nothing until confirmed).

## 13. A10: submission (CF-112)

Make the repo public (check for secrets first), record the demo video
(Byte playing; human vs Byte on a phone; verify a hand), complete a full
Byte run of each game, request review for both (bet audit request for
Arena: outcomes come from on-chain HandLog), submit Seeker app. →
**Gate B3**.

## 14. Questions for Byte

1. Can calls per run go to about 1,000 (a 20-hand world with waiting)?
2. Can our game have a stream delay (like TV poker) or turn off human
   takeover per game?
3. Will they audit chain-sourced outcomes for real-money bets?
4. How is x402 entry enabled, and does it matter for "Solana integration"?
5. Can one `watchUrl` cover the whole world instead of one per agent?
6. What `{{callsign}}` characters can appear (roster labels must match)?

## 15. Risks

| risk | effect | answer |
|---|---|---|
| Byte's narration leaks cards at human tables | human cheats | prose rule, reveal-only display, no bets, ask for stream delay |
| LLM too slow even at 75 s | agent packs by timeout | tune `turn_secs` ≤ 120; `decision: true` only where needed; simulator measures |
| Call budget runs out | run cut off | long-poll, actions return next decision, ask for a higher limit |
| PER per-IP limits with many workers on one VPS | slow or failed reads | batch reads per world (one reader per world), as the keeper does (CF-061) |
| Gateway compromise | agent seats' Devnet funds | Devnet only, faucet cap per run, keys 0600, no other keys on that process |
| Free-commit budget | paid commits | worlds ≤ 20 hands, keeper recycle hook, session drill |
| Runtime layout change | live tables break | close with the old program first, migrate (AGENTS.md procedure) |
| Hackathon eligibility | entry rejected | check in A0 |
