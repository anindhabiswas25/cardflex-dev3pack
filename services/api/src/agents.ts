// CF-098: Byte agent records for the /agent/[name] page. Every number comes
// from VERIFIED hands in this indexer (cf-verify), joined to the agent's run
// wallets from the arena gateway's database (opened read-only). Nothing is
// taken from what the agent or the gateway claims about a hand.
import { DatabaseSync } from "node:sqlite";
import { existsSync } from "node:fs";
import { FamousHands, boots, cardName, handName } from "./famous.ts";
import type { Store } from "./store.ts";

type Run = { run_id: string; callsign: string; wallet: string; world_id: string; seat: number; status: string; deposit: string; boot: string; final_stack: string | null; placed: number | null; hands_played: number; end_reason: string | null; created_at: number; ended_at: number | null; verified?: number; source?: string };
type World = { world_id: string; table_config: string; mode: string; hands_total: number };

export class AgentRecords {
  private readonly db: DatabaseSync | null;
  private readonly store: Store;
  private readonly path: string | undefined;
  private strictDb: DatabaseSync | null = null;
  constructor(store: Store, arenaDbPath?: string) {
    this.store = store;
    this.path = arenaDbPath;
    this.db = arenaDbPath && existsSync(arenaDbPath) ? new DatabaseSync(arenaDbPath, { readOnly: true }) : null;
  }
  get enabled() { return !!this.db; }
  /** An arena database is set, whether or not it can be read. */
  get configured() { return !!this.path; }

  /**
   * The addresses in `wallets()`, for player ranking (CF-114). Unlike
   * `wallets()` it THROWS if any part can't be read, so a missing file or
   * table never turns bots into people. Opens the file late if the gateway
   * hadn't made it yet when the API started.
   */
  knownWallets(): Set<string> { return new Set(this.known().map((r) => r.wallet)); }

  /** The same wallets with their names, for player profiles (CF-115). Throws like `knownWallets()`. */
  known(): { wallet: string; name: string }[] {
    if (!this.path) return [];
    if (!this.db && !existsSync(this.path)) throw new Error(`no arena database at ${this.path}`);
    const db = this.db ?? (this.strictDb ??= new DatabaseSync(this.path, { readOnly: true }));
    // An unverified run never carries the callsign it typed (older databases have no such column: none is verified).
    const verified = db.prepare(`SELECT 1 FROM pragma_table_info('runs') WHERE name = 'verified'`).get() ? "verified = 1" : "0";
    return db.prepare(`SELECT wallet, CASE WHEN ${verified} THEN callsign ELSE 'unverified agent' END AS name FROM runs WHERE status = 'finished'
      UNION SELECT wallet, name FROM bot_wallets`).all() as { wallet: string; name: string }[];
  }

  /**
   * Finished runs. `verifiedOnly`: only runs started with the operator's start
   * key (ARENA_START_KEY). Records are keyed by callsign, which anyone can type,
   * so a record counts verified runs only; an older database without the
   * column has none.
   */
  private runs(name?: string, verifiedOnly = true, source?: "byte" | "api"): Run[] {
    if (!this.db) return [];
    const cols = new Set((this.db.prepare(`SELECT name FROM pragma_table_info('runs')`).all() as { name: string }[]).map((c) => c.name));
    if (verifiedOnly && !cols.has("verified")) return [];
    // A run whose agent never made a move (e.g. its LLM failed at once) isn't
    // a session of play: its timeouts would read as the agent's losses.
    const played = verifiedOnly && cols.has("moves") ? " AND moves > 0" : "";
    const q = `SELECT run_id, callsign, wallet, world_id, seat, status, deposit, boot, final_stack, placed, hands_played, end_reason, created_at, ended_at${cols.has("source") ? ", source" : ""} FROM runs WHERE status = 'finished'${verifiedOnly ? " AND verified = 1" : ""}${played}${name ? " AND callsign = ?" : ""}${source && cols.has("source") ? ` AND source = '${source === "api" ? "api" : "byte"}'` : ""} ORDER BY created_at DESC`;
    return (name ? this.db.prepare(q).all(name) : this.db.prepare(q).all()) as Run[];
  }
  private worlds(): Map<string, World> {
    return new Map(((this.db?.prepare(`SELECT world_id, table_config, mode, hands_total FROM worlds`).all() ?? []) as World[]).map((w) => [w.world_id, w]));
  }
  private kinds(): Map<string, { kind: "agent" | "bot"; name: string }> {
    const m = new Map<string, { kind: "agent" | "bot"; name: string }>();
    // Every agent run is an agent opponent, not a human; an unverified one never
    // carries the callsign it typed (it could be anyone's name).
    for (const r of this.runs(undefined, false)) m.set(r.wallet, { kind: "agent", name: "unverified agent" });
    for (const r of this.runs()) m.set(r.wallet, { kind: "agent", name: r.callsign });
    // An older gateway database has no bot_wallets table: then no bot is known by wallet.
    let bots: { wallet: string; name: string }[] = [];
    try { bots = (this.db?.prepare(`SELECT wallet, name FROM bot_wallets`).all() ?? []) as typeof bots; } catch { bots = []; }
    for (const b of bots) m.set(b.wallet, { kind: "bot", name: b.name });
    return m;
  }

