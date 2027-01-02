// Player board (CF-114): ranking v1 (ranking.ts) kept in memory over the hands
// table. New hands are found by looking at the database itself, because the
// keeper's process writes there too. Work is cut into slices that give the
// event loop back, so a rebuild never holds up other requests for long.
import type { AgentRecords } from "./agents.ts";
import { FamousHands, boots, cardName, handName } from "./famous.ts";
import { HANDS_TO_RANK, addTallies, compareHands, handsToRank, levelAt, scoreDay, standings, utcDay, winRate, type RankHand, type Standing, type Tally } from "./ranking.ts";
import type { Store } from "./store.ts";

/** Look for new hands at most this often. */
const REFRESH_MS = 15_000;
/** Work this long, then let other requests run. */
const SLICE_MS = 25;
const ROWS = 250;

type BetStyle = "blind" | "seen";
type Seat = { wallet: string; won: boolean; cards: number[]; firstBet: BetStyle | null };
type Hand = Omit<RankHand, "seats"> & { seats: Seat[]; endReason: string; potBoots: number };
type HandRef = { table: string; hand: string; cards: string[]; cardIds: number[]; handRank: string | null; potBoots: number; endReason: string };
type Ranking = { rows: Standing[]; rankOf: Map<string, number>; tallies: Map<string, Tally> };
export type Period = "all" | "month";
type Snapshot = {
  all: Ranking;
  /** The calendar month (UTC) that `day` is in. `before`: ranks up to a week ago, for "up 3 this week". */
  month: Ranking & { start: number; end: number; before: Map<string, number> };
  day: number; updatedAt: number;
};
const DAY_MS = 86_400_000;
const ranking = (days: Iterable<Map<string, Tally>>): Ranking => {
  const tallies = addTallies(days), rows = standings(tallies);
  return { tallies, rows, rankOf: new Map(rows.map((r) => [r.wallet, r.rank])) };
};

/** The player's first bet of the hand: before or after looking at their cards. */
function firstBet(actions: Buffer, seat: number): BetStyle | null {
  let seen = false;
  for (const b of actions) {
    if (b >> 4 !== seat) continue;
    const code = (b >> 1) & 7;
    if (code === 0) seen = true;
    if (code === 1) return seen ? "seen" : "blind";
  }
  return null;
}
const pause = () => new Promise<void>((ok) => setImmediate(ok));

export class PlayerBoard {
  private readonly store: Store;
  private readonly agents?: AgentRecords;
  private readonly refreshMs: number;
  private readonly from: number;
  private readonly now: () => number;
  private days = new Map<number, { hands: Hand[]; tallies: Map<string, Tally> }>();
  private byWallet = new Map<string, Hand[]>();
  /** Days with hands that aren't scored yet (kept if a refresh fails half way). */
  private dirty = new Set<number>();
  private lastRow = 0;
  private handCount = 0;
  private bots: Set<string> | null = null;
  private botError: string | null = null;
  private warned = false;
  private snap: Snapshot | null = null;
  private cards = new Map<string, ReturnType<PlayerBoard["buildCard"]>>();
  private checkedAt = -Infinity;
  private running: Promise<void> | null = null;

  constructor(store: Store, agents?: AgentRecords, refreshMs = REFRESH_MS, o: { /** Hands indexed before this (ms) never count for rank. */ from?: number; now?: () => number } = {}) {
    this.store = store;
    this.agents = agents;
    this.refreshMs = refreshMs;
    this.from = o.from ?? 0;
    this.now = o.now ?? Date.now;
  }

  /** Why there is no ranking right now, or null. */
  get paused(): string | null { return this.snap ? null : this.botError ? "ranking is paused: the list of bots can't be read" : "ranking isn't ready yet"; }

  /** Brings the board up to date if it's time to look. Never throws. */
  refresh(): Promise<void> {
    if (this.running) return this.running;
    if (performance.now() - this.checkedAt < this.refreshMs) return Promise.resolve();
    this.checkedAt = performance.now();
    this.running = this.update()
      .catch((e) => console.error("player board: refresh failed:", String((e as Error).message ?? e)))
      .finally(() => { this.running = null; });
    return this.running;
  }
  /** For requests: wait for the first board, but not for a long re-score when there is one to show. */
  async ready(): Promise<void> {
    const work = this.refresh();
    if (!this.snap) return work;
    let timer: NodeJS.Timeout | undefined;
    await Promise.race([work, new Promise((ok) => { timer = setTimeout(ok, 30); })]);
    clearTimeout(timer);
  }

