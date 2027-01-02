import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { AgentRecords } from "../src/agents.ts";
import { PlayerBoard } from "../src/board.ts";
import { rankPlayers } from "../src/ranking.ts";
import { apiHandler, startServer } from "../src/server.ts";
import { Store } from "../src/store.ts";
import { TABLE, seedHand, seedMany, wallet } from "./seed.ts";

const T0 = Date.UTC(2026, 11, 1, 12);
const [A, B, C, D, BOT] = [1, 2, 3, 4, 5].map(wallet);
const dir = () => mkdtempSync(join(tmpdir(), "cf-board-"));
async function api(store: Store, agents?: AgentRecords) {
  const board = new PlayerBoard(store, agents, 0);
  const handle = apiHandler(store, agents, board);
  const get = async (path: string) => { await board.refresh(); return handle("GET", new URL(path, "http://x")) as { status: number; body: any }; };
  return { board, get };
}
/** A arena database file with these bots and finished agent runs. */
function arena(bots: string[], runs: string[] = [], file = join(dir(), "arena.db")) {
  const db = new DatabaseSync(file);
  db.exec("CREATE TABLE runs (wallet TEXT, callsign TEXT, status TEXT); CREATE TABLE bot_wallets (wallet TEXT, name TEXT)");
  for (const b of bots) db.prepare("INSERT INTO bot_wallets VALUES (?, 'Rook')").run(b);
  for (const r of runs) db.prepare("INSERT INTO runs VALUES (?, 'Nova', 'finished')").run(r);
  return { file, db };
}
/** Silences the expected log lines and returns them. */
async function logged(f: () => Promise<void>) {
  const lines: string[] = [], { error, warn, log } = console;
  console.error = console.warn = console.log = (...a: unknown[]) => { lines.push(a.join(" ")); };
  try { await f(); } finally { Object.assign(console, { error, warn, log }); }
  return lines;
}

test("GET /players/:wallet/card: every number on the card", async () => {
  const store = new Store();
  // 20 hands A beats B, then one A loses, then three A wins (B and A are past the cap after hand 20).
  for (let i = 0; i < 20; i++) seedHand(store, { no: i, at: T0 + i, wallets: [A, B], winners: [0], cards: [[0, 15, 30], [1, 16, 31]] });
  seedHand(store, { no: 20, at: T0 + 20, wallets: [A, B], winners: [1], seen: [0] });
  // A wins with nothing while B packed a trail of aces: a bluff. Pot 40 boots of a small boot.
  seedHand(store, { no: 21, at: T0 + 21, wallets: [A, B], winners: [0], endReason: "last_player", cards: [[0, 15, 30], [12, 25, 38]], boot: 1_000n, pot: 40_000n });
  // More lamports but fewer boots: not the biggest pot.
  seedHand(store, { no: 22, at: T0 + 22, wallets: [A, C], winners: [0], cards: [[11, 24, 37], [1, 16, 31]], boot: 1_000_000n, pot: 9_000_000n });
  seedHand(store, { no: 23, at: T0 + 23, wallets: [A, C], winners: [0] });
  const { get } = await api(store);
  const { status, body } = await get(`/players/${A}/card`);
  assert.equal(status, 200);
  const { bestHand, biggestPot, bestBluff, updatedAt, month, ...rest } = body;
  assert.deepEqual(rest, {
    wallet: A, person: true, rank: 1, rankedPlayers: 3, handsToRank: 0, handsNeeded: 1, points: 242, level: "Bluffer", levelAt: 100, nextLevel: { name: "Captain", at: 500, pointsNeeded: 258 },
    countedHands: 22, wins: 22, winRate: 1, verifiedHands: 24, verifiedWins: 23, style: "blind", streak: 3, firstPlayedAt: T0, lastPlayedAt: T0 + 23,
  });
  assert.ok(Date.now() - updatedAt < 5_000);
  assert.deepEqual([bestHand.hand, bestHand.handRank, bestHand.cards, bestHand.cardIds], ["22", "Trail", ["K♣", "K♦", "K♥"], [11, 24, 37]]);
  assert.deepEqual([biggestPot.hand, biggestPot.potBoots, biggestPot.table], ["21", 40, TABLE]);
  assert.deepEqual([bestBluff.hand, bestBluff.beatRank, bestBluff.beatIds], ["21", "Trail", [12, 25, 38]]);
  const c = (await get(`/players/${C}/card`)).body;
  assert.deepEqual([c.rank, c.handsToRank, c.countedHands, c.points, c.level, c.streak], [3, 0, 2, 2, "Rookie", 0]);
});

