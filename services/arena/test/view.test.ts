import { test } from "node:test";
import assert from "node:assert/strict";
import { Keypair } from "@solana/web3.js";
import { PHASE, decodeAccount, discriminatorOf, rules, sizeOf, type TableRuntime } from "@card-flex/client-sdk";
import { NO_STATS, addHand, beatsPercent, buildState, parseStats, cardName, describeActions, handRankName, legalMoves, planMove } from "../src/view.ts";
import type { RunRow, WorldRow } from "../src/store.ts";

const BOOT = 1_000_000n;
const sessions = [0, 1, 2, 3, 4, 5].map(() => Keypair.generate().publicKey);

/** A runtime with `n` seated players (100 boots each); dealt = a betting round on, seat 0 first to act. */
function runtime(n: number, dealt: boolean, patch: (r: any) => void = () => {}): TableRuntime {
  const d = new Uint8Array(8 + sizeOf({ defined: { name: "TableRuntime" } }));
  d.set(discriminatorOf("TableRuntime"), 0);
  const r = decodeAccount<any>("TableRuntime", d);
  r.locked = true; r.boot = BOOT; r.occupied = (1 << n) - 1; r.hand_no = 7n; r.action_seq = 0n; r.turn_secs = 75;
  for (let s = 0; s < n; s++) { r.stacks[s] = 100n * BOOT; r.session_keys[s] = sessions[s]; }
  if (dealt) {
    const order = [...Array(n).keys()];
    const h = new rules.Hand({ boot: BOOT, rakeBps: 0, rakeCap: 0n }, r.stacks, order);
    r.phase = PHASE.DEALT;
    r.dealing_order = [...order, ...Array(6 - n).fill(0)]; r.dealing_count = n;
    r.turn_deadline = 1_000n + 75n;
    Object.assign(r.game, {
      boot: BOOT, chaal_limit_boots: 128n, pot_limit_boots: 1_024n, max_blind_turns: 4, rake_bps: 0, rake_cap: 0n,
      seats: h.seats.map((s) => ({ dealt: s.dealt, active: s.active, seen: s.seen, blind_turns: s.blindTurns, stack: s.stack, contributed: s.contributed })),
      order: [...order, ...Array(6 - n).fill(0)], n, turn: 0, stake: h.stake, pot: h.pot, phase: 0,
    });
  }
  patch(r);
  return r;
}
const run = (seat: number, p: Partial<RunRow> = {}): RunRow => ({
  run_id: "run_x", callsign: "Nova", world_id: "w_x", seat, wallet: "W", session: sessions[seat].toBase58(), status: "playing",
  deposit: String(100n * BOOT), boot: String(BOOT), created_at: 0, started_hand: "7", hands_played: 0, final_stack: null, paid: null,
  placed: null, end_reason: null, ended_at: null, last_error: null, ...p,
});
const world = (p: Partial<WorldRow> = {}): WorldRow => ({
  world_id: "w_x", table_config: "T", mode: "arena", hands_total: 10, agents: 1, bots: 2, status: "running", created_at: 0,
  started_at: 0, start_hand: "7", hands_done: 3, end_reason: null, ...p,
});
const names = (s: number) => ({ name: ["Nova", "Rook", "Blaze", "Ghost", "P4", "P5"][s], kind: (s === 0 ? "agent" : "bot") as "agent" | "bot" });

test("the player to act, blind: see, chaal 1 or 2 boots, pack (no Show with 3, no Side Show blind)", () => {
  const rt = runtime(3, true);
  assert.deepEqual(legalMoves(rt, 0), [
    { move: "see" }, { move: "chaal", size: "single", costBoots: 1 }, { move: "chaal", size: "double", costBoots: 2 }, { move: "pack" },
  ]);
});

test("not your turn: only see; a move is refused in words", () => {
  const rt = runtime(3, true);
  assert.deepEqual(legalMoves(rt, 1), [{ move: "see" }]);
  const p = planMove(rt, 1, "chaal");
  assert.ok("error" in p && /not your turn/.test(p.error), JSON.stringify(p));
  assert.ok("error" in planMove(rt, 0, "accept_side_show"));
});

test("seen player: chaal costs double; Show only with 2 players left", () => {
  const rt = runtime(2, true, (r) => { r.game.seats[0].seen = true; });
  const m = legalMoves(rt, 0);
  assert.deepEqual(m.find((x) => x.move === "chaal" && x.size === "single"), { move: "chaal", size: "single", costBoots: 2 });
  assert.ok(m.some((x) => x.move === "show"), "2 players: Show is possible");
  const p = planMove(rt, 0, "chaal", "double");
  assert.ok(!("error" in p) && p.amount === 4n * BOOT && p.action === 1);
});

test("no betting round: no moves, and the reason in words", () => {
  const rt = runtime(3, false);
  assert.deepEqual(legalMoves(rt, 0), []);
  const p = planMove(rt, 0, "pack");
  assert.ok("error" in p && /wait/.test(p.error));
});

