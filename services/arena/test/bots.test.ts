import { test } from "node:test";
import assert from "node:assert/strict";
import { PHASE, decodeAccount, discriminatorOf, rules, sizeOf, type TableRuntime } from "@card-flex/client-sdk";
import { STYLES, botDecide } from "../src/bots.ts";

const BOOT = 1_000_000n;
function dealt(n: number, patch: (r: any) => void = () => {}): TableRuntime {
  const d = new Uint8Array(8 + sizeOf({ defined: { name: "TableRuntime" } }));
  d.set(discriminatorOf("TableRuntime"), 0);
  const r = decodeAccount<any>("TableRuntime", d);
  r.boot = BOOT; r.occupied = (1 << n) - 1; r.phase = PHASE.DEALT;
  for (let s = 0; s < n; s++) r.stacks[s] = 100n * BOOT;
  const order = [...Array(n).keys()];
  const h = new rules.Hand({ boot: BOOT, rakeBps: 0, rakeCap: 0n }, r.stacks, order);
  Object.assign(r.game, {
    boot: BOOT, chaal_limit_boots: 128n, pot_limit_boots: 1_024n, max_blind_turns: 4,
    seats: h.seats.map((s) => ({ dealt: s.dealt, active: s.active, seen: s.seen, blind_turns: s.blindTurns, stack: s.stack, contributed: s.contributed })),
    order: [...order, ...Array(6 - n).fill(0)], n, turn: 0, stake: h.stake, pot: h.pot, phase: 0,
  });
  patch(r);
  return r;
}
const style = (n: string) => STYLES.find((s) => s.name === n)!;
const TRAIL = [12, 25, 38], TRASH = [0, 15, 29]; // A A A ; 2 4 5 offsuit

test("not its turn: a bot waits", () => {
  assert.equal(botDecide(style("Rook"), { rt: dealt(3), seat: 1, cards: null, blindBets: 0, rnd: 0.9 }), null);
});

test("blind: plays blind up to its style's limit, then sees", () => {
  assert.deepEqual(botDecide(style("Ghost"), { rt: dealt(3), seat: 0, cards: null, blindBets: 3, rnd: 0.9 }), { move: "chaal", size: "single" });
  assert.deepEqual(botDecide(style("Rook"), { rt: dealt(3), seat: 0, cards: null, blindBets: 1, rnd: 0.9 }), { move: "see" });
});

test("seen: a trail raises, trash packs (no bluff), every choice is legal", () => {
  const seen = dealt(3, (r) => { r.game.seats[0].seen = true; });
  assert.deepEqual(botDecide(style("Rook"), { rt: seen, seat: 0, cards: TRAIL, blindBets: 0, rnd: 0.9 }), { move: "chaal", size: "double" });
  assert.deepEqual(botDecide(style("Rook"), { rt: seen, seat: 0, cards: TRASH, blindBets: 0, rnd: 0.9 }), { move: "pack" });
  const two = dealt(2, (r) => { r.game.seats[0].seen = true; });
  assert.deepEqual(botDecide(style("Blaze"), { rt: two, seat: 0, cards: TRAIL, blindBets: 0, rnd: 0.9 }), { move: "show" });
});

test("names are distinct and there are enough for a full table of bots", () => {
  assert.equal(new Set(STYLES.map((s) => s.name)).size, STYLES.length);
  assert.ok(STYLES.length >= 5);
});
