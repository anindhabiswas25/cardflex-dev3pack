import { openLedger } from "../src/chain.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { Keypair, PublicKey, type Connection } from "@solana/web3.js";
import { PHASE, decodeAccount, discriminatorOf, rules, sizeOf, type SeatLedger, type TableConfig, type TableRuntime } from "@card-flex/client-sdk";
import { Arena } from "../src/arena.ts";
import { Store } from "../src/store.ts";
import { arenaHandler, startServer } from "../src/server.ts";
import { BotStore, COMPANION, House } from "../src/bots.ts";
import { Readable } from "node:stream";
import type { IncomingMessage } from "node:http";
import type { Chain, HandLogView } from "../src/chain.ts";

const BOOT = 1_000_000n;

function emptyRuntime(): any {
  const d = new Uint8Array(8 + sizeOf({ defined: { name: "TableRuntime" } }));
  d.set(discriminatorOf("TableRuntime"), 0);
  const r = decodeAccount<any>("TableRuntime", d);
  r.locked = true; r.boot = BOOT; r.hand_no = 1n; r.turn_secs = 75;
  return r;
}

/** An in-memory table: buy-in → the "keeper" seats at once; act bumps action_seq; leave departs; cash-out closes the ledger. */
class FakeChain implements Chain {
  faucet = Keypair.generate().publicKey;
  config = Keypair.generate().publicKey;
  rt: any = emptyRuntime();
  ledgers = new Map<number, any>();
  calls: string[] = [];
  balances = new Map<string, bigint>();
  async readTable(_c: PublicKey) {
    const seated = [...this.ledgers.keys()].reduce((m, s) => m | (1 << s), 0);
    return { cfg: { max_seats: 6, seated } as unknown as TableConfig, live: true, committed: this.rt as TableRuntime };
  }
  async readLedger(_c: PublicKey, seat: number) { return (this.ledgers.get(seat) ?? null) as SeatLedger | null; }
  async readSeats(configs: PublicKey[]) {
    const ledgers = [0, 1, 2, 3, 4, 5].map((s) => (this.ledgers.get(s) ?? null) as SeatLedger | null);
    const seated = [...this.ledgers.keys()].reduce((m, s) => m | (1 << s), 0);
    return configs.map(() => ({ cfg: { max_seats: 6, seated, status: 1, min_buy_in: 40n * BOOT } as unknown as TableConfig, live: true, ledgers }));
  }
  async balance(pk: PublicKey) { return this.balances.get(pk.toBase58()) ?? 0n; }
  async fund(to: PublicKey, lamports: bigint) { this.balances.set(to.toBase58(), (this.balances.get(to.toBase58()) ?? 0n) + lamports); this.calls.push("fund"); }
  async buyIn(_w: Keypair, _c: PublicKey, seat: number, amount: bigint, session: PublicKey) {
    this.calls.push(`buy_in ${seat}`);
    this.ledgers.set(seat, { session_key: session, left: false, buy_in: amount, synced_stack: amount });
    this.rt.occupied |= 1 << seat; this.rt.session_keys[seat] = session; this.rt.stacks[seat] = amount; this.rt.seat_epoch[seat] = 1;
  }
  async login() { return {} as Connection; }
  async readRuntime() {
    const r = this.rt;
    return { ...r, stacks: [...r.stacks], session_keys: [...r.session_keys], wallets: [...r.wallets], seat_epoch: [...r.seat_epoch], dealing_order: [...r.dealing_order], game: structuredClone(r.game) } as TableRuntime;
  }
  async readSeatHand(_c: Connection, _cfg: PublicKey, seat: number) { return { handNo: this.rt.hand_no, cards: [12, 25, 38 + seat], dealt: true }; }
  async readHandLog(): Promise<HandLogView | null> { return null; }
  async submitSalt(_c: Connection, _s: Keypair, _cfg: PublicKey, seat: number) { this.calls.push(`salt ${seat}`); this.rt.salts_in |= 1 << seat; }
  async act(_c: Connection, _s: Keypair, _cfg: PublicKey, action: number, _amount: bigint, seq: bigint) {
    this.calls.push(`act ${action} @${seq}`);
    await new Promise((r) => setTimeout(r, 30));
    this.rt.action_seq = seq + 1n;
  }
  async leave(_c: Connection, _s: Keypair, _cfg: PublicKey, seat: number) {
    this.calls.push(`leave ${seat}`);
    this.rt.occupied &= ~(1 << seat); this.rt.departed |= 1 << seat;
    this.ledgers.get(seat).left = true;
  }
  async cashOut(_p: Keypair, _c: PublicKey, seat: number) { this.calls.push(`cash_out ${seat}`); this.ledgers.delete(seat); }
  async sweep() { this.calls.push("sweep"); return 1n; }
  verify() { return { overall: "VALID" as const, checks: [], deck: null, error: null }; }