test("a wallet with no hands gets an empty card; a bad address gets 400", async () => {
  const { get } = await api(new Store());
  const r = await get(`/players/${D}/card`);
  assert.equal(r.status, 200);
  assert.deepEqual([r.body.rank, r.body.handsToRank, r.body.points, r.body.level, r.body.verifiedHands, r.body.winRate, r.body.bestHand, r.body.biggestPot, r.body.bestBluff, r.body.style, r.body.firstPlayedAt], [null, 1, 0, "Rookie", 0, 0, null, null, null, null, null]);
  for (const bad of ["x", "0OIl", `${A}1`, A.slice(0, 20), "%E0%A4%A", "..%2f", `${A}%20`, "1".repeat(200)]) assert.equal((await get(`/players/${bad}/card`)).status, 400, bad);
  assert.deepEqual((await get("/leaderboard")).body.rows, []);
});

test("GET /leaderboard: order, paging and limits", async () => {
  const store = new Store();
  seedMany(store, 3_000, { players: 150, days: 20 });
  const { get } = await api(store);
  const all = (await get("/leaderboard?limit=100")).body;
  assert.ok(all.total > 100);
  assert.equal(all.rows.length, 100);
  assert.deepEqual(all.rows.map((r: any) => r.rank), Array.from({ length: 100 }, (_, i) => i + 1));
  assert.deepEqual(Object.keys(all.rows[0]), ["rank", "wallet", "points", "level", "hands", "wins", "winRate", "lastPlayedAt"]);
  assert.deepEqual((await get("/leaderboard?limit=10&offset=40")).body.rows, all.rows.slice(40, 50));
  assert.equal((await get("/leaderboard?limit=5000")).body.rows.length, 100);
  assert.equal((await get("/leaderboard")).body.rows.length, 50);
  assert.equal((await get("/leaderboard?limit=-3&offset=abc")).body.rows[0].rank, 1);
  assert.equal((await get("/leaderboard?limit=0")).body.rows.length, 1);
  assert.deepEqual((await get(`/leaderboard?offset=${all.total}`)).body.rows, []);
  // A card says the same as its row.
  const row = all.rows[17], card = (await get(`/players/${row.wallet}/card`)).body;
  assert.deepEqual([card.rank, card.points, card.level, card.countedHands, card.wins, card.winRate, card.lastPlayedAt], [row.rank, row.points, row.level, row.hands, row.wins, row.winRate, row.lastPlayedAt]);
});

test("hands written by another connection show up, and adding bit by bit equals starting fresh", async () => {
  const file = join(dir(), "hands.db");
  const reader = new Store(file), keeper = new Store(file);
  seedMany(keeper, 800, { players: 30, days: 5 });
  const { get, board } = await api(reader);
  const before = (await get("/leaderboard")).body;
  // Late arrivals on days that were already scored, out of order.
  for (let i = 0; i < 40; i++) seedHand(keeper, { table: wallet(900_009), no: i, at: Date.UTC(2026, 9, 1) + 1000 * ((i * 7) % 40), wallets: [wallet(3), wallet(4), D], winners: [2] });
  const after = (await get("/leaderboard?limit=100")).body;
  assert.notDeepEqual(after, before);
  const fresh = new PlayerBoard(new Store(file), undefined, 0);
  await logged(() => fresh.refresh());
  assert.deepEqual(after.rows, fresh.leaderboard(100, 0)!.rows);
  assert.deepEqual({ ...board.card(D), updatedAt: 0 }, { ...fresh.card(D), updatedAt: 0 });
  // And equals the pure rules over the raw tables.
  const hands = (reader.db.prepare("SELECT * FROM hands").all() as any[]).map((h) => ({ table: h.config, handNo: h.hand_no, indexedAt: h.indexed_at, verified: h.verified === 1, seats: reader.handSeats(h.config, h.hand_no).map((s) => ({ wallet: s.wallet, won: s.won === 1 })) }));
  assert.deepEqual(after.rows.map((r: any) => [r.wallet, r.points, r.hands]), rankPlayers(hands, () => true).standings.slice(0, 100).map((r) => [r.wallet, r.points, r.hands]));
});

