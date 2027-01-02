# ADR 0009 — Player ranking v1

- **Status:** Accepted (CF-114); month board and start date added in CF-115
- **Date:** 2027-01-02
- **Code:** `services/api/src/ranking.ts` (pure rules), `services/api/src/board.ts` (cache over the database)

## Context

Players want a rank to show. The indexer (ADR 0006) already rebuilds and
verifies every hand, so a rank can come from checked results only. It must be
hard to farm with two friendly wallets, say nothing about money, and give the
same answer every time for the same data.

Ranks are for fun on Devnet. They carry no value of any kind.

## Rules (v1)

1. Only hands with `verified = 1` are used. Hands indexed before this ADR count too.
2. A **person** is a wallet that `AgentRecords.wallets()` doesn't list (AI
   agents and house bots). Only people are ranked, and only people are opponents.
3. **Pair cap.** Two people who meet count for each other in their first
   **20 hands per UTC day**. Hands are ordered by `indexed_at`, then table
   address, then hand number (as a number). Later hands of that pair that day
   don't count. The next UTC day starts again at zero.
4. For a player, a hand **counts** if at least one human opponent at it still counts.
5. A counted hand gives **1 point**. If the player won it, it also gives
   **10 points for each counted human opponent who did not win** (so players
   who split a pot score nothing off each other).
6. A player is **ranked from their first counted hand**, won or lost
   (`HANDS_TO_RANK = 1`; 20 in the first draft, changed before release). The
   rank moves with every hand indexed after that. A wallet that has only
   played bots has no rank yet.
7. Order: points (more first), win rate over counted hands (higher first),
   counted hands (fewer first), wallet address (byte order). No two wallets are
   equal, so the order is total.
8. **Levels** come from points alone: Rookie 0, Bluffer 100, Captain 500,
   Queen 1,500, King 4,000 (`LEVELS` in `ranking.ts`, the only place to change
   them). Rank 1 gets a "champion" look. It is not a level.
9. Tokens, pots and net results never affect points, level or order.

## Month board and start date (CF-115)

- **This month** is the same rules over the hands of the current calendar month
  (UTC), so everyone starts again on the 1st. **All time** never resets and
  gives the level. Cards, posts and share images show the month's rank; without
  one they show the all-time rank.
- **Places gained** compare the month's rank now with the rank at the end of the day
  7 days ago, or of the 1st if that is later. Nobody has an arrow on the 1st.
- **Start date:** hands indexed before `CARDFLEX_RANK_FROM` never count for
  rank on either board. They stay in the history and the other card numbers.

One wallet in two seats of a hand is one person: it won if either seat won, and
it isn't its own opponent.

## `indexed_at` is not when the hand was played

`indexed_at` is when our indexer stored the hand, normally a few seconds after
it ended. The program doesn't record a time per hand. Consequences:

- a hand played just before midnight UTC can fall on the next day for the pair cap;
- if the indexer was down, hands it picks up later get the later time;
- "first played" and "last played" on a card are index times.

The order is still fixed once a hand is stored, because `indexed_at` never changes.

## Bots must never be ranked as people

- **No arena database configured:** there is no list of bots. Everyone is
  treated as a person and the API logs a warning once.
- **Configured but unreadable** (missing file, missing table, error): the error
  is logged. If the list was read before, that last list stays in use. If it
  never was, ranking is **paused**: both endpoints answer 503 rather than
  ranking bots.
- An agent's wallet is listed when its run finishes. Until then its hands count
  as a person's; when it appears, the whole board is scored again without it.

## Computing it

The board is computed once and kept in memory. Every 15 s at most it compares
the row count and the last rowid of `hands` with what it has read, which also
sees hands written by the keeper's process. New hands are read in small slices.
Because the pair cap resets each day, a day's score depends only on that day's
hands: only the days that got new hands are scored again. The result doesn't
depend on the order hands were inserted.

## Other numbers on a card

Best hand, biggest pot won (in boots), best bluff, favourite style and winning
streak use **all** verified hands, including those against bots and past the
cap. They don't affect rank. Best hand and best bluff share their logic with
agent records (`famous.ts`). Favourite style is whether the player's first bet
in a hand was usually blind or seen (a tie is blind).

## Known limits

- Two people can still trade wins for 20 hands a day per pair, and someone
  with many wallets has many pairs. Acceptable for a Devnet board that is for fun.
- Changing any number above is a new version: say so here and re-score everything.
