// Made-up hands for tests only (ranking, timing, the web app's rank E2E).
// Never used by the API itself.
import { PublicKey } from "@solana/web3.js";
import type { Store } from "../src/store.ts";

/** A valid address that depends only on `n`. */
export function wallet(n: number): string {
  const b = new Uint8Array(32).fill(7);
  new DataView(b.buffer).setUint32(0, Math.imul(n + 1, 2654435761) >>> 0);
  new DataView(b.buffer).setUint32(4, n);
  return new PublicKey(b).toBase58();
}
export type SeedHand = {
  table?: string; no: number; at: number; wallets: string[]; winners: number[];
  /** Three card ids per seat. */
  cards?: number[][]; pot?: bigint; boot?: bigint; endReason?: string; verified?: boolean;
  /** Seats (indexes) whose first bet is after looking at their cards. */
  seen?: number[];
};
export const TABLE = wallet(900_000);
export function seedHand(store: Store, h: SeedHand) {
  const config = h.table ?? TABLE, hand_no = String(h.no), boot = h.boot ?? 1_000_000n, pot = h.pot ?? boot * BigInt(4 * h.wallets.length);
  const actions = h.wallets.flatMap((_, s) => [...(h.seen?.includes(s) ? [s << 4] : []), (s << 4) | (1 << 1)]);
  const share = h.winners.length ? pot / BigInt(h.winners.length) : 0n, bet = pot / BigInt(h.wallets.length);
  store.insertHand(
    {
      config, hand_no, end_reason: h.endReason ?? "show", winners_json: JSON.stringify(h.winners), pot: String(pot), rake: "0", verified: h.verified === false ? 0 : 1, verify_json: "[]", indexed_at: h.at,
      record_json: JSON.stringify({ seats: h.wallets.map((wallet, seat) => ({ seat, wallet })), game: { boot: String(boot), actions: Buffer.from(actions).toString("hex") } }),
    },
    h.wallets.map((w, seat) => {
      const payout = h.winners.includes(seat) ? share : 0n;
      return { config, hand_no, seat, wallet: w, start_stack: "0", contributed: String(bet), payout: String(payout), net: String(payout - bet), cards_json: JSON.stringify(h.cards?.[seat] ?? [seat * 3, seat * 3 + 14, seat * 3 + 28]), won: h.winners.includes(seat) ? 1 : 0 };
    }),
  );
}
/** `count` random (but repeatable) hands between `players` wallets over `days` days. */
export function seedMany(store: Store, count: number, o: { players?: number; days?: number; from?: number } = {}) {
  const { players = 400, days = 60, from = Date.UTC(2026, 9, 1) } = o;
  let seed = 42;
  const rnd = (k: number) => (seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff) % k;
  store.db.exec("PRAGMA synchronous = OFF");
  for (let i = 0; i < count; i++) {
    const at = new Set<number>(), seats = 2 + rnd(5);
    while (at.size < seats) at.add(Math.min(rnd(players), rnd(players)));
    const deck = Array.from({ length: 52 }, (_, c) => c);
    for (let k = 0; k < seats * 3; k++) { const j = k + rnd(52 - k); [deck[k], deck[j]] = [deck[j], deck[k]]; }
    seedHand(store, {
      table: wallet(900_000 + (i % 3)), no: i, at: from + Math.floor((i / count) * days * 86_400_000), wallets: [...at].map(wallet), winners: [rnd(seats)],
      cards: Array.from({ length: seats }, (_, s) => deck.slice(s * 3, s * 3 + 3)), pot: BigInt(2 + rnd(200)) * 1_000_000n, endReason: rnd(2) ? "show" : "last_player", seen: rnd(2) ? [0, 2] : [1], verified: rnd(50) > 0,
    });
  }
}