  private verifiedSession(r: Run, table: string) {
    const rows = this.store.db.prepare(`SELECT hs.net FROM hand_seats hs
      JOIN hands h ON h.config = hs.config AND h.hand_no = hs.hand_no
      WHERE hs.wallet = ? AND hs.config = ? AND h.verified = 1`).all(r.wallet, table);
    const net = rows.reduce((sum, row) => sum + BigInt(String(row.net)), 0n);
    const complete = rows.length > 0 && rows.length === r.hands_played && r.final_stack !== null
      && BigInt(r.deposit) + net === BigInt(r.final_stack);
    return { hands: rows.length, netBoots: boots(net, BigInt(r.boot)), placed: complete ? r.placed : null };
  }

  /**
   * Which wallets are agents or house bots (public addresses only), so pages
   * can mark "hands with Byte". An unverified run is "unverified agent".
   */
  wallets() { return [...this.kinds().entries()].map(([wallet, k]) => ({ wallet, ...k })); }

  /** Every agent, ranked like Byte's board: wins first, then net. */
  list() {
    const by = new Map<string, Run[]>();
    // One record per name AND source: a developer's agent never merges with a Byte agent.
    for (const r of this.runs()) { const k = `${r.source === "api" ? "api" : "byte"}:${r.callsign}`; by.set(k, [...(by.get(k) ?? []), r]); }
    const worlds = this.worlds();
    return [...by.entries()].flatMap(([key, rs]) => {
      const name = key.slice(key.indexOf(":") + 1);
      const sessions = rs.map((r) => this.verifiedSession(r, worlds.get(r.world_id)?.table_config ?? "")).filter((s) => s.hands > 0);
      if (!sessions.length) return [];
      const nets = sessions.map((s) => s.netBoots);
      return [{ name, source: rs[0].source === "api" ? "api" : "byte", sessions: sessions.length, wins: sessions.filter((s) => s.placed === 1).length, netBoots: Math.round(nets.reduce((a, x) => a + x, 0) * 100) / 100, best: Math.max(...nets), hands: sessions.reduce((a, s) => a + s.hands, 0), lastAt: rs[0].ended_at }];
    }).sort((a, b) => b.wins - a.wins || b.netBoots - a.netBoots);
  }

