// The arena: worlds, runs and one worker per run (ADR 0008).
//
// A run is one Byte agent holding one seat. The gateway is the trusted
// custodian of that seat: it holds the run's Devnet wallet and session key
// (in the store, never in a response or a log line), buys in, submits the
// seat's salt each hand, reads ONLY that seat's hand, and signs the moves the
// agent picks. The keeper (one, unchanged) drives everything else.
//
// A world is one stretch of play on one arena table inside one free-commit
// session (ADR 0007): `hands_total` revealed hands, then every seat of the
// world leaves and is paid. A session that ends first ends the world early.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { Keypair, PublicKey, type Connection } from "@solana/web3.js";
import { PHASE, dealPositions, handRecordFromHandLog, idl, sessionCommits, SESSION_HAND_COMMITS, type TableRuntime } from "@card-flex/client-sdk";
import { Store, newApiKey, newId, newWatchKey, type Mode, type RunRow, type WorldRow } from "./store.ts";
import type { Chain, HandLogView } from "./chain.ts";
import { MOVES, addHand, boots, buildFeed, parseStats, buildState, cardName, handRankName, planMove, turnSeqOf, type AgentState, type Feed, type LastHand, type Move, type SeatInfo, type Size } from "./view.ts";

export type Companions = { tables: string[]; bots: { table: string; seat: number; wallet: string; name: string }[] };

export interface Bots {
  /** Seats house bots (their own keys, their own process) on these seats; returns their names. */
  seat(table: string, seats: number[], worldId: string): Promise<{ seat: number; name: string; wallet?: string }[]>;
  /** Makes those bots leave (they are paid like anyone). */
  leave(table: string, world: string): Promise<number>;
}

export type ArenaConfig = {
  tables: PublicKey[] | ((mode: Mode) => PublicKey[]);
  buyInBoots: bigint;
  /**
   * Operator start key (ARENA_START_KEY). A run started with it is `verified`:
   * only verified runs count in public agent records, so nobody can play
   * under an agent's callsign and change its record. Unset = no run is verified.
   */
  startKey?: string;
  /** With a start key: only these callsigns can be verified (ARENA_VERIFIED_CALLSIGNS). Unset = any callsign. */
  verifiedCallsigns?: string[];
  /** Lamports a run wallet gets on top of the buy-in (fees + ledger rent, returned at cash-out). */
  feeMargin: bigint;
  /** Base of the public verify page: `${verifyBase}/<table>/<hand>`. */
  verifyBase: string;
  /** An arena world waits this long for its agents, then starts with whoever is in (or ends). */
  waitSecs: number;
  /** A run nobody called for this long leaves its seat (the agent stopped; the clock would pack it every turn). */
  idleSecs: number;
  /** Idle limit for a run whose agent never called after start (default 90 s). */
  startIdleSecs?: number;
  tickMs: number;
  /** Same value as the keeper's RECYCLE_EMPTY_AT: tables past it are about to be recycled, so no new world there. */
  recycleEmptyAt?: number;
  bots?: Bots;
  now?: () => number;
  log?: (m: string) => void;
};

/** Constant-time check of a run's start key against the operator's. */
function startKeyMatches(expected: string | undefined, given: string | undefined) {
  if (!expected || !given) return false;
  const a = createHash("sha256").update(expected).digest(), b = createHash("sha256").update(given).digest();
  return timingSafeEqual(a, b);
}