  private readBots(): Set<string> | null {
    if (!this.agents?.configured) {
      if (!this.warned) console.warn("player board: no arena database configured, so no bot or agent is known and every wallet is ranked as a person");
      this.warned = true;
      return new Set();
    }
    try {
      const known = this.agents.knownWallets();
      if (this.botError) console.log("player board: the list of bots can be read again");
      this.botError = null;
      return known;
    } catch (e) {
      const why = String((e as Error).message ?? e);
      if (why !== this.botError) console.error(`player board: CAN'T READ THE LIST OF BOTS (${why}); ${this.bots ? "using the last list that was read" : "ranking is paused, so bots are never ranked as people"}`);
      this.botError = why;
      return this.bots;
    }
  }

  private async update() {
    const bots = this.readBots();
    if (!bots) return;
    const botsChanged = !this.bots || bots.size !== this.bots.size || [...bots].some((w) => !this.bots!.has(w));
    const now = this.store.db.prepare("SELECT COUNT(*) AS n, COALESCE(MAX(rowid), 0) AS last FROM hands").get() as { n: number; last: number };
    // Hands are only ever added. Anything else (a replaced file, VACUUM) means: read it all again.
    const added = now.last > this.lastRow ? (this.store.db.prepare("SELECT COUNT(*) AS n FROM hands WHERE rowid > ?").get(this.lastRow) as { n: number }).n : 0;
    if (now.last < this.lastRow || now.n !== this.handCount + added) {
      this.days.clear();
      this.byWallet.clear();
      this.dirty.clear();
      this.lastRow = this.handCount = 0;
    }
    const today = utcDay(this.now());
    if (this.snap && !botsChanged && now.n === this.handCount && this.snap.day === today) return;
    await this.readHands(now.last);
    const isPerson = (w: string) => !bots.has(w);
    let t0 = performance.now();
    for (const [day, d] of this.days) {
      if (!botsChanged && !this.dirty.has(day)) continue;
      d.tallies = scoreDay(this.from ? d.hands.filter((h) => h.indexedAt >= this.from) : d.hands, isPerson);
      if (performance.now() - t0 > SLICE_MS) { await pause(); t0 = performance.now(); }
    }
    await pause();
    const all = ranking([...this.days.values()].map((d) => d.tallies));
    await pause();
    const date = new Date(today * DAY_MS), start = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1), end = Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1);
    const daysTo = (last: number) => [...this.days].filter(([day]) => day >= utcDay(start) && day <= last).map(([, d]) => d.tallies);
    const month = ranking(daysTo(utcDay(end) - 1));
    const weekAgo = Math.max(utcDay(start), today - 7), before = weekAgo < today ? ranking(daysTo(weekAgo)).rankOf : new Map<string, number>();
    this.dirty.clear();
    this.bots = bots;
    this.snap = { all, month: { ...month, start, end, before }, day: today, updatedAt: Date.now() };
    this.cards.clear();
  }

  /** Reads hands up to rowid `to`. */
  private async readHands(to: number) {
    const q = this.store.db.prepare(`SELECT h.rowid AS id, h.config, h.hand_no, h.end_reason, h.pot, h.indexed_at, h.verified,
        json_extract(h.record_json, '$.game.boot') AS boot, json_extract(h.record_json, '$.game.actions') AS actions
      FROM hands h WHERE h.rowid > ? AND h.rowid <= ? ORDER BY h.rowid LIMIT ${ROWS}`);
    const seatsOf = this.store.db.prepare("SELECT seat, wallet, won, cards_json FROM hand_seats WHERE config = ? AND hand_no = ? ORDER BY seat");
    const names = new Map<string, string>(); // one string per address, not one per hand
    const same = (s: string) => names.get(s) ?? (names.set(s, s), s);
    let t0 = performance.now();
    for (;;) {
      const rows = q.all(this.lastRow, to) as { id: number; config: string; hand_no: string; end_reason: string; pot: string; indexed_at: number; verified: number; boot: string | null; actions: string | null }[];
      for (const r of rows) {
        this.lastRow = r.id;
        this.handCount++;
        if (r.verified !== 1) continue;
        const actions = Buffer.from(r.actions ?? "", "hex");
        const hand: Hand = {
          table: same(r.config), handNo: r.hand_no, indexedAt: r.indexed_at, verified: true, endReason: r.end_reason, potBoots: boots(BigInt(r.pot), BigInt(r.boot ?? 0)),
          seats: (seatsOf.all(r.config, r.hand_no) as { seat: number; wallet: string; won: number; cards_json: string }[]).map((s) => ({
            wallet: same(s.wallet), won: s.won === 1, cards: JSON.parse(s.cards_json) as number[], firstBet: firstBet(actions, s.seat),
          })),
        };
        const day = utcDay(hand.indexedAt), d = this.days.get(day);
        if (d) d.hands.push(hand); else this.days.set(day, { hands: [hand], tallies: new Map() });
        this.dirty.add(day);
        for (const w of new Set(hand.seats.map((s) => s.wallet))) {
          const list = this.byWallet.get(w);
          if (list) list.push(hand); else this.byWallet.set(w, [hand]);
        }
      }
      if (rows.length < ROWS) return;
      if (performance.now() - t0 > SLICE_MS) { await pause(); t0 = performance.now(); }
    }
  }

  /** One page of ranked players; null while ranking is paused. */
  leaderboard(limit: number, offset: number, period: Period = "all") {
    if (!this.snap) return null;
    const { rows } = this.snap[period], levels = this.snap.all.tallies;
    return {
      total: rows.length, updatedAt: this.snap.updatedAt, period, ...(period === "month" ? { start: this.snap.month.start, end: this.snap.month.end } : {}),
      rows: rows.slice(offset, offset + limit).map((r) => ({
        rank: r.rank, wallet: r.wallet, points: r.points, level: levelAt(levels.get(r.wallet)!.points).level, hands: r.hands, wins: r.wins, winRate: winRate(r.wins, r.hands),
        lastPlayedAt: this.byWallet.get(r.wallet)!.reduce((t, h) => Math.max(t, h.indexedAt), 0),
      })),
    };
  }

  /** One player's card; null while ranking is paused. */
  card(wallet: string) {
    if (!this.snap) return null;
    const hit = this.cards.get(wallet);
    if (hit) return hit;
    const card = this.buildCard(this.snap, wallet);
    // Empty cards aren't kept: anyone can ask for any address.
    if (card.verifiedHands) this.cards.set(wallet, card);
    return card;
  }

  private buildCard(snap: Snapshot, wallet: string) {
    const none = { points: 0, hands: 0, wins: 0 }, t = snap.all.tallies.get(wallet) ?? none;
    const m = snap.month.tallies.get(wallet) ?? none, mRank = snap.month.rankOf.get(wallet) ?? null, was = snap.month.before.get(wallet);
    const above = mRank && mRank > 1 ? snap.month.rows[mRank - 2] : null;
    const hands = (this.byWallet.get(wallet) ?? []).sort(compareHands);
    const famous = new FamousHands<HandRef>();
    let verifiedWins = 0, streak = 0, blind = 0, seen = 0;
    for (const h of hands) {
      const mine = h.seats.filter((s) => s.wallet === wallet);
      const won = mine.some((s) => s.won);
      if (won) verifiedWins++;
      streak = won ? streak + 1 : 0;
      for (const s of mine) {
        if (s.firstBet === "blind") blind++;
        if (s.firstBet === "seen") seen++;
        famous.add(
          { won: s.won, cards: s.cards, potSize: h.potBoots, endReason: h.endReason, others: () => h.seats.filter((o) => o.wallet !== wallet).map((o) => o.cards) },
          { table: h.table, hand: h.handNo, cards: s.cards.map(cardName), cardIds: s.cards, handRank: handName(s.cards), potBoots: h.potBoots, endReason: h.endReason },
        );
      }
    }
    return {
      wallet,
      /** False for AI agents and house bots: they are never ranked. */
      person: !this.bots!.has(wallet),
      rank: snap.all.rankOf.get(wallet) ?? null, rankedPlayers: snap.all.rows.length, handsToRank: handsToRank(t.hands), handsNeeded: HANDS_TO_RANK,
      month: {
        rank: mRank, rankedPlayers: snap.month.rows.length, points: m.points, hands: m.hands, wins: m.wins, winRate: winRate(m.wins, m.hands),
        /** Places gained in the last 7 days (less: lost); null if they weren't ranked then. */
        moved: mRank && was ? was - mRank : null,
        /** The player just above and the points that pass them. */
        next: above ? { rank: above.rank, points: above.points - m.points + 1 } : null,
        start: snap.month.start, end: snap.month.end,
      },
      points: t.points, ...levelAt(t.points),
      countedHands: t.hands, wins: t.wins, winRate: winRate(t.wins, t.hands),
      verifiedHands: hands.length, verifiedWins,
      bestHand: famous.bestHand, biggestPot: famous.biggestPot,
      bestBluff: famous.bestBluff && { ...famous.bestBluff, beatIds: famous.beatCards },
      style: blind + seen === 0 ? null : blind >= seen ? ("blind" as const) : ("seen" as const), streak,
      firstPlayedAt: hands[0]?.indexedAt ?? null, lastPlayedAt: hands.at(-1)?.indexedAt ?? null, updatedAt: snap.updatedAt,
    };
  }
}
