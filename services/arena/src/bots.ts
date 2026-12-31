// House bots (CF-096, ADR 0008): fill seats so a solo agent always has a
// game. They run in THEIR OWN PROCESS (bots-main.ts) with their own wallets,
// session keys, faucet and database: they share nothing with the gateway
// but the request "seat bots at table T, seats S". Each bot reads only its
// own hand with its own session key, like any player; the house can't pass
// cards between bots and agents.
//
// Styles: Rook (tight), Blaze (loose, raises), Ghost (plays blind, bluffs),
// Mira (balanced), Ox (calls a lot). Decisions use the rules v1 engine and
// the bot's own hand strength only.
import { randomInt } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { Keypair, PublicKey, type Connection } from "@solana/web3.js";
import { PHASE, TABLE_STATUS, perPausedMs, type SeatLedger, type TableConfig, type TableRuntime } from "@card-flex/client-sdk";
import type { Chain } from "./chain.ts";
import { beatsPercent, legalMoves, planMove, type Move, type Size } from "./view.ts";
import { errorWords } from "./arena.ts";
import { openPrivateDb } from "./store.ts";

export type Style = { name: string; maxBlind: number; call: number; raise: number; show: number; sideShow: number; accept: number; bluff: number };
export const STYLES: Style[] = [
  { name: "Rook", maxBlind: 1, call: 65, raise: 90, show: 60, sideShow: 65, accept: 65, bluff: 0.03 },
  { name: "Blaze", maxBlind: 2, call: 40, raise: 70, show: 45, sideShow: 50, accept: 50, bluff: 0.15 },
  { name: "Ghost", maxBlind: 4, call: 50, raise: 85, show: 50, sideShow: 55, accept: 55, bluff: 0.25 },
  { name: "Mira", maxBlind: 2, call: 55, raise: 80, show: 55, sideShow: 60, accept: 60, bluff: 0.08 },
  { name: "Ox", maxBlind: 3, call: 30, raise: 92, show: 40, sideShow: 70, accept: 45, bluff: 0.05 },
];
/** Styles that keep a two-player game going (Rook folds too much, Ghost bluffs too much). */
const COMPANION_STYLES = ["Mira", "Blaze", "Ox"];

type BotView = { rt: TableRuntime; seat: number; cards: number[] | null; blindBets: number; rnd: number };
/** One bot decision (pure): a move and size, or null to wait. */
export function botDecide(style: Style, v: BotView): { move: Move; size?: Size } | null {
  const { rt, seat } = v;
  const moves = legalMoves(rt, seat);
  if (!moves.length) return null;
  const can = (m: Move, size?: Size) => moves.some((x) => x.move === m && (!size || x.size === size));
  const g = rt.game;
  const seen = g.seats[seat]?.seen;
  const pendingForMe = g.phase === 1 && g.ss_target === seat;
  if (pendingForMe) {
    if (!seen) return { move: "see" };
    const p = v.cards ? beatsPercent(v.cards) : 0;
    return { move: p >= style.accept ? "accept_side_show" : "decline_side_show" };
  }
  const myTurn = moves.some((x) => x.move !== "see");
  if (!myTurn) return null;
  if (!seen) {
    if (v.blindBets < style.maxBlind && can("chaal", "single")) return { move: "chaal", size: v.rnd < style.bluff ? "double" : "single" };
    return { move: "see" };
  }
  const p = v.cards ? beatsPercent(v.cards) : 0;
  const bluffing = v.rnd < style.bluff;
  if (can("show") && p >= style.show) return { move: "show" };
  if ((p >= style.raise || (bluffing && p >= 30)) && can("chaal", "double")) return { move: "chaal", size: "double" };
  if (p >= style.sideShow && can("side_show") && v.rnd > 0.5) return { move: "side_show" };
  if ((p >= style.call || bluffing) && can("chaal", "single")) return { move: "chaal", size: "single" };
  if (can("show") && p >= 25) return { move: "show" };
  return can("pack") ? { move: "pack" } : null;
}