export type StartParams = { callsign: string; startKey?: string; agentKey?: string; world?: string; hands?: number; agents?: number; bots?: number; mode?: Mode };
export class ArenaError extends Error {
  readonly status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

type TableState = {
  rt: TableRuntime | null; live: boolean; version: number; log: HandLogView | null;
  lastHand: LastHand | null; revealed: Set<string>; readAt: number; /** last read of the LIVE table (ms) */ liveAt?: number; waiters: Set<() => void>;
};
type LastMove = { move: string; result: "applied" | "refused"; reason?: string; at: number };
type RunCache = { lastMove?: LastMove; conn?: Connection; keys?: { wallet: Keypair; session: Keypair }; cards: { handNo: bigint; cards: number[] } | null; saltFor: bigint | null; lastCall: number; called?: boolean; busy: boolean; leaveSentAt: number; cashOutAt: number; fundedAt: number; dealtIn: Set<string> };

const bit = (m: number, s: number) => ((m >> s) & 1) === 1;
const CALLSIGN = /^[\p{L}\p{N} ._'\-]{1,32}$/u;
/** Names a developer can't register: the house bots and words that would mislead. */
const RESERVED = ["Rook", "Blaze", "Ghost", "Mira", "Ox", "House", "Bot", "Byte", "Card Flex", "Admin", "unverified agent"];
/** Developer agent names: plain ASCII (letters, digits, space . _ ' -), 3-32 characters. */
const DEV_NAME = /^[A-Za-z0-9 ._'\-]{3,32}$/;
/** Unfinished games per developer agent at once. */
const MAX_OPEN_API_RUNS = 2;
const ERRORS = new Map<number, string>(((idl as unknown as { errors?: { code: number; name: string; msg?: string }[] }).errors ?? []).map((e) => [e.code, e.msg ?? e.name]));

/** A failed transaction in words (program error message from the IDL), never a raw dump. */
export function errorWords(e: unknown): string {
  const s = String((e as Error)?.message ?? e);
  const m = /"Custom":(\d+)/.exec(s);
  if (m && ERRORS.has(Number(m[1]))) return ERRORS.get(Number(m[1]))!;
  return "chain or service request failed";
}

/** A world whose table hasn't been readable for this long isn't shown as live. */
const ON_AIR_MS = 120_000;

export class Arena {
  private readonly tables = new Map<string, TableState>();
  private readonly cache = new Map<string, RunCache>();
  private timer: NodeJS.Timeout | null = null;
  private ticking = false;
  private startLock: Promise<unknown> = Promise.resolve();
  private readonly now: () => number;
  private readonly log: (m: string) => void;

  readonly store: Store;
  readonly chain: Chain;
  readonly cfg: ArenaConfig;
  constructor(store: Store, chain: Chain, cfg: ArenaConfig) {
    this.store = store; this.chain = chain; this.cfg = cfg;
    this.now = cfg.now ?? Date.now;
    this.log = cfg.log ?? ((m) => console.log(`${new Date().toISOString()} ${m}`));
  }

  start() {
    if (this.timer) return;
    this.timer = setInterval(() => void this.tick(), this.cfg.tickMs);
  }
  stop() { if (this.timer) clearInterval(this.timer); this.timer = null; }

  // ---------------- API: start a run ----------------

  /** One call opens a run: creates or joins a world, reserves a seat, returns the key (Byte `start`). */
  async open(p: StartParams): Promise<{ runId: string; apiKey: string; watchKey: string; state: AgentState }> {
    const release = this.startLock;
    let done!: () => void;
    this.startLock = new Promise<void>((r) => (done = r));
    await release;
    try { return await this.openLocked(p); } finally { done(); }
  }

  /**
   * CF-104 bring your own agent: a developer registers a name and gets an
   * agent key (shown once; only its hash is stored). The name is theirs:
   * runs started with the key are verified under it, and nobody else (not a
   * Byte start either) gets a verified record under that name.
   */
  registerAgent(nameIn: string): { name: string; agentKey: string } {
    // Plain ASCII only (NFKC first): look-alike letters from other scripts
    // can't imitate a reserved or existing name.
    const name = String(nameIn ?? "").normalize("NFKC").trim().replace(/\s+/g, " ");
    if (!DEV_NAME.test(name)) throw new ArenaError(400, "name must be 3 to 32 plain letters (a-z), digits, spaces or . _ ' -");
    const reserved = [...RESERVED, ...(this.cfg.verifiedCallsigns ?? [])];
    if (reserved.some((r) => r.toLowerCase() === name.toLowerCase())) throw new ArenaError(409, "that name is reserved");
    if (this.store.agentByName(name)) throw new ArenaError(409, "that name is already registered");
    if (this.store.isByteName(name)) throw new ArenaError(409, "a Byte agent already plays under that name");
    const agentKey = `cfk_${randomBytes(24).toString("base64url")}`;
    this.store.addAgentKey(name, agentKey);
    this.log(`agent key registered for ${name}`);
    return { name, agentKey };
  }

  private async openLocked(p: StartParams) {
    // A developer's own agent: its key fixes the name, the run is verified as 'api'.
    const dev = p.agentKey ? this.store.agentByKey(String(p.agentKey)) : undefined;
    if (p.agentKey && !dev) throw new ArenaError(401, "unknown agent key (register at /arena/developers)");
    if (dev && this.store.openApiRuns(dev.name) >= MAX_OPEN_API_RUNS) throw new ArenaError(429, `${dev.name} is already in ${MAX_OPEN_API_RUNS} games: finish one first`);
    const callsign = dev ? dev.name : String(p.callsign ?? "").trim();
    if (!CALLSIGN.test(callsign)) throw new ArenaError(400, "callsign must be 1 to 32 letters, digits, spaces or . _ ' -");
    const worldId = String(p.world ?? "").trim();
    let world = worldId ? this.store.world(worldId) : undefined;
    if (worldId && !world) throw new ArenaError(404, `no world ${worldId}`);
    if (world && (world.status === "ending" || world.status === "ended")) throw new ArenaError(409, `world ${worldId} is over`);
    if (world && p.mode && p.mode !== world.mode) throw new ArenaError(409, "world belongs to another game mode");
    let created = false;
    if (!world) { world = await this.createWorld(p); created = true; }
    const config = new PublicKey(world.table_config);
    const t = await this.chain.readTable(config);
    if (!t || !t.live || !t.committed) throw new ArenaError(503, "the arena table isn't live right now");
    const inWorld = this.store.runsIn(world.world_id).filter((r) => r.status !== "finished");
    if (world.status === "waiting" && inWorld.length >= world.agents) throw new ArenaError(409, `world ${world.world_id} is full`);
    const ts = this.tables.get(world.table_config);
    const occupied = (ts?.rt ?? t.committed).occupied | t.cfg.seated;
    const taken = new Set(inWorld.map((r) => r.seat));
    const free = [0, 1, 2, 3, 4, 5].filter((s) => s < t.cfg.max_seats && !bit(occupied, s) && !taken.has(s));
    if (free.length === 0) throw new ArenaError(409, "no free seat at this table");
    const seat = free[0];
    const wallet = Keypair.generate(), session = Keypair.generate();
    const boot = t.committed.boot;
    const run: RunRow = {
      run_id: newId("run"), callsign, world_id: world.world_id, seat, wallet: wallet.publicKey.toBase58(), session: session.publicKey.toBase58(),
      status: world.status === "waiting" ? "waiting" : "seating", deposit: String(this.cfg.buyInBoots * boot), boot: String(boot),
      created_at: this.now(), started_hand: null, hands_played: 0, final_stack: null, paid: null, placed: null, end_reason: null, ended_at: null, last_error: null,
      // Verified: a developer's agent with its key, or a Byte start (start key).
      // Records are kept per source (byte / api), so a developer's name can't
      // block, take over or merge with a Byte agent's record.
      verified: dev ? 1 : startKeyMatches(this.cfg.startKey, p.startKey)
        && (!this.cfg.verifiedCallsigns || this.cfg.verifiedCallsigns.includes(callsign)) ? 1 : 0,
      source: dev ? "api" : "byte",
    };
    const apiKey = newApiKey();
    const watchKey = newWatchKey();
    this.store.addRun(run, apiKey, wallet.secretKey, session.secretKey, watchKey);
    this.cacheOf(run.run_id).keys = { wallet, session };
    this.log(`run ${run.run_id} ${callsign} → world ${world.world_id} seat ${seat} (${run.status})`);
    if (world.status === "waiting" && inWorld.length + 1 >= world.agents) await this.beginWorld(world);
    // A world that starts at once (one agent) asks for its bots now.
    else if (created && world.status === "running") await this.seatBots(world);
    return { runId: run.run_id, apiKey, watchKey, state: this.stateOf(this.store.run(run.run_id)!) };
  }

  private async createWorld(p: StartParams): Promise<WorldRow> {
    const mode: Mode = "arena";
    const int = (v: unknown, lo: number, hi: number, def: number) => { const n = v === undefined || v === null || v === "" ? def : Number(v); return Number.isInteger(n) ? Math.min(hi, Math.max(lo, n)) : def; };
    const hands = int(p.hands, 1, 20, 10);
    const agents = int(p.agents, 1, 6, 1);
    const bots = int(p.bots, 0, 6 - agents, agents === 1 ? 2 : 0);
    if (agents + bots < 2) throw new ArenaError(400, "a world needs at least 2 players: more agents or some bots");
    const candidates = typeof this.cfg.tables === "function" ? this.cfg.tables(mode) : this.cfg.tables;
    for (const config of candidates) {
      const key = config.toBase58();
      if (this.store.openWorldOn(key)) continue;
      const t = await this.chain.readTable(config).catch(() => null);
      if (!t || !t.live || !t.committed || t.cfg.seated !== 0 || t.committed.occupied !== 0) continue;
      const used = Number(sessionCommits(t.committed));
      const left = SESSION_HAND_COMMITS - used;
      if (left < 2) continue; // the keeper recycles it soon (ADR 0007)
      if (this.cfg.recycleEmptyAt !== undefined && used >= this.cfg.recycleEmptyAt) continue; // ...or right now (empty-table recycle)
      if (hands > left || agents + bots > t.cfg.max_seats) continue;
      const w: WorldRow = {
        world_id: newId("w"), table_config: key, mode, hands_total: hands, agents, bots,
        status: agents > 1 ? "waiting" : "running", created_at: this.now(),
        started_at: null, start_hand: null, hands_done: 0, end_reason: null,
      };
      this.store.addWorld(w);
      this.log(`world ${w.world_id} on ${key.slice(0, 8)}… (${mode}, ${hands} hands, ${agents} agents, ${bots} bots, ${w.status})`);
      if (w.status === "running") w.started_at = this.now();
      if (w.status === "running") this.store.updateWorld(w.world_id, { started_at: w.started_at });
      return w;
    }
    throw new ArenaError(503, "every arena table is busy right now: try again in a minute");
  }

  /** The world has its agents (or waited long enough): everyone sits down, bots fill their seats. */
  private async beginWorld(w: WorldRow) {
    this.store.updateWorld(w.world_id, { status: "running", started_at: this.now() });
    for (const r of this.store.runsIn(w.world_id)) if (r.status === "waiting") this.store.updateRun(r.run_id, { status: "seating" });
    await this.seatBots(this.store.world(w.world_id)!);
  }

  private async seatBots(w: WorldRow) {
    if (!this.cfg.bots || w.bots <= 0) return;
    const config = new PublicKey(w.table_config);
    const t = await this.chain.readTable(config);
    if (!t) return;
    const taken = new Set(this.store.runsIn(w.world_id).map((r) => r.seat));
    const occupied = (this.tables.get(w.table_config)?.rt?.occupied ?? 0) | t.cfg.seated;
    const seats = [0, 1, 2, 3, 4, 5].filter((s) => s < t.cfg.max_seats && !bit(occupied, s) && !taken.has(s)).slice(0, w.bots);
    try {
      const got = await this.cfg.bots.seat(w.table_config, seats, w.world_id);
      // Names on stream: a pending row per bot, made real (its seat epoch) once it sits down.
      for (const b of got) if (b.wallet) this.store.addBotWallet(b.wallet, b.name);
      for (const b of got) this.store.putSeat({ table_config: w.table_config, seat: b.seat, epoch: -1, kind: "bot", name: b.name, run_id: null, world_id: w.world_id, from_hand: "0", to_hand: null });
      this.log(`world ${w.world_id}: bots ${got.map((b) => `${b.name}@${b.seat}`).join(", ")}`);
    } catch (e) { this.log(`world ${w.world_id}: bots unavailable (${errorWords(e)})`); }
  }

  // ---------------- API: state, act, leave ----------------

  /** The run's state now; with `waitMs`, waits (up to it) while it isn't the agent's turn and nothing changes. */
  async state(runId: string, waitMs = 0): Promise<AgentState> {
    const run = this.mustRun(runId);
    this.touch(runId);
    let s = this.stateOf(run);
    if (waitMs <= 0 || s.yourTurn || s.status === "finished") return s;
    const ts = this.tables.get(this.store.world(run.world_id)!.table_config);
    const before = s;
    const until = this.now() + waitMs;
    while (this.now() < until) {
      await new Promise<void>((resolve) => {
        const wake = () => { clearTimeout(t); ts?.waiters.delete(wake); resolve(); };
        const t = setTimeout(wake, Math.min(1_000, Math.max(0, until - this.now())));
        ts?.waiters.add(wake);
      });
      s = this.stateOf(this.mustRun(runId));
      // Byte re-reads state after every wait. While another player acts, wake
      // the agent for its decision or a reveal instead of each opponent's bet.
      if (s.yourTurn || s.status !== before.status || s.worldStatus !== before.worldStatus ||
          s.lastHand?.hand !== before.lastHand?.hand || s.players.length !== before.players.length) break;
    }
    return s;
  }

  /** Sends one move for the agent (Byte action). Stale `expectedSeq` = refused in words, never applied twice. */
  async act(runId: string, move: string, size?: string, expectedSeq?: number): Promise<AgentState> {
    const s = await this.actInner(runId, move, size, expectedSeq);
    // Kept in every state until the next move: an agent that re-reads the state
    // after acting (as Byte does) still learns that, and why, a move was refused.
    const lm: LastMove = { move: size && move === "chaal" ? `chaal ${size}` : move, result: s.error ? "refused" : "applied", ...(s.error ? { reason: s.error } : {}), at: this.now() };
    this.cacheOf(runId).lastMove = lm;
    // Refusals are logged (move + reason, never cards) so a stalled agent can be diagnosed.
    if (s.error) this.log(`run ${runId} ${lm.move.slice(0, 40)} refused: ${s.error.slice(0, 160)}`);
    return { ...s, lastMove: { move: lm.move, result: lm.result, ...(lm.reason ? { reason: lm.reason } : {}) } };
  }

  private async actInner(runId: string, move: string, size?: string, expectedSeq?: number): Promise<AgentState> {
    const run = this.mustRun(runId);
    this.touch(runId);
    if (!MOVES.includes(move as Move)) return this.stateOf(run, `unknown move "${move}": use one of ${MOVES.join(", ")}`);
    if (run.status !== "playing") return this.stateOf(run, `you can't move now (you are ${run.status})`);
    const c = this.cacheOf(runId);
    if (c.busy) return this.stateOf(run, "your previous move is still being sent: read the state again");
    // Taken before any await: two calls at once can't both get past here.
    c.busy = true;
    try {
      const world = this.store.world(run.world_id)!;
      const config = new PublicKey(world.table_config);
      const ts = this.tables.get(world.table_config);
      if (!ts?.live) return this.stateOf(run, "the table isn't readable right now: wait and read the state again");
      const conn = await this.connOf(runId);
      // Decide against the table as it is NOW (not the last tick's copy).
      const fresh0 = await this.chain.readRuntime(conn, config).catch(() => null);
      if (fresh0) this.setTable(world.table_config, fresh0, true);
      const rt = fresh0;
      if (!rt) return this.stateOf(run, "the table isn't readable right now: wait and read the state again");
      // No expectedSeq (a human on Byte's button pad has none): the move is for
      // the turn as it is now. With one, a stale turn is refused.
      if (expectedSeq !== undefined && expectedSeq !== turnSeqOf(rt)) {
        return this.stateOf(run, `that turn was already played (turnSeq is now ${turnSeqOf(rt)}): read the state and decide again`);
      }
      const sz: Size = size === "double" ? "double" : "single";
      const plan = planMove(rt, run.seat, move as Move, sz);
      if ("error" in plan) return this.stateOf(run, plan.error);
      const keys = this.keysOf(runId);
      try {
        await this.chain.act(conn, keys.session, config, plan.action, plan.amount, rt.action_seq, rt.game.order.slice(0, rt.game.n));
      } catch (e) {
        return this.stateOf(this.mustRun(runId), `the move was refused: ${errorWords(e)}`);
      }
      // Wait until the move shows (a few hundred ms in PER), so the answer is current.
      const before = rt.action_seq;
      for (let i = 0; i < 20; i++) {
        const fresh = await this.chain.readRuntime(conn, config).catch(() => null);
        if (fresh) this.setTable(world.table_config, fresh, true);
        if (fresh && (fresh.action_seq !== before || fresh.hand_no !== rt.hand_no || (move === "see" && fresh.game.seats[run.seat]?.seen))) break;
        await new Promise((r) => setTimeout(r, 150));
      }
      if (move === "see") await this.readCards(this.mustRun(runId)).catch(() => {});
      this.log(`run ${runId} ${plan.label}`);
      // Moves that landed: records count only runs whose agent actually played.
      this.store.updateRun(runId, { moves: (this.mustRun(runId).moves ?? 0) + 1 });
      return this.stateOf(this.mustRun(runId));
    } finally { c.busy = false; }
  }

  /** Leaves the table (Byte terminal action). Safe to repeat; the run ends once the seat is paid. */
  async leave(runId: string): Promise<AgentState> {
    const run = this.mustRun(runId);
    this.touch(runId);
    if (run.status === "finished" || run.status === "paying" || run.status === "leaving") return this.stateOf(run);
    this.store.updateRun(runId, { end_reason: "left" });
    if (run.status === "playing") await this.sendLeave(this.mustRun(runId)).catch((e) => this.store.updateRun(runId, { last_error: errorWords(e) }));
    else if (run.status === "waiting") await this.finish(this.mustRun(runId), "left before the world started");
    return this.stateOf(this.mustRun(runId));
  }

  // ---------------- public reads (spectator feed, A5) ----------------

  publicRun(runId: string) {
    const r = this.store.run(runId);
    if (!r) return null;
    return { runId: r.run_id, callsign: r.callsign, world: r.world_id, seat: r.seat, status: r.status, table: this.store.world(r.world_id)?.table_config ?? null };
  }

  /**
   * ADR 0008 amendment (2026-12-19): a run's OWN cards, for its own watch
   * page (Byte's stream of that agent), and only once the agent has looked at
   * them in the live hand: exactly what the agent itself sees and narrates.
   * Never another seat's cards; a blind agent shows none. Needs the run's
   * secret watch key (only in Byte's stream URL): run ids are public in the
   * feed, so an id alone must never unlock a seat's cards.
   */
  ownHand(worldId: string, runId: string, watchKey: string): { name: string; cards: string[]; handRank: string | null; beatsPercent: number | null } | null {
    const r = this.store.run(runId);
    if (!r || r.world_id !== worldId || r.status !== "playing" || !this.store.watchKeyMatches(runId, watchKey)) return null;
    const you = this.stateOf(r).you;
    return you.cards ? { name: r.callsign, cards: you.cards, handRank: you.handRank, beatsPercent: you.beatsPercent } : null;
  }

  /** CF-097: the public live feed of one world (no cards but revealed ones; with `runId`, that run's own seen cards). */
  feed(worldId: string, watch?: { runId: string; key: string }): (Feed & { ownHand?: ReturnType<Arena["ownHand"]> }) | null {
    const world = this.store.world(worldId);
    if (!world) return null;
    const ts = this.tables.get(world.table_config);
    // A world that is over shows its final table, not a later world's.
    const current = this.store.openWorldOn(world.table_config)?.world_id === world.world_id;
    const rt = current && ts?.live ? ts.rt : null;
    const runs = this.store.runsIn(worldId);
    const f = buildFeed({
      world, rt, live: !!rt, now: this.now(),
      seatInfo: (s) => (rt ? this.seatInfo(world.table_config, rt, s) : { name: `seat ${s}`, kind: "human" }),
      log: current ? ts?.log ?? null : null,
      lastHand: ts?.lastHand && world.start_hand !== null && ts.lastHand.hand >= Number(world.start_hand) && (world.status !== "ended" || ts.lastHand.hand === Number(world.last_hand)) ? ts.lastHand : null,
      results: runs.filter((r) => r.status === "finished").map((r) => ({ name: r.callsign, placed: r.placed, netBoots: boots(BigInt(r.final_stack ?? r.deposit) - BigInt(r.deposit), BigInt(r.boot)), endReason: r.end_reason })),
      agents: runs.map((r) => ({ name: r.callsign, runId: r.run_id, seat: r.seat, status: r.status })),
      hands: world.start_hand === null ? null : { from: String(world.start_hand), to: world.last_hand ?? null },
    });
    return watch ? { ...f, ownHand: rt ? this.ownHand(worldId, watch.runId, watch.key) : null } : f;
  }

  /** CF-097: live and recent worlds (the arena hub). */
  worlds(limit = 20) {
    const live = this.store.liveWorlds();
    const recent = this.store.recentWorlds(limit).filter((w) => w.status === "ended");
    const row = (w: WorldRow) => {
      const runs = this.store.runsIn(w.world_id);
      const ts = this.tables.get(w.table_config);
      const open = w.status !== "ended";
      const humans = open && ts?.rt ? [0, 1, 2, 3, 4, 5].filter((s) => bit(ts.rt!.occupied, s) && this.seatInfo(w.table_config, ts.rt!, s).kind === "human").length : 0;
      const seatsFree = open && ts?.rt ? [0, 1, 2, 3, 4, 5].filter((s) => !bit(ts.rt!.occupied, s)).length : 0;
      return {
        world: w.world_id, table: w.table_config, mode: w.mode, status: w.status, hand: w.hands_done, handsTotal: w.hands_total,
        agents: runs.map((r) => ({ name: r.callsign, runId: r.run_id, status: r.status, placed: r.placed, moves: r.moves ?? 0, verified: r.verified === 1 })), humans, seatsFree,
        createdAt: w.created_at, endReason: w.end_reason,
        // Really going on: filling up, or its live table was read lately. False for a game
        // nobody could be seated in (2026-12-31: one sat on the hub as LIVE during a PER ban).
        onAir: w.status === "waiting" || (open && this.now() - (ts?.liveAt ?? -Infinity) < ON_AIR_MS),
        // A game worth listing: an agent started with the operator key that actually played.
        real: runs.some((r) => r.verified === 1 && (r.moves ?? 0) > 0),
        hands: w.start_hand === null ? null : { from: String(w.start_hand), to: w.last_hand ?? null },
      };
    };
    return { live: live.map(row), recent: recent.map(row) };
  }

  // ---------------- the loop ----------------

  async tick() {
    if (this.ticking) return;
    this.ticking = true;
    try {
      for (const w of this.store.liveWorlds()) {
        try { await this.tickWorld(w); } catch (e) { this.log(`world ${w.world_id}: ${errorWords(e)}`); }
      }
    } finally { this.ticking = false; }
  }

  private async tickWorld(w: WorldRow) {
    const runs = this.store.runsIn(w.world_id);
    await this.refreshTable(w, runs);
    w = this.store.world(w.world_id)!;
    const ts = this.tables.get(w.table_config);
    const rt = ts?.live ? ts.rt : null;
    if (w.status === "waiting" && this.now() - w.created_at > this.cfg.waitSecs * 1000) {
      const joined = runs.filter((r) => r.status === "waiting").length;
      if (joined + w.bots >= 2) {
        this.log(`world ${w.world_id}: waited ${this.cfg.waitSecs} s, starting with ${joined} agent(s)`);
        this.store.updateWorld(w.world_id, { agents: joined });
        await this.beginWorld(this.store.world(w.world_id)!);
      } else {
        this.store.updateWorld(w.world_id, { status: "ending", end_reason: "nobody else joined" });
      }
      w = this.store.world(w.world_id)!;
    }
    if (rt) {
      for (let s = 0; s < 6; s++) {
        if (!bit(rt.occupied, s) || this.store.seat(w.table_config, s, rt.seat_epoch[s])) continue;
        const pending = this.store.seat(w.table_config, s, -1);
        if (pending && pending.world_id === w.world_id) this.store.putSeat({ ...pending, epoch: rt.seat_epoch[s], from_hand: String(rt.hand_no) });
      }
    }
    if (rt && w.status === "running") {
      if (w.start_hand === null && rt.phase >= PHASE.SALTS_PENDING) this.store.updateWorld(w.world_id, { start_hand: String(rt.hand_no) });
      const sessionOver = Number(sessionCommits(rt)) >= SESSION_HAND_COMMITS;
      // A hand needs 2 players who can pay the 1-boot ante; with fewer the table would wait forever.
      const canPay = [0, 1, 2, 3, 4, 5].filter((s) => bit(rt.occupied, s) && !bit(rt.leaving, s) && rt.stacks[s] >= rt.boot).length;
      const stuck = w.start_hand !== null && canPay < 2 && this.store.runsIn(w.world_id).every((r) => r.status !== "seating");
      if (rt.phase === PHASE.IDLE && (w.hands_done >= w.hands_total || sessionOver || stuck)) {
        const why = w.hands_done >= w.hands_total ? "all hands played" : sessionOver ? "the table's session ended" : "only one player has chips left";
        this.store.updateWorld(w.world_id, { status: "ending", end_reason: why });
        this.log(`world ${w.world_id}: ending after ${w.hands_done} hands`);

      }
    }
    for (const r of this.store.runsIn(w.world_id)) {
      if (r.status === "finished") continue;
      try { await this.tickRun(r, this.store.world(w.world_id)!, rt); } catch (e) {
        this.store.updateRun(r.run_id, { last_error: errorWords(e) });
        this.log(`run ${r.run_id}: ${errorWords(e)}`);
      }
    }
    w = this.store.world(w.world_id)!;
    // Every agent left before the end: the world is over (or it would hold the table forever).
    const all = this.store.runsIn(w.world_id);
    if ((w.status === "running" || w.status === "waiting") && all.length > 0 && all.every((r) => r.status === "finished")) {
      this.store.updateWorld(w.world_id, { status: "ending", end_reason: "every agent left" });

      w = this.store.world(w.world_id)!;
    }
    if (w.status === "ending") {
      // Query the house by world even after our last session lost read access.
      // A temporary house outage keeps the world draining until it confirms payout.
      const pendingBots = w.bots && this.cfg.bots ? await this.cfg.bots.leave(w.table_config, w.world_id) : 0;
      if (pendingBots === 0 && all.every((r) => r.status === "finished")) {
        this.store.updateWorld(w.world_id, { status: "ended" });
        this.store.clearPending(w.world_id);
        this.log(`world ${w.world_id}: ended (${w.end_reason})`);
      }
    }
  }

  /** Reads the table once per tick with a seated run's key (live), else the last committed copy. */
  private async refreshTable(w: WorldRow, runs: RunRow[]) {
    const config = new PublicKey(w.table_config);
    const reader = runs.find((r) => r.status === "playing" || r.status === "leaving" || r.status === "seating");
    let rt: TableRuntime | null = null, live = false;
    if (reader) {
      try {
        const conn = await this.connOf(reader.run_id);
        rt = await this.chain.readRuntime(conn, config);
        live = !!rt;
        // Every tick: a reveal must be caught in the gap between hands, before
        // the next hand's first action reuses the log's action tail.
        if (rt) {
          const log = await this.chain.readHandLog(conn, config).catch(() => null);
          if (log) this.onHandLog(w, rt, log);
        }
      } catch { /* a blip: next tick */ }
    }
    if (!rt) {
      const ts = this.tables.get(w.table_config);
      if (ts?.rt && this.now() - ts.readAt < 2_000) return;
      const t = await this.chain.readTable(config).catch(() => null);
      rt = t?.committed ?? null;
    }
    if (rt) this.setTable(w.table_config, rt, live);
  }

  private setTable(table: string, rt: TableRuntime, live: boolean) {
    const ts = this.tables.get(table) ?? { rt: null, live: false, version: 0, log: null, lastHand: null, revealed: new Set<string>(), readAt: 0, waiters: new Set() };
    const changed = !ts.rt || ts.rt.action_seq !== rt.action_seq || ts.rt.phase !== rt.phase || ts.rt.hand_no !== rt.hand_no || ts.rt.occupied !== rt.occupied || ts.live !== live;
    ts.rt = rt; ts.live = live; ts.readAt = this.now(); if (live) ts.liveAt = this.now();
    this.tables.set(table, ts);
    if (changed) { ts.version++; for (const f of ts.waiters) f(); ts.waiters.clear(); }
  }

  /** A revealed hand: verify it, keep it as `lastHand`, count it for the world. */
  private onHandLog(w: WorldRow, rt: TableRuntime, log: HandLogView) {
    const ts = this.tables.get(w.table_config) ?? (this.setTable(w.table_config, rt, true), this.tables.get(w.table_config)!);
    ts.log = log;
    const key = String(log.handNo);
    if (!log.revealed || ts.revealed.has(key)) return;
    // Null while the log is mid-way into the next hand (SDK guard): try again next tick.
    const record = handRecordFromHandLog(log.data);
    if (!record) return;
    let verified: boolean | null = null, deck: number[] | null = null;
    try { const rep = this.chain.verify(record); verified = rep.overall === "VALID"; deck = rep.deck; } catch { verified = null; }
    const order = record.seats.map((s) => s.seat);
    const name = (s: number) => this.seatInfo(w.table_config, rt, s).name;
    const dealt = new Map<number, number[]>();
    if (verified && deck) order.forEach((s, k) => dealt.set(s, dealPositions(k, order.length).map((p) => deck![p])));
    const shown = order.filter((s) => dealt.has(s)).map((s) => {
      const cards = dealt.get(s)!;
      return { name: name(s), cards: cards.map(cardName), handRank: handRankName(cards) };
    });
    const pot = record.game.payouts.reduce((a, x) => a + BigInt(x), 0n) + BigInt(record.game.rake);
    const bootL = BigInt(record.game.boot);
    ts.lastHand = {
      hand: Number(record.hand_no), winners: record.game.winners.map(name), potBoots: bootL > 0n ? Number((pot * 100n) / bootL) / 100 : 0,
      endReason: ["last player standing", "show", "pot limit reached"][record.game.end_reason] ?? "over",
      verified, verifyUrl: `${this.cfg.verifyBase}/${w.table_config}/${record.hand_no}`, shown,
    };
    if (w.status === "running" || w.status === "ending") {
      // Counted once, even across a gateway restart (the in-memory set starts empty).
      const fresh = w.last_hand === null || w.last_hand === undefined || BigInt(record.hand_no) > BigInt(w.last_hand);
      if (fresh && w.start_hand !== null && BigInt(record.hand_no) >= BigInt(w.start_hand)) {
        this.store.db.exec("BEGIN");
        try {
          this.store.updateWorld(w.world_id, { hands_done: w.hands_done + 1, last_hand: String(record.hand_no) });
          for (const r of this.store.runsIn(w.world_id)) {
            if (record.seats.some((s) => s.wallet === r.wallet) && r.status !== "finished" && r.started_hand !== null && BigInt(record.hand_no) >= BigInt(r.started_hand)) {
              const seat = record.seats.find((s) => s.wallet === r.wallet)!.seat;
              const stats = addHand(parseStats(r.stats), record, seat, dealt.get(seat) ?? null);
              this.store.updateRun(r.run_id, { hands_played: r.hands_played + 1, stats: JSON.stringify(stats) });
            }
          }
          this.store.db.exec("COMMIT");
        } catch (e) { this.store.db.exec("ROLLBACK"); throw e; }
      }
    }
    ts.revealed.add(key);
    for (const f of ts.waiters) f();
    ts.waiters.clear();
  }

  private async tickRun(r: RunRow, w: WorldRow, rt: TableRuntime | null) {
    const c = this.cacheOf(r.run_id);
    const config = new PublicKey(w.table_config);
    const keys = this.keysOf(r.run_id);
    const mineNow = (x: TableRuntime | null) => !!x && bit(x.occupied, r.seat) && x.session_keys[r.seat]?.equals(keys.session.publicKey);
    switch (r.status) {
      case "waiting":
        if (w.status === "ending") await this.finish(r, w.end_reason ?? "lobby closed");
        return;
      case "seating": {
        if (r.end_reason === "left" && !(await this.chain.readLedger(config, r.seat))) return this.finish(r, "left before sitting down");
        const ledger = await this.chain.readLedger(config, r.seat);
        if (!ledger) {
          if (this.now() - c.fundedAt < 15_000) return;
          c.fundedAt = this.now();
          const need = BigInt(r.deposit) + this.cfg.feeMargin;
          const have = await this.chain.balance(keys.wallet.publicKey);
          if (have < need) await this.chain.fund(keys.wallet.publicKey, need - have);
          try {
            await this.chain.buyIn(keys.wallet, config, r.seat, BigInt(r.deposit), keys.session.publicKey);
            this.log(`run ${r.run_id} bought in at seat ${r.seat}`);
          } catch (e) {
            const why = errorWords(e);
            if (/taken|SeatTaken/i.test(why)) return this.finish(r, "the seat was taken just before us");
            throw e;
          }
          return;
        }
        if (!ledger.session_key.equals(keys.session.publicKey)) return this.finish(r, "the seat was taken just before us");
        // The keeper seats bought-in players between hands (CF-063); we just watch for it.
        if (mineNow(rt)) {
          this.store.updateRun(r.run_id, { status: "playing", started_hand: String(rt!.hand_no) });
          this.store.putSeat({ table_config: w.table_config, seat: r.seat, epoch: rt!.seat_epoch[r.seat], kind: "agent", name: r.callsign, run_id: r.run_id, world_id: w.world_id, from_hand: String(rt!.hand_no), to_hand: null });
          this.log(`run ${r.run_id} seated (hand ${rt!.hand_no})`);
        }
        return;
      }
      case "playing": {
        if (!rt) return;
        if (!mineNow(rt)) {
          // Seated out (end of session, 3 missed salt rounds) or already departed.
          return this.toPaying(r, rt, r.end_reason ?? "seated out by the table");
        }
        const dealt = rt.dealing_order.slice(0, rt.dealing_count).includes(r.seat);
        if (rt.phase === PHASE.SALTS_PENDING && dealt && !bit(rt.salts_in, r.seat) && c.saltFor !== rt.hand_no) {
          c.saltFor = rt.hand_no;
          await this.chain.submitSalt(await this.connOf(r.run_id), keys.session, config, r.seat).catch((e) => { c.saltFor = null; throw e; });
        }
        if (rt.phase >= PHASE.DEALT && rt.phase <= PHASE.REVEALED && dealt && c.cards?.handNo !== rt.hand_no) await this.readCards(r).catch(() => {});
        // An agent that never called after `start` (e.g. its LLM failed at once)
        // frees the seat sooner, so the next run isn't refused for a busy table.
        const idleLimit = c.called ? this.cfg.idleSecs : Math.min(this.cfg.idleSecs, this.cfg.startIdleSecs ?? 90);
        const idle = this.now() - c.lastCall > idleLimit * 1000;
        // Below the ante the seat can't be dealt in again: leave and take what's left.
        const busted = rt.phase === PHASE.IDLE && rt.stacks[r.seat] < rt.boot;
        if (w.status === "ending" || r.end_reason === "left" || idle || busted) {
          if (!r.end_reason) this.store.updateRun(r.run_id, { end_reason: busted ? "out of chips (below the 1-boot ante)" : w.status === "ending" ? w.end_reason ?? "the world ended" : `no call for ${idleLimit} s` });
          await this.sendLeave(this.mustRun(r.run_id));
        }
        return;
      }
      case "leaving": {
        if (!rt) return;
        if (!mineNow(rt) || bit(rt.departed, r.seat)) return this.toPaying(r, rt, r.end_reason ?? "left");
        if (this.now() - c.leaveSentAt > 60_000) await this.sendLeave(r);
        return;
      }
      case "paying": {
        const ledger = await this.chain.readLedger(config, r.seat);
        if (ledger && ledger.session_key.equals(keys.session.publicKey)) {
          // The keeper pays departed seats; we pay ourselves too when the sync is in (cash_out is permissionless).
          if (ledger.left && this.now() - c.cashOutAt > 20_000) {
            c.cashOutAt = this.now();
            await this.chain.cashOut(keys.wallet, config, r.seat, keys.wallet.publicKey).catch(() => {});
          }
          return;
        }
        return this.finish(r, r.end_reason ?? "left");
      }
      default: return;
    }
  }

  private async sendLeave(r: RunRow) {
    const c = this.cacheOf(r.run_id);
    const w = this.store.world(r.world_id)!;
    c.leaveSentAt = this.now();
    await this.chain.leave(await this.connOf(r.run_id), this.keysOf(r.run_id).session, new PublicKey(w.table_config), r.seat);
    if (r.status === "playing") this.store.updateRun(r.run_id, { status: "leaving" });
    this.log(`run ${r.run_id} leaving`);
  }

  private toPaying(r: RunRow, rt: TableRuntime, reason: string) {
    const stack = rt.seat_epoch[r.seat] !== undefined ? rt.stacks[r.seat] : 0n;
    // Place among THIS world's players by stack now (everyone leaves together at the
    // end): its runs, its bots, and whoever is seated (humans). A departed bit
    // from an earlier world at this table doesn't count.
    const w = this.store.world(r.world_id)!;
    const ours = new Set<number>(this.store.runsIn(w.world_id).map((x) => x.seat));
    for (let s = 0; s < 6; s++) {
      if (bit(rt.occupied, s)) ours.add(s);
      const row = this.store.seat(w.table_config, s, rt.seat_epoch[s]);
      if (row?.world_id === w.world_id) ours.add(s);
    }
    const ranked = [...ours].map((s) => rt.stacks[s]);
    const placed = 1 + ranked.filter((x) => x > stack).length;
    this.store.updateRun(r.run_id, { status: "paying", final_stack: String(stack), placed, end_reason: reason });
    const seatRow = this.store.seat(w.table_config, r.seat, rt.seat_epoch[r.seat]);
    if (seatRow) this.store.putSeat({ ...seatRow, to_hand: String(rt.hand_no) });
    this.log(`run ${r.run_id} left with ${stack} lamports (place ${placed})`);
  }

  private async finish(r: RunRow, reason: string) {
    const keys = this.keysOf(r.run_id);
    const paid = await this.chain.sweep(keys.wallet, this.chain.faucet);
    this.store.updateRun(r.run_id, { status: "finished", ended_at: this.now(), end_reason: r.end_reason ?? reason, paid: String(paid), final_stack: r.final_stack ?? r.deposit, placed: r.placed });
    this.log(`run ${r.run_id} finished (${r.end_reason ?? reason})`);
    const ts = this.tables.get(this.store.world(r.world_id)!.table_config);
    if (ts) { for (const f of ts.waiters) f(); ts.waiters.clear(); }
  }

  private async readCards(r: RunRow) {
    const w = this.store.world(r.world_id)!;
    const rt = this.tables.get(w.table_config)?.rt;
    if (!rt) return;
    const h = await this.chain.readSeatHand(await this.connOf(r.run_id), new PublicKey(w.table_config), r.seat);
    if (h && h.dealt && h.handNo === rt.hand_no) this.cacheOf(r.run_id).cards = { handNo: h.handNo, cards: h.cards };
  }

  // ---------------- helpers ----------------

  stateOf(run: RunRow, error?: string): AgentState {
    const world = this.store.world(run.world_id)!;
    const ts = this.tables.get(world.table_config);
    // Only the live table (read in PER with a seated key): the base layer's
    // last committed copy can still show a previous world's players.
    const rt = world.status !== "ended" && ts?.live ? ts.rt : null;
    const c = this.cacheOf(run.run_id);
    const myCards = rt && c.cards && c.cards.handNo === rt.hand_no ? c.cards.cards : null;
    const lm = c.lastMove;
    return buildState({
      lastMove: lm ? { move: lm.move, result: lm.result, ...(lm.reason ? { reason: lm.reason } : {}) } : null,
      run, world, rt, now: this.now(), myCards,
      seatInfo: (s) => (rt ? this.seatInfo(world.table_config, rt, s) : { name: `seat ${s}`, kind: "human" }),
      log: ts?.log ?? null,
      // Only hands of this world (a table's previous world must not show here).
      lastHand: ts?.lastHand && world.start_hand !== null && ts.lastHand.hand >= Number(world.start_hand) && (world.status !== "ended" || ts.lastHand.hand === Number(world.last_hand)) ? ts.lastHand : null,
      // A world still filling up: who is in, and when it starts (agents must not give up and leave).
      waiting: world.status === "waiting" ? {
        agents: this.store.runsIn(world.world_id).filter((r) => r.status === "waiting").map((r) => ({ name: r.callsign, seat: r.seat })),
        agentsWanted: world.agents, bots: world.bots,
        startsInSeconds: Math.max(0, Math.ceil((world.created_at + this.cfg.waitSecs * 1000 - this.now()) / 1000)),
      } : undefined,
      error,
    });
  }

  seatInfo(table: string, rt: TableRuntime, s: number): SeatInfo {
    const w = rt.wallets[s]?.toBase58() ?? "";
    const known = this.store.playerByWallet(w);
    if (known) return known;
    const row = this.store.seat(table, s, rt.seat_epoch[s]);
    if (row) return { name: row.name, kind: row.kind };
    return { name: `Player ${w.slice(0, 4)}`, kind: "human" };
  }

  private mustRun(id: string): RunRow {
    const r = this.store.run(id);
    if (!r) throw new ArenaError(404, `no run ${id}`);
    return r;
  }
  private touch(id: string) { const c = this.cacheOf(id); c.lastCall = this.now(); c.called = true; }
  private cacheOf(id: string): RunCache {
    let c = this.cache.get(id);
    if (!c) { c = { cards: null, saltFor: null, lastCall: this.now(), busy: false, leaveSentAt: 0, cashOutAt: 0, fundedAt: 0, dealtIn: new Set() }; this.cache.set(id, c); }
    return c;
  }
  private keysOf(id: string) {
    const c = this.cacheOf(id);
    if (!c.keys) {
      const k = this.store.runKeys(id);
      if (!k) throw new ArenaError(500, "run keys missing");
      c.keys = { wallet: Keypair.fromSecretKey(k.wallet), session: Keypair.fromSecretKey(k.session) };
    }
    return c.keys;
  }
  private async connOf(id: string): Promise<Connection> {
    const c = this.cacheOf(id);
    if (!c.conn) c.conn = await this.chain.login(this.keysOf(id).session);
    return c.conn;
  }
}
