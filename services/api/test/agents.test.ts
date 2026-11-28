import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { DatabaseSync } from "node:sqlite";
import { AgentRecords } from "../src/agents.ts";
import { apiHandler } from "../src/server.ts";
import { Store } from "../src/store.ts";

const BOOT = 1_000_000n;
const AGENT = "WalletNova", BOT = "WalletRook", HUMAN = "WalletAlice", IMPOSTOR = "WalletFake";
/** One verified hand at table T: Nova (seat 0) vs Rook (bot, seat 1) and Alice (human, seat 2). */
function hand(store: Store, no: number, novaNet: bigint, novaWon: boolean, verified = true, actions = "") {
  const seats = [{ seat: 0, wallet: AGENT }, { seat: 1, wallet: BOT }, { seat: 2, wallet: HUMAN }];
  store.insertHand(
    { config: "T", hand_no: String(no), end_reason: "show", winners_json: "[]", pot: String(6n * BOOT), rake: "0", verified: verified ? 1 : 0, verify_json: "[]", record_json: JSON.stringify({ seats, game: { actions } }), indexed_at: 0 },
    seats.map((s) => ({ config: "T", hand_no: String(no), seat: s.seat, wallet: s.wallet, start_stack: "0", contributed: "0", payout: "0", net: String(s.seat === 0 ? novaNet : 0n), cards_json: s.seat === 0 ? "[12,25,38]" : "[0,15,29]", won: s.seat === 0 && novaWon ? 1 : 0 })),
  );
}
function arenaDb() {
  const p = `${mkdtempSync(`${tmpdir()}/agents-`)}/arena.db`;
  const db = new DatabaseSync(p);
  db.exec(`CREATE TABLE runs (run_id TEXT, callsign TEXT, wallet TEXT, world_id TEXT, seat INTEGER, status TEXT, deposit TEXT, boot TEXT, final_stack TEXT, placed INTEGER, hands_played INTEGER, end_reason TEXT, created_at INTEGER, ended_at INTEGER, verified INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE worlds (world_id TEXT, table_config TEXT, mode TEXT, hands_total INTEGER);
    CREATE TABLE bot_wallets (wallet TEXT PRIMARY KEY, name TEXT);
    INSERT INTO worlds VALUES ('w1', 'T', 'arena', 3);
    INSERT INTO bot_wallets VALUES ('${BOT}', 'Rook');
    INSERT INTO runs VALUES ('run1', 'Nova', '${AGENT}', 'w1', 0, 'finished', '${100n * BOOT}', '${BOOT}', '${54n * BOOT}', 1, 3, 'all hands played', 1, 2, 1);
    -- An impostor typed the callsign "Nova" without the operator's start key: never counts.
    INSERT INTO runs VALUES ('run2', 'Nova', '${IMPOSTOR}', 'w1', 3, 'finished', '${100n * BOOT}', '${BOOT}', '${900n * BOOT}', 1, 3, 'all hands played', 5, 6, 0);`);
  db.close();
  return p;
}

test("agent records come from VERIFIED hands only, and tell humans from bots", () => {
  const store = new Store();
  // Nova: blind chaal (seat 0, code 1) then see (code 0) in hand 1; a Side Show (code 4) in hand 2.
  hand(store, 1, 3n * BOOT, true, true, Buffer.from([(0 << 4) | (1 << 1), (0 << 4) | 0]).toString("hex"));
  hand(store, 2, 1n * BOOT, true, true, Buffer.from([(0 << 4) | (4 << 1)]).toString("hex"));
  hand(store, 3, -50n * BOOT, false, false); // NOT verified: must not count
  const a = new AgentRecords(store, arenaDb());
  assert.deepEqual(a.list(), [{ name: "Nova", source: "byte", sessions: 1, wins: 0, netBoots: 4, best: 4, hands: 2, lastAt: 2 }]);
  const r = a.record("Nova")!;
  assert.equal(r.totals.hands, 2, "the unverified hand is left out");
  assert.equal(r.totals.handsWon, 2);
  assert.deepEqual(r.style, { blindPct: 50, packPct: 0, sideShowPct: 50, showPct: 0, timeouts: 0 });
  assert.deepEqual(r.vs.humans, { hands: 2, won: 2, net: 4 });
  assert.deepEqual(r.vs.bots, { hands: 2, won: 2, net: 4 });
  assert.equal((r.famous.bestHand as { handRank: string }).handRank, "Trail");
  assert.equal(a.record("Nobody"), null);
  const api = apiHandler(store, a);
  assert.equal(api("GET", new URL("http://x/agents/Nova")).status, 200);
  assert.equal(api("GET", new URL("http://x/agents/Nobody")).status, 404);
  const ws = api("GET", new URL("http://x/agents/wallets")).body as { wallet: string; kind: string; name: string }[];
  assert.deepEqual(ws.find((w) => w.wallet === AGENT), { wallet: AGENT, kind: "agent", name: "Nova" });
  assert.deepEqual(ws.find((w) => w.wallet === IMPOSTOR), { wallet: IMPOSTOR, kind: "agent", name: "unverified agent" });
  assert.deepEqual(ws.find((w) => w.wallet === BOT), { wallet: BOT, kind: "bot", name: "Rook" });
});

test("without the arena database the agents endpoints don't exist", () => {
  const api = apiHandler(new Store(), new AgentRecords(new Store(), undefined));
  assert.equal(api("GET", new URL("http://x/agents")).status, 404);
});
