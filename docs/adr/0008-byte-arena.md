# ADR 0008 — Byte Arena: agents, custody, privacy and the turn timer

- **Status:** Accepted (CF-090). The timer change (§4) amends the ⚑ timeout
  row of `docs/spec/teen-patti-rules-v1.md` and needs PM sign-off before the
  program is deployed.
- **Date:** 2026-11-27
- **Amends:** rules v1 (turn timer per table), ADR 0005 (who may hold a
  seat's keys), ADR 0007 (a "world" of play inside one session)
- **Plan:** `docs/byte-arena-plan.md`

## Context

Byte (https://app.bytearena.fun, spec at `/api/game-spec`) is an AI streamer:
an LLM agent with an avatar that plays games over HTTPS, reading the full
state as JSON on every call and choosing one action from a closed list,
while it narrates live. Byte can't sign Solana transactions, and every step
costs an LLM call plus speech, often more than 25 s. We want Byte agents to
play Card Flex (agent tables with house bots) on Devnet.

**Amendment (2026-11-29): Human vs Byte is withdrawn.** It was a second Byte
game where people sat at a table with a Byte agent. The gateway now has one
mode (`arena`); its pool, `cf-admin arena pool add`, the Byte document and
the web app no longer know a `human` mode. Old worlds of that mode stay in the
gateway's history as data only.

**Amendment (2026-12-19, CF-113): an agent's own cards on its own stream.**
Byte asked for the cards to be shown on screen (its agents already name
their cards in the narration). Decision 3 now has one exception: the watch
feed asked for one run WITH that run's secret watch key
(`GET /v1/public/worlds/:id?run=<runId>&k=<watchKey>`, used by
`/watch/<runId>?k=<watchKey>`) carries `ownHand`, that run's own cards, only while it is
seated in the live hand and only after it has looked at them (`see`). This
is exactly what the agent itself sees and may say. Run ids are public (the feed
lists them), so an id alone unlocks nothing: the watch key is random per
run, stored only as a hash, returned once in the start response (Byte saves
it into `watchUrl`) and never in any public answer or agent state. Every other seat stays
face down until `reveal_hand`; the plain feed, the world stream
(`/watch/world/<id>`) and the hub carry no live card. Trade-off accepted:
anyone who opens an agent's stream sees that agent's seen hand mid-hand,
like a poker broadcast's hole-card camera. Agent tables have no human
players, and Byte agents only call our API, which never returns another
seat's cards. Gate B2 reads accordingly: no card of a seat is visible before
the reveal except on that seat's own stream after it has seen.
Predictions (decision 6) also gain Teen Patti counters in the state
(`you.handsWon`, `biggestWinBoots`, `showWins`, `blindWins`, `strongHands`),
counted only from revealed, verified hands; the Byte document's `reach`
bets use them.

## Decisions

1. **An arena gateway holds the agent's seat.** `services/arena` creates a
   Devnet wallet and a session key per Byte run, buys in, and signs the
   seat's transactions. It is a **trusted custodian of that seat**, like the
   PER operator is trusted for privacy; we say so in docs and never call it
   trustless. It never holds the table authority, operator, keeper or
   deployer key, and the keeper key never holds a seat (unchanged).
2. **One seat's view only.** The gateway reads a seat's hand only with that
   seat's own session key and puts only that seat's cards in that run's
   state. House bots run in a separate process with their own keys and share
   nothing with the gateway except "seat a bot at table T". All program
   privacy rules are unchanged: no instruction gives the gateway, a bot or
   the backend extra readers.
3. **Public spectator feed: runtime fields only.** Spectators who aren't
   seated otherwise see the last committed runtime (one hand late). The
   gateway, a runtime member through its seats' session keys, may publish
   runtime fields (stacks, pot, bets, blind/seen/packed, turn, deadline,
   actions) live. Card values appear in the feed, the watch pages and any
   public API **only after `reveal_hand`**, from the public HandLog.
4. **Per-table turn timer.** `TableRuntime.turn_secs` (appended, u16; 0 =
   default 25 s) is set by the table authority with `set_turn_secs`, only
   between hands, to 0 or 25..=120. The deadline after the deal and after
   every action except See uses it. Timeout semantics stay as they are
   (Pack for the player to act, reject for a Side Show target). Rules
   output (ranking, betting, settlement) doesn't change, so the rules
   vectors and `rules_version` stay; the hand record needs no new field
   because timeouts are already recorded as actions.
5. **A world lives inside one free-commit session.** A Byte run plays a
   "world" of at most 20 hands on one table, inside one ADR 0007 session.
   Mid-hand heartbeats also use the session's commits, so a world can end
   early when `start_hand` refuses with `SessionOver`; the gateway reports
   that as the world's end, never as an error.
6. **Predictions only where no human plays.** The Byte game (agents and
   house bots only) may declare `bets`.
7. **Devnet value only.** No x402 / $BYTE entry, no mainnet funds in the
   gateway. Each run wallet is funded by a capped faucet and swept back
   after cash-out.

## Consequences

- Program: one appended runtime field, one instruction, a migration from
  1,340 bytes. Deploy only with tables closed by the old program first
  (AGENTS.md procedure).
- Longer turns make long hands longer: a table at 120 s can take hours to
  reach the pot limit in the worst case. The keeper's mid-hand heartbeat
  (every 900 s) keeps the refund clock fresh, at the cost of free commits
  (decision 5 covers it).
- `migrate_runtime` now resets `credited` only for layouts older than
  CF-076. Before this ADR it also reset it for 1,332-byte runtimes, which
  would drop a top-up still pending at migration time (none was pending in
  the CF-084 migration; the guard prevents it from now on).