const bit = (m: number, s: number) => ((m >> s) & 1) === 1;

/** `world_id` of a companion bot at a player table (arena bots carry their world's id). */
export const COMPANION = "companion";

/**
 * Companion bot rule (pure): a player alone at a table gets one bot, so nobody
 * waits; it goes once two people can play each other, or nobody is left.
 * `botSessions` = session keys of our live bots here. Seats that left, and
 * players out of chips, don't count as someone to play with.
 */
export function companionPlan(cfg: TableConfig, ledgers: (SeatLedger | null)[], botSessions: Set<string>): { want: boolean; freeSeat: number | null; brokeBot: boolean } {
  const boot = cfg.min_buy_in / 40n;
  const here = ledgers.filter((l): l is SeatLedger => !!l && !l.left);
  const isBot = (l: SeatLedger) => botSessions.has(l.session_key.toBase58());
  const people = here.filter((l) => !isBot(l));
  const able = people.filter((l) => l.synced_stack >= boot).length;
  const free = ledgers.findIndex((l, s) => !l && s < cfg.max_seats && !bit(cfg.seated, s));
  return { want: people.length > 0 && able <= 1, freeSeat: free < 0 ? null : free, brokeBot: here.some((l) => isBot(l) && l.synced_stack < 5n * boot) };
}

type BotRow = { bot_id: string; table_config: string; seat: number; name: string; world_id: string; wallet: string; session: string; status: "seating" | "playing" | "leaving" | "paying" | "done"; deposit: string; created_at: number };