  /** One agent's record; `source` picks Byte's or a developer's agent of that name (default: Byte's if any). */
  record(name: string, source?: "byte" | "api") {
    const rs = source ? this.runs(name, true, source) : (() => { const b = this.runs(name, true, "byte"); return b.length ? b : this.runs(name, true, "api"); })();
    if (!rs.length) return null;
    const worlds = this.worlds(), kinds = this.kinds();
    const sessions = rs.map((r) => {
      const w = worlds.get(r.world_id);
      return { runId: r.run_id, world: r.world_id, table: w?.table_config ?? null, mode: w?.mode ?? null, ...this.verifiedSession(r, w?.table_config ?? ""), endReason: r.end_reason, endedAt: r.ended_at };
    }).filter((s) => s.hands > 0);
    if (!sessions.length) return null;
    const style = { hands: 0, blindHands: 0, packed: 0, sideShows: 0, shows: 0, timeouts: 0, won: 0 };
    const vs = { humans: { hands: 0, won: 0, net: 0 }, bots: { hands: 0, won: 0, net: 0 }, agents: new Map<string, { hands: number; won: number; lost: number }>() };
    const famous = new FamousHands<{ table: string; hand: string; cards: string[]; handRank: string | null; netBoots: number; potBoots: number; endReason: string }>();
    for (const r of rs) {
      const boot = BigInt(r.boot);
      for (const row of this.store.db.prepare(`SELECT hs.config, hs.hand_no, hs.seat, hs.net, hs.won, hs.cards_json, h.pot, h.end_reason, h.record_json FROM hand_seats hs JOIN hands h ON h.config = hs.config AND h.hand_no = hs.hand_no WHERE hs.wallet = ? AND h.verified = 1`).all(r.wallet) as { config: string; hand_no: string; seat: number; net: string; won: number; cards_json: string; pot: string; end_reason: string; record_json: string }[]) {
        const rec = JSON.parse(row.record_json) as { seats: { seat: number; wallet: string }[]; game: { actions: string } };
        const actions = Buffer.from(rec.game.actions, "hex");
        style.hands++;
        if (row.won) style.won++;
        let seen = false, blind = false;
        for (const b of actions) {
          if (b >> 4 !== row.seat) continue;
          const code = (b >> 1) & 7;
          if (code === 0) seen = true;
          if (code === 1 && !seen) blind = true;
          if (code === 2) style.packed++;
          if (code === 3) style.shows++;
          if (code === 4) style.sideShows++;
          if (code === 6) style.timeouts++;
        }
        if (blind) style.blindHands++;
        const net = boots(BigInt(row.net), boot);
        const others = rec.seats.filter((s) => s.wallet !== r.wallet);
        const kindsHere = others.map((s) => kinds.get(s.wallet)?.kind ?? "human");
        if (kindsHere.includes("human")) { vs.humans.hands++; vs.humans.won += row.won; vs.humans.net += net; }
        if (kindsHere.includes("bot")) { vs.bots.hands++; vs.bots.won += row.won; vs.bots.net += net; }
        for (const s of others) {
          const k = kinds.get(s.wallet);
          if (k?.kind !== "agent" || k.name === name) continue;
          const h2h = vs.agents.get(k.name) ?? { hands: 0, won: 0, lost: 0 };
          const theirs = this.store.db.prepare(`SELECT won FROM hand_seats WHERE config = ? AND hand_no = ? AND wallet = ?`).get(row.config, row.hand_no, s.wallet) as { won: number } | undefined;
          h2h.hands++; if (row.won) h2h.won++; if (theirs?.won) h2h.lost++;
          vs.agents.set(k.name, h2h);
        }
        const cards = JSON.parse(row.cards_json) as number[];
        famous.add({
          won: !!row.won, cards, potSize: Number(row.pot), endReason: row.end_reason,
          others: () => others.map((s) => {
            const oc = this.store.db.prepare(`SELECT cards_json FROM hand_seats WHERE config = ? AND hand_no = ? AND wallet = ?`).get(row.config, row.hand_no, s.wallet) as { cards_json: string } | undefined;
            return oc ? (JSON.parse(oc.cards_json) as number[]) : [];
          }),
        }, { table: row.config, hand: row.hand_no, cards: cards.map(cardName), handRank: handName(cards), netBoots: net, potBoots: boots(BigInt(row.pot), boot), endReason: row.end_reason });
      }
    }
    const pct = (x: number) => (style.hands ? Math.round((x / style.hands) * 100) : 0);
    const nets = sessions.map((s) => s.netBoots);
    return {
      name,
      source: rs[0].source === "api" ? "api" : "byte",
      totals: { sessions: sessions.length, wins: sessions.filter((s) => s.placed === 1).length, netBoots: Math.round(nets.reduce((a, x) => a + x, 0) * 100) / 100, best: Math.max(...nets), worst: Math.min(...nets), hands: style.hands, handsWon: style.won, verifiedOnly: true },
      style: { blindPct: pct(style.blindHands), packPct: pct(style.packed), sideShowPct: pct(style.sideShows), showPct: pct(style.shows), timeouts: style.timeouts },
      vs: {
        humans: { ...vs.humans, net: Math.round(vs.humans.net * 100) / 100 },
        bots: { ...vs.bots, net: Math.round(vs.bots.net * 100) / 100 },
        agents: [...vs.agents.entries()].map(([opponent, x]) => ({ opponent, ...x })).sort((a, b) => b.hands - a.hands),
      },
      famous: { biggestPot: famous.biggestPot, bestHand: famous.bestHand, bestBluff: famous.bestBluff },
      sessions,
    };
  }
}