  /** Deals a betting round to the seated players (seat order), first seat to act. */
  deal() {
    const order = [0, 1, 2, 3, 4, 5].filter((s) => (this.rt.occupied >> s) & 1);
    const h = new rules.Hand({ boot: BOOT, rakeBps: 0, rakeCap: 0n }, this.rt.stacks, order);
    this.rt.phase = PHASE.DEALT; this.rt.dealing_count = order.length;
    this.rt.dealing_order = [...order, ...Array(6 - order.length).fill(0)];
    Object.assign(this.rt.game, {
      boot: BOOT, chaal_limit_boots: 128n, pot_limit_boots: 1_024n, max_blind_turns: 4,
      seats: h.seats.map((s) => ({ dealt: s.dealt, active: s.active, seen: s.seen, blind_turns: s.blindTurns, stack: s.stack, contributed: s.contributed })),
      order: [...order, ...Array(6 - order.length).fill(0)], n: order.length, turn: 0, stake: h.stake, pot: h.pot, phase: 0,
    });
  }
}

function setup(o: { idleSecs?: number; startKey?: string; verifiedCallsigns?: string[] } = {}) {
  const chain = new FakeChain();
  let now = 1_000_000;
  const arena = new Arena(new Store(), chain, {
    tables: [chain.config], buyInBoots: 100n, feeMargin: 10_000_000n, verifyBase: "http://v", waitSecs: 180, idleSecs: o.idleSecs ?? 300,
    tickMs: 1_000_000, now: () => now, log: () => {}, startKey: o.startKey, verifiedCallsigns: o.verifiedCallsigns,
  });
  return { chain, arena, advance: (ms: number) => { now += ms; } };
}

test("a world that waits for 2 agents: the second join starts it; both buy in and are seated", async () => {
  const { chain, arena } = setup();
  const a = await arena.open({ callsign: "Nova", hands: 5, agents: 2, bots: 0 });
  assert.equal(a.state.status, "waiting");
  assert.equal(a.state.worldStatus, "waiting");
  await assert.rejects(arena.open({ callsign: "bad<name>" }), /callsign/);
  const b = await arena.open({ callsign: "Pixel", world: a.state.world });
  assert.equal(b.state.worldStatus, "running");
  await arena.tick(); // buy in
  await arena.tick(); // seen seated
  assert.deepEqual(chain.calls.filter((c) => c.startsWith("buy_in")), ["buy_in 0", "buy_in 1"]);
  assert.equal((await arena.state(a.runId)).status, "playing");
  assert.equal((await arena.state(b.runId)).status, "playing");
  await assert.rejects(arena.open({ callsign: "Echo", world: "w_nope" }), /no world/);
});

test("only a run started with the operator's start key is verified (agent records)", async () => {
  const { arena } = setup({ startKey: "operator-start-key-123" });
  const real = await arena.open({ callsign: "Byte", startKey: "operator-start-key-123", hands: 5, agents: 3, bots: 0 });
  const fake = await arena.open({ callsign: "Byte", startKey: "guess", world: real.state.world });
  const none = await arena.open({ callsign: "Byte", world: real.state.world });
  assert.deepEqual([real, fake, none].map((r) => arena.store.run(r.runId)!.verified), [1, 0, 0]);
  const open = setup(); // no key configured: nothing is verified
  const r = await open.arena.open({ callsign: "Byte", startKey: "", hands: 5, agents: 2, bots: 0 });
  assert.equal(open.arena.store.run(r.runId)!.verified, 0);
  const listed = setup({ startKey: "operator-start-key-123", verifiedCallsigns: ["Byte"] });
  const ok = await listed.arena.open({ callsign: "Byte", startKey: "operator-start-key-123", hands: 5, agents: 2, bots: 0 });
  const other = await listed.arena.open({ callsign: "Nova", startKey: "operator-start-key-123", world: ok.state.world });
  assert.deepEqual([ok, other].map((x) => listed.arena.store.run(x.runId)!.verified), [1, 0], "the key verifies only listed callsigns");
});

test("a stale expectedSeq is refused in words and nothing is sent; two moves at once send one", async () => {
  const { chain, arena } = setup();
  const a = await arena.open({ callsign: "Nova", hands: 5, agents: 2, bots: 0 });
  await arena.open({ callsign: "Pixel", world: a.state.world });
  await arena.tick(); await arena.tick();
  chain.deal();
  await arena.tick();
  const s = await arena.state(a.runId);
  assert.equal(s.yourTurn, true);
  assert.equal(s.turnSeq, 1 * 10_000 + 0, "turnSeq = hand × 10000 + move");
  const stale = await arena.act(a.runId, "chaal", "single", s.turnSeq + 5);
  assert.match(stale.error!, /already played/);
  assert.equal(chain.calls.filter((c) => c.startsWith("act")).length, 0);
  const [x, y] = await Promise.all([arena.act(a.runId, "chaal", "single", s.turnSeq), arena.act(a.runId, "chaal", "single", s.turnSeq)]);
  assert.equal(chain.calls.filter((c) => c.startsWith("act")).length, 1, "exactly one transaction");
  assert.ok([x.error, y.error].some((e) => e && /still being sent/.test(e)));
  const bad = await arena.act(a.runId, "fly", undefined, s.turnSeq);
  assert.match(bad.error!, /unknown move/);
});