test("the board looks at the database at most once per interval", async () => {
  const store = new Store();
  const board = new PlayerBoard(store, undefined, 300);
  await logged(() => board.refresh());
  const first = board.card(A)!.verifiedHands;
  seedHand(store, { no: 1, at: T0, wallets: [A, B], winners: [0] });
  await board.refresh();
  assert.deepEqual([first, board.card(A)!.verifiedHands], [0, 0]);
  await new Promise((r) => setTimeout(r, 320));
  await board.refresh();
  assert.equal(board.card(A)!.verifiedHands, 1);
});

test("bots and agents are never ranked, also when they become known later", async () => {
  const store = new Store();
  for (let i = 0; i < 20; i++) seedHand(store, { no: i, at: T0 + i, wallets: [A, B, BOT], winners: [0] });
  const { file, db } = arena([BOT]);
  const { get } = await api(store, new AgentRecords(store, file));
  assert.deepEqual((await get("/leaderboard")).body.rows.map((r: any) => [r.wallet, r.points]), [[A, 220], [B, 20]]);
  const bot = (await get(`/players/${BOT}/card`)).body;
  assert.deepEqual([bot.person, bot.rank, bot.points, bot.verifiedHands], [false, null, 0, 20]);
  db.prepare("INSERT INTO runs VALUES (?, 'Nova', 'finished')").run(B);
  assert.deepEqual((await get("/leaderboard")).body.rows, [], "B turned out to be an agent: nobody has a human opponent left");
});