export class BotStore {
  readonly db: DatabaseSync;
  constructor(path = ":memory:") {
    this.db = openPrivateDb(path);
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS bots (bot_id TEXT PRIMARY KEY, table_config TEXT, seat INTEGER, name TEXT, world_id TEXT, wallet TEXT, session TEXT, status TEXT, deposit TEXT, created_at INTEGER);
      CREATE TABLE IF NOT EXISTS bot_keys (bot_id TEXT PRIMARY KEY, wallet_secret BLOB, session_secret BLOB);
    `);
  }
  add(b: BotRow, wallet: Uint8Array, session: Uint8Array) {
    this.db.exec("BEGIN");
    try {
      this.db.prepare(`INSERT INTO bots VALUES (:bot_id,:table_config,:seat,:name,:world_id,:wallet,:session,:status,:deposit,:created_at)`).run(b);
      this.db.prepare(`INSERT INTO bot_keys VALUES (?,?,?)`).run(b.bot_id, wallet, session);
      this.db.exec("COMMIT");
    } catch (e) { this.db.exec("ROLLBACK"); throw e; }
  }
  live(): BotRow[] { return this.db.prepare(`SELECT * FROM bots WHERE status != 'done'`).all() as BotRow[]; }
  at(table: string, seat: number): BotRow | undefined { return this.db.prepare(`SELECT * FROM bots WHERE table_config = ? AND seat = ? AND status != 'done'`).get(table, seat) as BotRow | undefined; }
  keys(id: string) { const k = this.db.prepare(`SELECT * FROM bot_keys WHERE bot_id = ?`).get(id) as { wallet_secret: Uint8Array; session_secret: Uint8Array }; return { wallet: Keypair.fromSecretKey(new Uint8Array(k.wallet_secret)), session: Keypair.fromSecretKey(new Uint8Array(k.session_secret)) }; }
  set(id: string, status: BotRow["status"]) { this.db.prepare(`UPDATE bots SET status = ? WHERE bot_id = ?`).run(status, id); }
}

export class House {
  private readonly conns = new Map<string, Connection>();
  private readonly mem = new Map<string, { saltFor: bigint | null; cards: { handNo: bigint; cards: number[] } | null; blind: { handNo: bigint; n: number }; nextAt: number; leaveAt: number; cashAt: number; fundedAt: number }>();
  private timer: NodeJS.Timeout | null = null;
  private ticking = false;
  private companionBusy = false;
  private companionTimer: NodeJS.Timeout | null = null;
  private readonly companionAt = new Map<string, number>();
  readonly store: BotStore;
  readonly chain: Chain;
  readonly cfg: { buyInBoots: bigint; feeMargin: bigint; tickMs: number; thinkMs: [number, number]; log?: (m: string) => void; companion?: { tables: string[]; everyMs: number; reserve: bigint } };
  constructor(store: BotStore, chain: Chain, cfg: House["cfg"]) { this.store = store; this.chain = chain; this.cfg = cfg; }
  private log(m: string) { (this.cfg.log ?? ((x: string) => console.log(`${new Date().toISOString()} ${x}`)))(m); }

  start() {
    if (!this.timer) this.timer = setInterval(() => void this.tick(), this.cfg.tickMs);
    if (!this.companionTimer && this.cfg.companion?.tables.length) this.companionTimer = setInterval(() => void this.companionTick(), this.cfg.companion.everyMs);
  }
  stop() {
    if (this.timer) clearInterval(this.timer);
    if (this.companionTimer) clearInterval(this.companionTimer);
    this.timer = this.companionTimer = null;
  }

  /** Player tables: one bot beside a lone player, gone when a second one arrives (companionPlan). */
  async companionTick() {
    const c = this.cfg.companion;
    if (!c?.tables.length || this.companionBusy || perPausedMs() > 0) return;
    this.companionBusy = true;
    try {
      const reads = await this.chain.readSeats(c.tables.map((t) => new PublicKey(t)));
      for (const [i, table] of c.tables.entries()) {
        const r = reads[i];
        if (!r) continue;
        const bots = this.store.live().filter((b) => b.table_config === table && b.world_id === COMPANION);
        const plan = companionPlan(r.cfg, r.ledgers, new Set(bots.map((b) => b.session)));
        for (const b of bots) this.memOf(b.bot_id).leaveAt = plan.want && !plan.brokeBot ? 0 : Date.now();
        // One at a time; a pause between bots, so a failed buy-in can't loop.
        if (!plan.want || bots.length || plan.freeSeat === null || !r.live || r.cfg.status !== TABLE_STATUS.ACTIVE) continue;
        if (Date.now() - (this.companionAt.get(table) ?? 0) < 15_000) continue;
        this.companionAt.set(table, Date.now());
        // Never spend what the arena's bots need, counting bots seated but not funded yet (read just now).
        const promised = this.store.live().filter((b) => b.status === "seating").reduce((sum, b) => sum + BigInt(b.deposit) + this.cfg.feeMargin, 0n);
        if (await this.chain.balance(this.chain.faucet) < promised + r.cfg.min_buy_in + this.cfg.feeMargin + c.reserve) { this.log(`${table.slice(0, 8)}… no companion bot: the bots faucet is low`); continue; }
        await this.seat(table, [plan.freeSeat], COMPANION, { deposit: r.cfg.min_buy_in, names: COMPANION_STYLES });
      }
    } catch (e) { this.log(`companion: ${errorWords(e)}`); }
    finally { this.companionBusy = false; }
  }

  /** Public: the player tables with companion bots, and the bots there now (wallet addresses are on chain). */
  companions() {
    const bots = this.store.live().filter((b) => b.world_id === COMPANION);
    return { tables: this.cfg.companion?.tables ?? [], bots: bots.map((b) => ({ table: b.table_config, seat: b.seat, wallet: b.wallet, name: b.name })) };
  }

  /** Seats one bot per seat (distinct names per table). Returns who sits where. */
  async seat(table: string, seats: number[], worldId: string, o: { deposit?: bigint; names?: string[] } = {}): Promise<{ seat: number; name: string; wallet: string }[]> {
    const config = new PublicKey(table);
    const t = await this.chain.readTable(config);
    if (!t?.committed) throw new Error("table not readable");
    const used = new Set(this.store.live().filter((b) => b.table_config === table).map((b) => b.name));
    const out: { seat: number; name: string; wallet: string }[] = [];
    for (const seat of seats) {
      const existing = this.store.at(table, seat);
      if (existing) {
        if (existing.world_id === worldId) out.push({ seat, name: existing.name, wallet: existing.wallet });
        continue;
      }
      const free = STYLES.filter((s) => !used.has(s.name) && (!o.names || o.names.includes(s.name)));
      const style = o.names ? free[Math.floor(Math.random() * free.length)] : free[0];
      if (!style) break;
      used.add(style.name);
      const wallet = Keypair.generate(), session = Keypair.generate();
      const row: BotRow = { bot_id: `bot_${wallet.publicKey.toBase58().slice(0, 10)}`, table_config: table, seat, name: style.name, world_id: worldId, wallet: wallet.publicKey.toBase58(), session: session.publicKey.toBase58(), status: "seating", deposit: String(o.deposit ?? this.cfg.buyInBoots * t.committed.boot), created_at: Date.now() };
      this.store.add(row, wallet.secretKey, session.secretKey);
      out.push({ seat, name: style.name, wallet: wallet.publicKey.toBase58() });
      this.log(`${style.name} → ${table.slice(0, 8)}… seat ${seat}`);
    }
    return out;
  }

  /** Bots at these seats leave (paid like anyone). */
  leave(table: string, world: string) {
    const bots = this.store.live().filter((b) => b.table_config === table && b.world_id === world);
    for (const b of bots) this.memOf(b.bot_id).leaveAt = Date.now();
    return bots.length;
  }

  async tick() {
    // Nothing a bot does helps while the PER refuses this IP (payouts wait too, at most 15 min).
    if (this.ticking || perPausedMs() > 0) return;
    this.ticking = true;
    try {
      const byTable = new Map<string, BotRow[]>();
      for (const b of this.store.live()) byTable.set(b.table_config, [...(byTable.get(b.table_config) ?? []), b]);
      for (const [table, bots] of byTable) {
        let rt: TableRuntime | null = null;
        for (const reader of bots.filter((b) => b.status === "playing" || b.status === "leaving")) {
          rt = await this.chain.readRuntime(await this.conn(reader), new PublicKey(table)).catch(() => null);
          if (rt) break;
        }
        for (const b of bots) await this.step(b, rt).catch((e) => this.log(`${b.name}: ${errorWords(e)}`));
      }
    } finally { this.ticking = false; }
  }

  private memOf(id: string) {
    let m = this.mem.get(id);
    if (!m) { m = { saltFor: null, cards: null, blind: { handNo: -1n, n: 0 }, nextAt: 0, leaveAt: 0, cashAt: 0, fundedAt: 0 }; this.mem.set(id, m); }
    return m;
  }
  private async conn(b: BotRow) {
    let c = this.conns.get(b.bot_id);
    if (!c) { c = await this.chain.login(this.store.keys(b.bot_id).session); this.conns.set(b.bot_id, c); }
    return c;
  }
  /** Unpredictable: a bot's wallet and id are public, so its bluffs must not follow from them. */
  private rnd() { return randomInt(2 ** 32) / 2 ** 32; }

  private async step(b: BotRow, rt: TableRuntime | null) {
    const config = new PublicKey(b.table_config);
    const keys = this.store.keys(b.bot_id);
    const m = this.memOf(b.bot_id);
    const mine = !!rt && bit(rt.occupied, b.seat) && rt.session_keys[b.seat]?.equals(keys.session.publicKey);
    if (b.status === "seating") {
      const ledger = await this.chain.readLedger(config, b.seat);
      if (!ledger) {
        if (m.leaveAt) { this.store.set(b.bot_id, "paying"); return; }
        if (Date.now() - m.fundedAt < 15_000) return;
        m.fundedAt = Date.now();
        const need = BigInt(b.deposit) + this.cfg.feeMargin, have = await this.chain.balance(keys.wallet.publicKey);
        if (have < need) await this.chain.fund(keys.wallet.publicKey, need - have);
        await this.chain.buyIn(keys.wallet, config, b.seat, BigInt(b.deposit), keys.session.publicKey);
        return;
      }
      if (!ledger.session_key.equals(keys.session.publicKey)) { this.store.set(b.bot_id, "paying"); return; }
      const live = await this.chain.readRuntime(await this.conn(b), config).catch(() => null);
      if (live && bit(live.occupied, b.seat) && live.session_keys[b.seat]?.equals(keys.session.publicKey)) this.store.set(b.bot_id, "playing");
      return;
    }
    if (b.status === "playing" || b.status === "leaving") {
      if (!rt) {
        const ledger = await this.chain.readLedger(config, b.seat);
        if (!ledger || ledger.left || !ledger.session_key.equals(keys.session.publicKey)) this.store.set(b.bot_id, "paying");
        return;
      }
      if (!mine) { this.store.set(b.bot_id, "paying"); return; }
      // A companion finishes its hand first (it leaves before the next deal), so nobody waits for its turns.
      if (m.leaveAt && b.status === "playing" && (b.world_id !== COMPANION || rt.phase === PHASE.IDLE)) {
        await this.chain.leave(await this.conn(b), keys.session, config, b.seat);
        this.store.set(b.bot_id, "leaving");
        return;
      }
      if (b.status === "leaving") return;
      const dealt = rt.dealing_order.slice(0, rt.dealing_count).includes(b.seat);
      if (rt.phase === PHASE.SALTS_PENDING && dealt && !bit(rt.salts_in, b.seat) && m.saltFor !== rt.hand_no) {
        m.saltFor = rt.hand_no;
        await this.chain.submitSalt(await this.conn(b), keys.session, config, b.seat);
        return;
      }
      if (rt.phase !== PHASE.DEALT || !dealt) return;
      if (m.blind.handNo !== rt.hand_no) m.blind = { handNo: rt.hand_no, n: 0 };
      if (rt.game.seats[b.seat]?.seen && m.cards?.handNo !== rt.hand_no) {
        const h = await this.chain.readSeatHand(await this.conn(b), config, b.seat);
        if (h?.dealt && h.handNo === rt.hand_no) m.cards = { handNo: h.handNo, cards: h.cards };
      }
      const d = botDecide(STYLES.find((s) => s.name === b.name) ?? STYLES[3], { rt, seat: b.seat, cards: m.cards?.handNo === rt.hand_no ? m.cards.cards : null, blindBets: m.blind.n, rnd: this.rnd() });
      if (!d) { m.nextAt = 0; return; }
      // Think like a person (2–6 s), well inside the turn timer.
      if (!m.nextAt) { const [lo, hi] = this.cfg.thinkMs; m.nextAt = Date.now() + lo + this.rnd() * (hi - lo); return; }
      if (Date.now() < m.nextAt) return;
      m.nextAt = 0;
      const plan = planMove(rt, b.seat, d.move, d.size);
      if ("error" in plan) return;
      await this.chain.act(await this.conn(b), keys.session, config, plan.action, plan.amount, rt.action_seq, rt.game.order.slice(0, rt.game.n));
      if (d.move === "chaal" && !rt.game.seats[b.seat].seen) m.blind.n++;
      return;
    }
    if (b.status === "paying") {
      const ledger = await this.chain.readLedger(config, b.seat);
      if (ledger && ledger.session_key.equals(keys.session.publicKey)) {
        if (ledger.left && Date.now() - m.cashAt > 20_000) { m.cashAt = Date.now(); await this.chain.cashOut(keys.wallet, config, b.seat, keys.wallet.publicKey).catch(() => {}); }
        return;
      }
      await this.chain.sweep(keys.wallet, this.chain.faucet);
      this.store.set(b.bot_id, "done");
      this.log(`${b.name} left ${b.table_config.slice(0, 8)}… seat ${b.seat}`);
    }
  }
}