test("salts are submitted once per hand for dealt seats only", async () => {
  const { chain, arena } = setup();
  const a = await arena.open({ callsign: "Nova", hands: 5, agents: 2, bots: 0 });
  await arena.open({ callsign: "Pixel", world: a.state.world });
  await arena.tick(); await arena.tick();
  chain.rt.phase = PHASE.SALTS_PENDING; chain.rt.dealing_order = [0, 1, 0, 0, 0, 0]; chain.rt.dealing_count = 2;
  await arena.tick(); await arena.tick();
  assert.deepEqual(chain.calls.filter((c) => c.startsWith("salt")).sort(), ["salt 0", "salt 1"]);
});

test("leave: seat departs, is paid, wallet swept; the final answer carries the result", async () => {
  const { chain, arena } = setup();
  const a = await arena.open({ callsign: "Nova", hands: 5, agents: 2, bots: 0 });
  await arena.open({ callsign: "Pixel", world: a.state.world });
  await arena.tick(); await arena.tick();
  const l = await arena.leave(a.runId);
  assert.equal(l.status, "leaving");
  await arena.tick(); // departed → paying
  await arena.tick(); // ledger left → cash_out
  const sweep = chain.sweep.bind(chain);
  chain.sweep = async () => { throw new Error("transport unavailable"); };
  await arena.tick();
  assert.equal((await arena.state(a.runId)).status, "paying");
  chain.sweep = sweep;
  await arena.tick(); // ledger gone and sweep confirmed → finished
  const s = await arena.state(a.runId);
  assert.equal(s.status, "finished");
  assert.equal(s.result!.netBoots, 0);
  assert.ok(chain.calls.includes("cash_out 0") && chain.calls.includes("sweep"));
  const again = await arena.leave(a.runId);
  assert.equal(again.status, "finished", "leave is safe to repeat");
});

test("an agent that never calls after start leaves after 90 s (its LLM failed), a calling one keeps idleSecs", async () => {
  const { chain, arena, advance } = setup({ idleSecs: 300 });
  const a = await arena.open({ callsign: "Nova", hands: 5, agents: 2, bots: 0 });
  const b = await arena.open({ callsign: "Pixel", world: a.state.world });
  await arena.tick(); await arena.tick();
  await arena.state(b.runId); // Pixel called once: the full 300 s apply
  advance(91_000); await arena.tick();
  assert.ok(chain.calls.includes("leave 0"), "Nova never called: leaves after 90 s");
  assert.ok(!chain.calls.includes("leave 1"), "Pixel called: still within its 300 s");
  assert.match(arena.store.run(a.runId)!.end_reason!, /no call for 90 s/);
});

test("an agent that stops calling leaves its seat after idleSecs (it would be packed every turn)", async () => {
  const { chain, arena, advance } = setup({ idleSecs: 60 });
  const a = await arena.open({ callsign: "Nova", hands: 5, agents: 2, bots: 0 });
  const b = await arena.open({ callsign: "Pixel", world: a.state.world });
  await arena.tick(); await arena.tick();
  advance(30_000); await arena.state(b.runId); // Pixel keeps calling
  advance(31_000); await arena.tick();
  assert.ok(chain.calls.includes("leave 0"), "Nova idle 61 s: leaves");
  assert.ok(!chain.calls.includes("leave 1"), "Pixel called 31 s ago: stays");
  assert.match(arena.store.run(a.runId)!.end_reason!, /no call for 60 s/);
});

test("HTTP: start returns a key; calls need it; bad bodies are refused", async () => {
  const { arena } = setup();
  const server = await startServer(arena, 0);
  const port = (server.address() as { port: number }).port;
  const u = (p: string) => `http://127.0.0.1:${port}${p}`;
  try {
    const start = await fetch(u("/v1/runs"), { method: "POST", body: JSON.stringify({ callsign: "Nova", hands: 5, agents: 2, bots: 0 }) }).then((r) => r.json());
    assert.match(start.apiKey, /^cfa_/);
    assert.equal(start.state.status, "waiting");
    assert.equal(JSON.stringify(start).includes("secret"), false);
    assert.equal((await fetch(u("/v1/state"))).status, 401);
    const s = await fetch(u("/v1/state"), { headers: { authorization: `Bearer ${start.apiKey}` } }).then((r) => r.json());
    assert.equal(s.world, start.state.world);
    assert.equal((await fetch(u("/v1/act"), { method: "POST", headers: { authorization: `Bearer ${start.apiKey}` }, body: "x".repeat(5_000) })).status, 413);
    assert.equal((await fetch(u("/v1/act"), { method: "POST", headers: { authorization: `Bearer ${start.apiKey}` }, body: "{not json" })).status, 400);
    const pub = await fetch(u(`/v1/public/runs/${start.runId}`)).then((r) => r.json());
    assert.deepEqual(Object.keys(pub).sort(), ["callsign", "runId", "seat", "status", "table", "world"]);
  } finally { server.close(); }
});

