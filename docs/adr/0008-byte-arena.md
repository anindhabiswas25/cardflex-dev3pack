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