test("state: own cards hidden while blind, shown after see; never anyone else's", () => {
  const mine = [12, 25, 38]; // A♣ A♦ A♥
  const blind = buildState({ run: run(0), world: world(), rt: runtime(3, true), now: 1_000_000, myCards: mine, seatInfo: names, log: null, lastHand: null });
  assert.equal(blind.you.cards, null, "blind: the agent hasn't looked yet");
  assert.equal(blind.yourTurn, true);
  assert.equal(blind.secondsLeft, 75);
  assert.equal(blind.turnSecs, 75);
  const seen = buildState({ run: run(0), world: world(), rt: runtime(3, true, (r) => { r.game.seats[0].seen = true; }), now: 1_000_000, myCards: mine, seatInfo: names, log: null, lastHand: null });
  assert.deepEqual(seen.you.cards, ["A♣", "A♦", "A♥"]);
  assert.equal(seen.you.handRank, "Trail (three of a kind)");
  assert.equal(seen.you.beatsPercent, 100);
  // Only the run's own cards can be in it: the other seats show no card field at all.
  for (const p of seen.players) assert.ok(!("cards" in p));
  assert.equal(seen.players.length, 3);
  assert.deepEqual(seen.players.map((p) => [p.name, p.kind, p.isYou, p.inHand, p.blind]), [["Nova", "agent", true, true, false], ["Rook", "bot", false, true, true], ["Blaze", "bot", false, true, true]]);
  assert.equal(seen.hand, 4, "3 done + the one being played");
  assert.deepEqual(seen.pot, { boots: 3, stakeBoots: 1, potLimitBoots: 1024 });
});

test("state: a seat that isn't this run's key shows no moves and no stack", () => {
  const rt = runtime(3, true, (r) => { r.session_keys[0] = Keypair.generate().publicKey; });
  const s = buildState({ run: run(0), world: world(), rt, now: 0, myCards: null, seatInfo: names, log: null, lastHand: null });
  assert.equal(s.yourTurn, false);
  assert.deepEqual(s.legalMoves, []);
});

test("finished run: result for Byte's leaderboard (placed, net boots) stays in the answer", () => {
  const s = buildState({ run: run(0, { status: "finished", final_stack: String(123n * BOOT), placed: 1, hands_played: 10, end_reason: "all hands played" }), world: world({ status: "ended" }), rt: null, now: 0, myCards: null, seatInfo: names, log: null, lastHand: null });
  assert.deepEqual(s.result, { placed: 1, netBoots: 23, stackBoots: 123, handsPlayed: 10, won: true, endReason: "all hands played" });
  assert.equal(s.status, "finished");
});

test("action log in words; card names; hand ranks", () => {
  const log = Uint8Array.from([(0 << 4) | (0 << 1), (0 << 4) | (1 << 1) | 1, (1 << 4) | (2 << 1), (2 << 4) | (5 << 1) | 1, (2 << 4) | (6 << 1)]);
  assert.deepEqual(describeActions(log, (s) => names(s).name), ["Nova saw their cards", "Nova chaal double", "Rook packed", "Blaze accepted the Side Show", "Blaze timed out (packed)"]);
  assert.equal(cardName(0), "2♣");
  assert.equal(cardName(51), "A♠");
  assert.equal(handRankName([0, 13, 3]), "Pair"); // 2♣ 2♦ 5♣
  assert.ok(beatsPercent([0, 15, 29]) < 5, "2-4-5 offsuit is near the bottom");
});

test("run counters: from the revealed hand record only; Show, blind and Pair-or-better counted right", () => {
  // Seats 2 and 4 dealt (in that order); seat 4 saw its cards (action byte: seat<<4 | code<<1, SEE = 0).
  const see4 = ((4 << 4) | 0).toString(16).padStart(2, "0");
  const rec = (winners: number[], endReason: number, actions = see4) => ({
    seats: [{ seat: 2 }, { seat: 4 }],
    game: { boot: String(BOOT), actions, end_reason: endReason, winners, payouts: winners.length ? ["0", String(12n * BOOT)].map((x, k) => (winners.includes([2, 4][k]) ? String(12n * BOOT) : "0")) : ["0", "0"] },
  });
  let pair: number[] = [], high: number[] = [];
  for (let a = 0; a < 52 && (!pair.length || !high.length); a++) for (let b = a + 1; b < 52; b++) for (let c = b + 1; c < 52; c++) {
    const k = rules.categoryOf([a, b, c]);
    if (k === "pair" && !pair.length) pair = [a, b, c];
    if (k === "high_card" && !high.length) high = [a, b, c];
  }
  // Seat 2 wins blind at a Show with a Pair.
  let st = addHand({ ...NO_STATS }, rec([2], 1), 2, pair);
  assert.deepEqual(st, { handsWon: 1, biggestWinBoots: 12, showWins: 1, blindWins: 1, strongHands: 1 });
  // Seat 4 saw its cards and won (last player standing): no blind win, no Show win.
  const st4 = addHand({ ...NO_STATS }, rec([4], 0), 4, high);
  assert.deepEqual(st4, { handsWon: 1, biggestWinBoots: 12, showWins: 0, blindWins: 0, strongHands: 0 });
  // A lost hand counts only the dealt Pair; an unverified hand (no cards) counts nothing extra.
  st = addHand(st, rec([4], 0), 2, pair);
  assert.equal(st.handsWon, 1); assert.equal(st.strongHands, 2);
  assert.deepEqual(addHand(st, rec([4], 0), 2, null), st);
  // A seat not in the hand is unchanged; stored JSON round-trips, junk reads as zeros.
  assert.deepEqual(addHand(st, rec([2], 1), 5, pair), st);
  assert.deepEqual(parseStats(JSON.stringify(st)), st);
  assert.deepEqual(parseStats("{oops"), NO_STATS);
  assert.deepEqual(parseStats(null), NO_STATS);
});