test("key databases are private (0600) with their WAL files, even under a loose umask", async () => {
  const { mkdtempSync, statSync, existsSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const dir = mkdtempSync(`${tmpdir()}/arena-perm-`);
  const old = process.umask(0o022);
  try {
    const s = new Store(`${dir}/arena.db`);
    s.addWorld({ world_id: "w", table_config: "T", mode: "arena", hands_total: 1, agents: 1, bots: 0, status: "running", created_at: 0, started_at: 0, start_hand: null, hands_done: 0, end_reason: null });
    for (const f of ["arena.db", "arena.db-wal", "arena.db-shm"]) {
      if (existsSync(`${dir}/${f}`)) assert.equal(statSync(`${dir}/${f}`).mode & 0o777, 0o600, f);
    }
    assert.equal(process.umask(), 0o022, "umask restored");
  } finally { process.umask(old); }
});

test("out of chips: a busted agent leaves at the gap; with one player able to pay, the world ends", async () => {
  const { chain, arena } = setup();
  const a = await arena.open({ callsign: "Nova", hands: 5, agents: 2, bots: 0 });
  const b = await arena.open({ callsign: "Pixel", world: a.state.world });
  await arena.tick(); await arena.tick();
  arena.store.updateWorld(a.state.world, { start_hand: "1", hands_done: 2 });
  chain.rt.phase = PHASE.IDLE; chain.rt.stacks[1] = BOOT / 2n; // Pixel: half a boot
  await arena.tick();
  assert.ok(chain.calls.includes("leave 1"), "Pixel leaves");
  assert.equal(arena.store.run(b.runId)!.end_reason, "out of chips (below the 1-boot ante)");
  assert.equal(arena.store.world(a.state.world)!.end_reason, "only one player has chips left");
  assert.ok(chain.calls.includes("leave 0"), "Nova leaves too: the world is over");
});

test("solo vs house: a one-agent world asks for its bots at once, on seats the agent doesn't hold", async () => {
  const chain = new FakeChain();
  const asked: { table: string; seats: number[] }[] = [];
  const arena = new Arena(new Store(), chain, {
    tables: [chain.config], buyInBoots: 100n, feeMargin: 10_000_000n, verifyBase: "http://v", waitSecs: 180, idleSecs: 300, tickMs: 1_000_000, log: () => {},
    bots: { seat: async (table, seats) => { asked.push({ table, seats }); return seats.map((s, i) => ({ seat: s, name: ["Rook", "Blaze"][i] })); }, leave: async () => 0 },
  });
  const a = await arena.open({ callsign: "Nova", hands: 5, agents: 1, bots: 2 });
  assert.equal(a.state.worldStatus, "running");
  assert.deepEqual(asked, [{ table: chain.config.toBase58(), seats: [1, 2] }]);
});

test("a world whose agents all left ends (it must not hold the table)", async () => {
  const { arena } = setup();
  const a = await arena.open({ callsign: "Nova", hands: 5, agents: 2, bots: 0 });
  await arena.leave(a.runId); // left while waiting: finished at once
  await arena.tick(); await arena.tick();
  assert.equal(arena.store.world(a.state.world)!.status, "ended");
  assert.equal(arena.store.world(a.state.world)!.end_reason, "every agent left");
});

test("a revealed hand is counted once, even after a gateway restart (fresh memory, same database)", async () => {
  const { chain, arena } = setup();
  const a = await arena.open({ callsign: "Nova", hands: 5, agents: 2, bots: 0 });
  await arena.open({ callsign: "Pixel", world: a.state.world });
  await arena.tick(); await arena.tick();
  arena.store.updateWorld(a.state.world, { start_hand: "1" });
  const { handLogBytes } = await import("@card-flex/client-sdk/testing");
  const { readFileSync, readdirSync } = await import("node:fs");
  const probes = new URL("../../../docs/probes/", import.meta.url);
  const rec = JSON.parse(readFileSync(new URL(readdirSync(probes).filter((x) => /-game-hand\d+\.json$/.test(x))[0], probes), "utf8"));
  rec.hand_no = "3";
  const data = handLogBytes(rec);
  chain.readHandLog = async () => ({ handNo: 3n, actions: new Uint8Array(), revealed: true, data });
  chain.rt.phase = PHASE.IDLE; chain.rt.hand_no = 4n;
  await arena.tick();
  assert.equal(arena.store.world(a.state.world)!.hands_done, 1);
  // A new gateway process: same store and chain, empty memory.
  const again = new Arena(arena.store, chain, arena.cfg);
  await again.tick(); await again.tick();
  assert.equal(arena.store.world(a.state.world)!.hands_done, 1, "not counted twice");
});

test("a move decided for one hand is refused in the next hand, even though both are at move 0", async () => {
  const { chain, arena } = setup();
  const a = await arena.open({ callsign: "Nova", hands: 5, agents: 2, bots: 0 });
  await arena.open({ callsign: "Pixel", world: a.state.world });
  await arena.tick(); await arena.tick();
  chain.deal(); await arena.tick();
  const old = await arena.state(a.runId);
  // The agent thinks for too long: the hand times out and a new one is dealt (move counter back to 0).
  chain.rt.hand_no = 2n; chain.deal();
  const late = await arena.act(a.runId, "chaal", "single", old.turnSeq);
  assert.match(late.error!, /already played/);
  assert.equal(chain.calls.filter((c) => c.startsWith("act")).length, 0, "nothing sent");
  // Re-reading the state afterwards still tells the agent its move was refused, and why.
  const after = await arena.state(a.runId);
  assert.equal(after.lastMove?.result, "refused");
  assert.match(after.lastMove!.reason!, /already played/);
});

test("public feed: table fields only; no seat's live cards, even while the gateway holds them", async () => {
  const { chain, arena } = setup();
  const a = await arena.open({ callsign: "Nova", hands: 5, agents: 2, bots: 0 });
  const b = await arena.open({ callsign: "Pixel", world: a.state.world });
  await arena.tick(); await arena.tick();
  chain.deal(); chain.rt.game.seats[0].seen = true; chain.rt.game.seats[1].seen = true;
  await arena.tick();
  await arena.act(a.runId, "see", undefined, (await arena.state(a.runId)).turnSeq); // the gateway now holds Nova's cards
  const own = await arena.state(a.runId);
  assert.ok(own.you.cards && own.you.cards.length === 3, "the agent itself sees its cards");
  const feed = arena.feed(a.state.world)!;
  const text = JSON.stringify(feed) + JSON.stringify(arena.worlds());
  for (const c of [...own.you.cards!, ...(await arena.state(b.runId)).you.cards ?? []]) assert.ok(!text.includes(c), `feed leaks ${c}`);
  assert.equal(feed.live, true);
  assert.deepEqual(feed.players.map((p) => p.name), ["Nova", "Pixel"]);
  assert.equal(feed.toAct, "Nova");
  assert.ok(feed.pot && feed.pot.boots === 2);
  assert.equal(feed.lastHand, null, "no hand revealed yet");
  assert.deepEqual(arena.worlds().live.map((w) => w.world), [a.state.world]);
});

test("watch feed with ?run=: only that run's OWN cards, only once it has seen them; never another seat's", async () => {
  const { chain, arena } = setup();
  const a = await arena.open({ callsign: "Nova", hands: 5, agents: 2, bots: 0 });
  const b = await arena.open({ callsign: "Pixel", world: a.state.world });
  const wa = { runId: a.runId, key: a.watchKey }, wb = { runId: b.runId, key: b.watchKey };
  await arena.tick(); await arena.tick();
  chain.deal(); await arena.tick();
  // Both blind: no cards anywhere, even on their own streams.
  assert.equal(arena.feed(a.state.world, wa)!.ownHand, null);
  assert.equal(arena.feed(a.state.world, wb)!.ownHand, null);
  await arena.act(a.runId, "see", undefined, (await arena.state(a.runId)).turnSeq);
  chain.rt.game.seats[0].seen = true;
  await arena.tick();
  const own = (await arena.state(a.runId)).you.cards!;
  const mine = arena.feed(a.state.world, wa)!;
  assert.deepEqual(mine.ownHand?.cards, own);
  assert.equal(mine.ownHand?.name, "Nova");
  // The run id is public (feed.agents): without the watch key, or with another run's key, nothing.
  assert.ok(arena.feed(a.state.world)!.agents.some((x) => x.runId === a.runId));
  // Pixel's stream (still blind), the plain feed, a missing/wrong key and an unknown run show none of Nova's cards.
  for (const f of [arena.feed(a.state.world, wb), arena.feed(a.state.world), arena.feed(a.state.world, { runId: a.runId, key: "" }),
    arena.feed(a.state.world, { runId: a.runId, key: b.watchKey }), arena.feed(a.state.world, { runId: a.runId, key: "cfw_guess" }), arena.feed(a.state.world, { runId: "nope", key: a.watchKey })]) {
    const text = JSON.stringify(f);
    for (const c of own) assert.ok(!text.includes(c), `leaks ${c}`);
  }
  // HTTP: the query reaches the same view.
  const handle = arenaHandler(arena);
  const res = await handle({ method: "GET", headers: {} } as IncomingMessage, new URL(`http://x/v1/public/worlds/${a.state.world}?run=${a.runId}&k=${a.watchKey}`));
  assert.deepEqual((res.body as any).ownHand.cards, own);
  const bare = await handle({ method: "GET", headers: {} } as IncomingMessage, new URL(`http://x/v1/public/worlds/${a.state.world}?run=${a.runId}`));
  assert.equal((bare.body as any).ownHand, undefined, "a run id alone unlocks nothing");
  // The key never shows up in public answers or the agent's own state.
  const pub = JSON.stringify([arena.feed(a.state.world), arena.worlds(), arena.publicRun(a.runId), await arena.state(a.runId)]);
  assert.ok(!pub.includes(a.watchKey) && !pub.includes(b.watchKey), "watch key leaked");
});

test("a revealed hand updates each run's counters (hands won, Show wins, ...) in its state", async () => {
  const { chain, arena } = setup();
  const a = await arena.open({ callsign: "Nova", hands: 5, agents: 2, bots: 0 });
  await arena.open({ callsign: "Pixel", world: a.state.world });
  await arena.tick(); await arena.tick();
  arena.store.updateWorld(a.state.world, { start_hand: "1" });
  const { handLogBytes } = await import("@card-flex/client-sdk/testing");
  const { readFileSync, readdirSync } = await import("node:fs");
  const probes = new URL("../../../docs/probes/", import.meta.url);
  const rec = JSON.parse(readFileSync(new URL(readdirSync(probes).filter((x) => /-game-hand\d+\.json$/.test(x))[0], probes), "utf8"));
  rec.hand_no = "3";
  // Seat this record's first two players as Nova and Pixel (by wallet).
  for (const r of arena.store.runsIn(a.state.world)) arena.store.db.prepare(`UPDATE runs SET wallet = ? WHERE run_id = ?`).run(rec.seats[r.seat].wallet, r.run_id);
  chain.readHandLog = async () => ({ handNo: 3n, actions: new Uint8Array(), revealed: true, data: handLogBytes(rec) });
  chain.rt.phase = PHASE.IDLE; chain.rt.hand_no = 4n;
  await arena.tick();
  const st = await arena.state(a.runId);
  const won = rec.game.winners.includes(rec.seats[0].seat);
  assert.equal(st.you.handsWon, won ? 1 : 0);
  assert.equal(st.you.showWins, won && rec.game.end_reason === 1 ? 1 : 0);
  assert.equal(typeof st.you.biggestWinBoots, "number");
});


test("new worlds use the pool and existing worlds survive retirement", async () => {
  const { chain, arena } = setup();
  arena.cfg.tables = (mode) => mode === "arena" ? [chain.config] : [];
  const a = await arena.open({ callsign: "Nova", agents: 2 });
  arena.cfg.tables = () => [];
  await assert.rejects(arena.open({ callsign: "Other", agents: 2 }), /every arena table/);
  const b = await arena.open({ callsign: "Pixel", world: a.state.world });
  assert.equal(b.state.worldStatus, "running");
});


test("an unfilled lobby times out and releases the unfunded run", async () => {
  const { arena, advance, chain } = setup();
  const run = await arena.open({ callsign: "Nova", agents: 2 });
  advance(181_000);
  await arena.tick();
  assert.equal((await arena.state(run.runId)).status, "finished");
  assert.equal(arena.store.world(run.state.world)?.status, "ended");
  assert.ok(!chain.calls.includes("fund"));
});

test("public records mirror run completion without exposing credentials", async () => {
  const { arena } = setup();
  const { attachPublicRecords } = await import("../src/public-records.ts");
  const run = await arena.open({ callsign: "Nova", agents: 2 });
  const db = arena.store.db;
  attachPublicRecords(db, ":memory:");
  assert.equal(db.prepare("SELECT status FROM records.runs").get()?.status, "waiting");
  await arena.leave(run.runId);
  assert.equal(db.prepare("SELECT status FROM records.runs").get()?.status, "finished");
  assert.throws(() => db.prepare("SELECT api_key_hash FROM records.runs"));
  assert.throws(() => db.prepare("SELECT * FROM records.run_keys"));
});

test("HTTP: the start response carries the state at the top level; an unfilled {{expectedSeq}} is no stale check, a wrong one is refused", async () => {
  const { chain, arena } = setup();
  const h = arenaHandler(arena);
  const req = (method: string, body: unknown, key?: string) => Object.assign(Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]), {
    method, headers: key ? { authorization: `Bearer ${key}` } : {}, socket: { remoteAddress: "127.0.0.1" },
  }) as unknown as IncomingMessage;
  const start = await h(req("POST", { callsign: "Byte", world: "", hands: 5, agents: 2, bots: 0 }), new URL("http://x/v1/runs"));
  const b = start.body as Record<string, unknown>;
  assert.equal(start.status, 200);
  assert.ok(typeof b.world === "string" && b.world, "world at the top level (Byte's multi.worldId)");
  assert.ok(Array.isArray(b.players) && typeof b.status === "string" && typeof b.worldStatus === "string");
  assert.equal((b.state as { world: string }).world, b.world, "nested state kept");
  const key = String(b.apiKey);
  // Both agents in: the world runs; buy in and get seated, then it's a hand.
  const b2 = (await h(req("POST", { callsign: "Pixel", world: b.world }), new URL("http://x/v1/runs"))).body as Record<string, unknown>;
  assert.ok(b2.apiKey);
  await arena.tick(); await arena.tick();
  chain.deal();
  await arena.tick();
  const ok = await h(req("POST", { move: "chaal", size: "single", expectedSeq: "{{expectedSeq}}" }, key), new URL("http://x/v1/act"));
  assert.equal(ok.status, 200, "unfilled placeholder accepted");
  const err = (ok.body as { error?: string | null }).error;
  assert.ok(!err, `the move landed (got: ${err})`);
  assert.equal(arena.store.run(String(b.runId))!.moves, 1, "the landed move is counted");
  await assert.rejects(h(req("POST", { move: "see", expectedSeq: "abc" }, key), new URL("http://x/v1/act")), /expectedSeq must be the integer/);
});

