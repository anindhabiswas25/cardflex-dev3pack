import { test } from "node:test";
import assert from "node:assert/strict";
import { HANDS_TO_RANK, LEVELS, handsToRank, levelAt, rankPlayers, standings, type RankHand, type Tally } from "../src/ranking.ts";

const DAY = 86_400_000;
const NOON = 20_000 * DAY + DAY / 2;
let n = 0;
/** A hand: `winners` are wallets in `wallets`. */
const hand = (wallets: string[], winners: string[], o: Partial<RankHand> = {}): RankHand => ({
  table: "T", handNo: String(++n), indexedAt: NOON, verified: true, seats: wallets.map((wallet) => ({ wallet, won: winners.includes(wallet) })), ...o,
});
const everyone = () => true;
const tally = (hands: RankHand[], isPerson: (w: string) => boolean = everyone) => Object.fromEntries(rankPlayers(hands, isPerson).tallies);
const shuffled = <T,>(xs: T[], seed: number) => {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) { seed = (seed * 1103515245 + 12345) % 2147483648; const j = seed % (i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
};

test("2 to 6 players: 1 point for the hand, 10 for each opponent beaten", () => {
  for (let k = 2; k <= 6; k++) {
    const ws = ["A", "B", "C", "D", "E", "F"].slice(0, k);
    const t = tally([hand(ws, ["A"])]);
    assert.deepEqual(t.A, { points: 1 + 10 * (k - 1), hands: 1, wins: 1 }, `${k} players`);
    for (const w of ws.slice(1)) assert.deepEqual(t[w], { points: 1, hands: 1, wins: 0 });
  }
});

test("split wins: winners score only off those who didn't win", () => {
  const t = tally([hand(["A", "B", "C", "D"], ["A", "B"])]);
  assert.equal(t.A.points, 21);
  assert.equal(t.B.points, 21);
  assert.equal(t.C.points, 1);
  // Everyone splits: nobody was beaten.
  assert.deepEqual(tally([hand(["A", "B"], ["A", "B"])]).A, { points: 1, hands: 1, wins: 1 });
});

test("pair cap: the first 20 hands of a pair per day, the 21st counts for neither", () => {
  const t = tally(Array.from({ length: 25 }, () => hand(["A", "B"], ["A"])));
  assert.deepEqual(t, { A: { points: 220, hands: 20, wins: 20 }, B: { points: 20, hands: 20, wins: 0 } });
});

test("pair cap is per pair: a capped opponent gives nothing, a fresh one still counts", () => {
  const capped = Array.from({ length: 20 }, () => hand(["A", "B"], ["B"]));
  const t = tally([...capped, hand(["A", "B", "C"], ["A"])]);
  // A beat B (capped) and C (counts): 1 + 10, not 1 + 20.
  assert.deepEqual(t.A, { points: 20 + 11, hands: 21, wins: 1 });
  assert.equal(t.B.hands, 21, "B's hand still counts because of C");
  assert.equal(t.C.hands, 1);
});

test("which hands the cap keeps: indexed_at, then table, then hand number as a number", () => {
  // 21 hands at the same moment: number 100 is last, though "100" < "81" as text.
  const at = (no: number, won: string, table = "T") => hand(["A", "B"], [won], { handNo: String(no), table });
  const same = [...Array.from({ length: 20 }, (_, i) => at(80 + i, "A")), at(100, "B")];
  assert.equal(tally(same).B.wins, 0);
  // A later table is cut before a higher number on an earlier table.
  const tables = [...Array.from({ length: 20 }, (_, i) => at(80 + i, "A", "T1")), at(1, "B", "T2")];
  assert.equal(tally(tables).B.wins, 0);
  // An earlier time wins over both.
  const early = [...same.slice(0, 20), hand(["A", "B"], ["B"], { handNo: "100", indexedAt: NOON - 1 })];
  assert.equal(tally(early).B.wins, 1);
});

test("midnight UTC starts a new day for the cap", () => {
  const midnight = 20_001 * DAY;
  const last = Array.from({ length: 21 }, () => hand(["A", "B"], ["A"], { indexedAt: midnight - 1 }));
  const first = Array.from({ length: 21 }, () => hand(["A", "B"], ["A"], { indexedAt: midnight }));
  assert.equal(tally(last).A.hands, 20);
  assert.equal(tally([...last, ...first]).A.hands, 40);
});

test("bots and agents are neither ranked nor opponents", () => {
  const isPerson = (w: string) => !["BOT", "AGENT"].includes(w);
  const t = tally([hand(["A", "BOT"], ["A"]), hand(["A", "BOT", "AGENT", "B"], ["A"]), hand(["A", "B", "BOT"], ["BOT"])], isPerson);
  assert.deepEqual(t, { A: { points: 12, hands: 2, wins: 1 }, B: { points: 2, hands: 2, wins: 0 } });
});

test("unverified hands are left out and don't use up the cap", () => {
  const bad = Array.from({ length: 30 }, () => hand(["A", "B"], ["B"], { verified: false, indexedAt: NOON - 1 }));
  assert.deepEqual(tally([...bad, hand(["A", "B"], ["A"])]), { A: { points: 11, hands: 1, wins: 1 }, B: { points: 1, hands: 1, wins: 0 } });
});

test("one wallet in two seats is one person, never its own opponent", () => {
  assert.deepEqual(tally([hand(["A", "A"], ["A"])]), {});
  const h: RankHand = { ...hand([], []), seats: [{ wallet: "A", won: true }, { wallet: "A", won: false }, { wallet: "B", won: false }] };
  assert.deepEqual(tally([h]), { A: { points: 11, hands: 1, wins: 1 }, B: { points: 1, hands: 1, wins: 0 } });
});

test("ranked from the first counted hand, win or lose; a hand against a bot alone gives no rank", () => {
  const first = rankPlayers([hand(["A", "B"], ["A"])], everyone);
  assert.deepEqual(first.standings.map((s) => [s.rank, s.wallet, s.points]), [[1, "A", 11], [2, "B", 1]]);
  assert.equal(handsToRank(first.tallies.get("B")!.hands), 0);
  assert.equal(rankPlayers([hand(["A", "B"], ["A"])], (w) => w !== "B").standings.length, 0);
  assert.equal(handsToRank(0), HANDS_TO_RANK);
  assert.equal(handsToRank(500), 0);
});

test("ties: points, then win rate, then fewer hands, then address", () => {
  const order = (rows: Record<string, Tally>) => standings(new Map(Object.entries(rows))).map((s) => s.wallet);
  assert.deepEqual(order({ A: { points: 100, hands: 20, wins: 20 }, B: { points: 101, hands: 90, wins: 1 } }), ["B", "A"]);
  assert.deepEqual(order({ A: { points: 100, hands: 40, wins: 10 }, B: { points: 100, hands: 30, wins: 10 } }), ["B", "A"]);
  assert.deepEqual(order({ A: { points: 100, hands: 60, wins: 20 }, B: { points: 100, hands: 30, wins: 10 } }), ["B", "A"]);
  assert.deepEqual(order({ b: { points: 100, hands: 30, wins: 10 }, a: { points: 100, hands: 30, wins: 10 }, Z: { points: 100, hands: 30, wins: 10 } }), ["Z", "a", "b"]);
});

test("the same answer whatever order the hands arrive in", () => {
  const ws = ["A", "B", "C", "D", "E", "F", "G"];
  let seed = 7;
  const rnd = (k: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % k;
  const hands = Array.from({ length: 600 }, (_, i) => {
    const at = shuffled(ws, rnd(1e6)).slice(0, 2 + rnd(5));
    return hand(at, [at[rnd(at.length)]], { handNo: String(i), table: `T${rnd(3)}`, indexedAt: NOON + rnd(3) * DAY + rnd(4), verified: rnd(10) > 0 });
  });
  const want = rankPlayers(hands, everyone).standings;
  assert.ok(want.length >= 5);
  for (let s = 1; s <= 10; s++) assert.deepEqual(rankPlayers(shuffled(hands, s), everyone).standings, want);
});

test("levels", () => {
  assert.deepEqual(LEVELS.map((l) => [l.name, l.points]), [["Rookie", 0], ["Bluffer", 100], ["Captain", 500], ["Queen", 1500], ["King", 4000]]);
  assert.deepEqual(levelAt(0), { level: "Rookie", levelAt: 0, nextLevel: { name: "Bluffer", at: 100, pointsNeeded: 100 } });
  assert.equal(levelAt(99).level, "Rookie");
  assert.equal(levelAt(100).level, "Bluffer");
  assert.deepEqual(levelAt(462).nextLevel, { name: "Captain", at: 500, pointsNeeded: 38 });
  assert.deepEqual(levelAt(9_999), { level: "King", levelAt: 4000, nextLevel: null });
});