test("an arena database that can't be read pauses ranking and says so", async () => {
  const store = new Store();
  for (let i = 0; i < 20; i++) seedHand(store, { no: i, at: T0 + i, wallets: [A, BOT], winners: [1] });
  const broken = join(dir(), "broken.db"), noTable = join(dir(), "old.db"), missing = join(dir(), "missing.db");
  writeFileSync(broken, "not a database, just some text that is long enough to be read as a header".repeat(20));
  new DatabaseSync(noTable).exec("CREATE TABLE runs (wallet TEXT, callsign TEXT, status TEXT)");
  for (const path of [broken, noTable, missing]) {
    const lines = await logged(async () => {
      const { get } = await api(store, new AgentRecords(store, path));
      assert.equal((await get("/leaderboard")).status, 503);
      assert.match((await get(`/players/${A}/card`)).body.error, /paused/);
      assert.equal((await get("/players/nope/card")).status, 400);
    });
    assert.equal(lines.filter((l) => /CAN'T READ THE LIST OF BOTS/.test(l)).length, 1, "logged once, not on every refresh");
  }
  // The gateway makes its database later: ranking starts by itself.
  await logged(async () => {
    const late = new AgentRecords(store, missing), { get } = await api(store, late);
    assert.equal((await get("/leaderboard")).status, 503);
    const { db } = arena([BOT], [], missing);
    assert.equal((await get("/leaderboard")).status, 200);
    assert.equal((await get(`/players/${BOT}/card`)).body.person, false);
    // It breaks again: the last list stays in use, bots stay out.
    db.exec("DROP TABLE bot_wallets");
    seedHand(store, { no: 99, at: T0 + 99, wallets: [A, B], winners: [0] });
    assert.equal((await get(`/players/${BOT}/card`)).body.person, false);
    assert.equal((await get(`/players/${A}/card`)).body.points, 11);
  });
});

test("GET /players/:wallet is unchanged, over HTTP too", async () => {
  const store = new Store();
  seedHand(store, { no: 1, at: T0, wallets: [A, B], winners: [0] });
  seedHand(store, { no: 2, at: T0 + 1, wallets: [A, B], winners: [1], verified: false });
  const want = {
    wallet: A, handsPlayed: 2, handsWon: 1, net: "0",
    recent: [
      { table: TABLE, handNo: "2", seat: 0, net: "-4000000", won: false, endReason: "show", verified: false, cards: [0, 14, 28], others: [B] },
      { table: TABLE, handNo: "1", seat: 0, net: "4000000", won: true, endReason: "show", verified: true, cards: [0, 14, 28], others: [B] },
    ],
  };
  const server = await startServer(store, 0, "127.0.0.1", undefined, new PlayerBoard(store));
  const at = `http://127.0.0.1:${(server.address() as any).port}`;
  try {
    assert.deepEqual(await (await fetch(`${at}/players/${A}`)).json(), want);
    assert.equal((await (await fetch(`${at}/players/anything`)).json()).handsPlayed, 0);
    await logged(async () => { assert.equal((await (await fetch(`${at}/players/${A}/card`)).json()).verifiedHands, 1, "the first request waits for the board"); });
    assert.equal((await fetch(`${at}/players/bad/card`)).status, 400);
    assert.equal((await fetch(`${at}/leaderboard`)).status, 200);
    assert.equal((await fetch(`${at}/leaderboard`, { method: "POST" })).status, 405);
  } finally { server.close(); }
});

const day = (d: number, h = 0) => Date.UTC(2027, 2, d, h);
test("month board: this month's hands only, level from all hands, places gained in a week, points to the next", async () => {
  const store = new Store();
  let no = 0, now = day(20);
  const play = (at: number, wallets: string[], winners: number[]) => seedHand(store, { no: no++, at, wallets, winners });
  for (let i = 0; i < 12; i++) play(Date.UTC(2027, 1, 10 + i), [D, C], [0]); // February: D has 132 points
  play(day(2), [A, B], [0]); // A 11, B 1
  for (let i = 0; i < 2; i++) play(day(18, i), [B, D], [0]); // B 23, D 2
  const board = new PlayerBoard(store, undefined, 0, { now: () => now });
  await logged(() => board.refresh());
  assert.deepEqual(board.leaderboard(9, 0, "month")!.rows.map((r) => [r.rank, r.wallet, r.points, r.level]), [[1, B, 23, "Rookie"], [2, A, 11, "Rookie"], [3, D, 2, "Bluffer"]]);
  assert.equal(board.leaderboard(9, 0)!.rows[0].wallet, D);
  assert.deepEqual([board.card(B)!.month.moved, board.card(A)!.month.moved, board.card(D)!.month.moved], [1, -1, null]);
  assert.deepEqual([board.card(B)!.month.next, board.card(A)!.month.next, board.card(D)!.rank, board.card(C)!.month.rank], [null, { rank: 1, points: 13 }, 1, null]);
  // A new month starts empty, with no new hand needed.
  now = Date.UTC(2027, 3, 1);
  await logged(() => board.refresh());
  assert.deepEqual([board.leaderboard(9, 0, "month")!.total, board.leaderboard(9, 0)!.total, board.card(B)!.month.rank], [0, 4, null]);
});

test("a start date keeps older hands out of the rank, not out of the history", async () => {
  const store = new Store();
  seedHand(store, { no: 1, at: day(1), wallets: [A, B], winners: [0] });
  seedHand(store, { no: 2, at: day(5), wallets: [B, C], winners: [0] });
  const board = new PlayerBoard(store, undefined, 0, { from: day(5), now: () => day(6) });
  await logged(() => board.refresh());
  assert.deepEqual(board.leaderboard(9, 0)!.rows.map((r) => r.wallet), [B, C]);
  assert.deepEqual([board.card(A)!.rank, board.card(A)!.points, board.card(A)!.verifiedHands], [null, 0, 1]);
});