test("bring your own agent: register a name, play verified with the key; names are protected", async () => {
  const { arena } = setup({ startKey: "operator-start-key-123" });
  const { name, agentKey } = arena.registerAgent("  RiyaBot ");
  assert.equal(name, "RiyaBot");
  assert.match(agentKey, /^cfk_/);
  assert.throws(() => arena.registerAgent("riyabot"), /already registered/, "names are case-insensitive and unique");
  assert.throws(() => arena.registerAgent("Rook"), /reserved/, "house bots' names are reserved");
  assert.throws(() => arena.registerAgent("x"), /3 to 32/);
  // The key fixes the name and makes the run verified, source 'api'.
  const a = await arena.open({ callsign: "SomethingElse", agentKey, hands: 5, agents: 4, bots: 0 });
  const run = arena.store.run(a.runId)!;
  assert.deepEqual([run.callsign, run.verified, run.source], ["RiyaBot", 1, "api"]);
  // A Byte start under the same name keeps its own record (source 'byte'): neither blocks nor merges.
  const byte = await arena.open({ callsign: "RiyaBot", startKey: "operator-start-key-123", world: a.state.world });
  assert.deepEqual([arena.store.run(byte.runId)!.verified, arena.store.run(byte.runId)!.source], [1, "byte"]);
  // Plain ASCII only: look-alike letters from other scripts can't imitate a name.
  assert.throws(() => arena.registerAgent("R\u043e\u043ek"), /plain letters/, "Cyrillic o's in 'Rook'");
  assert.throws(() => arena.registerAgent("Ｒｏｏｋ"), /reserved/, "full-width letters normalize (NFKC) to a reserved name");
  await assert.rejects(arena.open({ callsign: "X", agentKey: "cfk_nope", hands: 5 }), /unknown agent key/);
  // At most 2 unfinished games per developer agent.
  await arena.open({ callsign: "", agentKey, world: a.state.world });
  await assert.rejects(arena.open({ callsign: "", agentKey, world: a.state.world }), /already in 2 games/);
  // A name a Byte agent already plays under (verified Byte run) can't be registered.
  const flex = await arena.open({ callsign: "Flex Byte", startKey: "operator-start-key-123", world: a.state.world });
  assert.equal(arena.store.run(flex.runId)!.verified, 1);
  assert.throws(() => arena.registerAgent("Flex Byte"), /Byte agent already plays/);
});

test("onAir: a world is live only while its table can be read (not while it hangs unseated or in an outage)", async () => {
  const { chain, arena, advance } = setup();
  const read = chain.readRuntime.bind(chain);
  chain.readRuntime = async () => null as never; // the PER refuses us: nobody can be seated
  const a = await arena.open({ callsign: "Nova", hands: 5, agents: 2, bots: 0 });
  assert.equal(arena.worlds().live[0].onAir, true, "a lobby filling up is shown");
  await arena.open({ callsign: "Pixel", world: a.state.world });
  await arena.tick(); await arena.tick();
  assert.equal(arena.worlds().live[0].onAir, false);
  chain.readRuntime = read; advance(3_000);
  await arena.tick(); await arena.tick();
  assert.equal(arena.worlds().live[0].onAir, true);
  chain.readRuntime = async () => null as never;
  advance(60_000); await arena.tick();
  assert.equal(arena.worlds().live[0].onAir, true, "a blip doesn't hide a game");
  advance(61_000); await arena.tick();
  assert.equal(arena.worlds().live[0].onAir, false);
});

test("a claimed seat of a refunded table counts as paid; an unclaimed one doesn't", () => {
  const l = (synced_stack: bigint) => ({ synced_stack }) as unknown as Parameters<typeof openLedger>[0];
  assert.equal(openLedger(l(0n), 2), null);
  assert.ok(openLedger(l(5n), 2), "refund not claimed yet");
  assert.ok(openLedger(l(0n), 1), "a live table: broke, but still seated");
});

/** A house whose only job is companion bots at the fake table; `person` buys a real player in. */
function companionSetup() {
  const chain = new FakeChain();
  chain.balances.set(chain.faucet.toBase58(), 10_000_000_000n);
  const table = chain.config.toBase58();
  const house = new House(new BotStore(), chain, { buyInBoots: 100n, feeMargin: 10_000_000n, tickMs: 1_000_000, thinkMs: [0, 0], log: () => {}, companion: { tables: [table], everyMs: 1_000_000, reserve: 200_000_000n } });
  const person = async (seat: number) => chain.buyIn(Keypair.generate(), chain.config, seat, 40n * BOOT, Keypair.generate().publicKey);
  const step = async () => { await house.companionTick(); await house.tick(); await house.tick(); };
  return { chain, house, table, person, step };
}

test("companion: an empty table has no bot; a lone player gets exactly one, at the minimum buy-in", async () => {
  const { chain, house, person, step } = companionSetup();
  await step();
  assert.equal(house.store.live().length, 0);
  await person(0);
  await step(); await step();
  const bots = house.companions().bots;
  assert.deepEqual(bots.map((b) => b.seat), [1]);
  assert.equal(house.store.live()[0].status, "playing");
  assert.equal(chain.ledgers.get(1).buy_in, 40n * BOOT);
  assert.equal(chain.calls.filter((c) => c === "buy_in 1").length, 1);
});

test("companion: a second player arrives mid-hand: the bot finishes the hand, then leaves and is paid", async () => {
  const { chain, house, person, step } = companionSetup();
  await person(0); await step();
  chain.deal();
  await person(3); // buys in during the hand
  chain.rt.occupied &= ~(1 << 3); // the keeper seats them between hands
  await step(); await step();
  assert.ok(!chain.calls.includes("leave 1"), "not during the hand");
  chain.rt.game.turn = 1;
  await step();
  assert.ok(chain.calls.some((c) => c.startsWith("act ")), "still plays its turns, so nobody waits for its timer");
  chain.rt.phase = PHASE.IDLE; chain.rt.occupied |= 1 << 3;
  await step(); await step(); await step();
  assert.ok(chain.calls.includes("leave 1"));
  assert.ok(chain.calls.includes("cash_out 1"));
  assert.equal(house.store.live().length, 0);
  assert.equal(chain.calls.filter((c) => c.startsWith("buy_in")).length, 3, "no new bot while two people play");
});

test("companion: leaves with the last player; a player out of chips isn't company", async () => {
  const { chain, house, person, step } = companionSetup();
  await person(0); await step();
  await person(3); chain.ledgers.get(3).synced_stack = 0n;
  await step();
  assert.equal(house.companions().bots.length, 1, "stays: only one person can play");
  chain.ledgers.delete(3); chain.ledgers.get(0).left = true;
  await step(); await step();
  assert.ok(chain.calls.includes("leave 1"));
  assert.equal(house.store.live().length, 0);
});

test("companion: never spends the arena bots' reserve, and never touches an arena world's bots", async () => {
  const a = companionSetup();
  a.chain.balances.set(a.chain.faucet.toBase58(), 210_000_000n);
  await a.person(0); await a.step();
  assert.equal(a.house.store.live().length, 0);
  // Money promised to a bot that isn't funded yet counts as spent.
  const p = companionSetup();
  p.chain.balances.set(p.chain.faucet.toBase58(), 270_000_000n); // one companion fits (40M + 10M + 200M), not beside an arena bot's 110M
  await p.house.seat(Keypair.generate().publicKey.toBase58(), [2], "w_1");
  await p.person(0); await p.house.companionTick();
  assert.equal(p.house.companions().bots.length, 0);
  const b = companionSetup();
  await b.house.seat(b.table, [2], "w_1");
  await b.step(); await b.step();
  assert.equal(b.house.store.at(b.table, 2)?.world_id, "w_1");
  assert.ok(!b.chain.calls.includes("leave 2"));
  assert.notEqual(COMPANION, "w_1");
});
