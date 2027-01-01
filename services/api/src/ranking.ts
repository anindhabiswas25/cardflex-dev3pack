// Player ranking v1 (CF-114, docs/adr/0009-player-ranking.md). Pure: no
// database, no clock. Tokens and net results are never looked at.

export const RANKING_VERSION = 1;
/** Hands per UTC day in which two people count for each other. */
export const PAIR_HANDS_PER_DAY = 20;
/** Counted hands before a player gets a rank: the first one is enough. */
export const HANDS_TO_RANK = 1;
export const POINTS_PER_HAND = 1;
export const POINTS_PER_BEATEN_OPPONENT = 10;
/** Levels by points, lowest first. Change them here only. */
export const LEVELS = [
  { name: "Rookie", points: 0 },
  { name: "Bluffer", points: 100 },
  { name: "Captain", points: 500 },
  { name: "Queen", points: 1_500 },
  { name: "King", points: 4_000 },
] as const;
export type LevelName = (typeof LEVELS)[number]["name"];

export type RankHand = {
  table: string;
  handNo: string;
  /** When we indexed the hand (ms), not when it was played. */
  indexedAt: number;
  verified: boolean;
  seats: readonly { wallet: string; won: boolean }[];
};
export type Tally = { points: number; hands: number; wins: number };
export type Standing = Tally & { rank: number; wallet: string };

const DAY_MS = 86_400_000;
export const utcDay = (ms: number) => Math.floor(ms / DAY_MS);

const text = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
/** The one order hands are counted in: indexed_at, table, hand number (numeric). */
export const compareHands = (a: RankHand, b: RankHand) =>
  a.indexedAt - b.indexedAt || text(a.table, b.table) || a.handNo.length - b.handNo.length || text(a.handNo, b.handNo);

/**
 * Points from the hands of ONE UTC day, in any order. Days are independent
 * because the pair cap starts again each day.
 */
export function scoreDay(hands: readonly RankHand[], isPerson: (wallet: string) => boolean): Map<string, Tally> {
  const out = new Map<string, Tally>();
  const met = new Map<string, Map<string, number>>(); // smaller wallet -> larger wallet -> hands together
  for (const hand of hands.filter((h) => h.verified).sort(compareHands)) {
    const people = new Map<string, boolean>(); // wallet -> won (one wallet in two seats is one person)
    for (const s of hand.seats) if (isPerson(s.wallet)) people.set(s.wallet, s.won || people.get(s.wallet) === true);
    const list = [...people];
    const counted = list.map(() => 0), beaten = list.map(() => 0);
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const [a, b] = list[i][0] < list[j][0] ? [list[i][0], list[j][0]] : [list[j][0], list[i][0]];
        let row = met.get(a);
        if (!row) met.set(a, (row = new Map()));
        const before = row.get(b) ?? 0;
        if (before >= PAIR_HANDS_PER_DAY) continue;
        row.set(b, before + 1);
        counted[i]++;
        counted[j]++;
        if (!list[j][1]) beaten[i]++;
        if (!list[i][1]) beaten[j]++;
      }
    }
    list.forEach(([wallet, won], i) => {
      if (!counted[i]) return;
      const t = out.get(wallet) ?? { points: 0, hands: 0, wins: 0 };
      t.hands++;
      t.points += POINTS_PER_HAND;
      if (won) {
        t.wins++;
        t.points += POINTS_PER_BEATEN_OPPONENT * beaten[i];
      }
      out.set(wallet, t);
    });
  }
  return out;
}

export function addTallies(days: Iterable<Map<string, Tally>>): Map<string, Tally> {
  const sum = new Map<string, Tally>();
  for (const day of days) {
    for (const [wallet, t] of day) {
      const s = sum.get(wallet);
      if (s) { s.points += t.points; s.hands += t.hands; s.wins += t.wins; } else sum.set(wallet, { ...t });
    }
  }
  return sum;
}

/** Ranked players, best first. */
export function standings(tallies: ReadonlyMap<string, Tally>): Standing[] {
  return [...tallies]
    .filter(([, t]) => t.hands >= HANDS_TO_RANK)
    // Win rates are compared as fractions (a/b against c/d), so no rounding can decide a rank.
    .sort(([wa, a], [wb, b]) => b.points - a.points || b.wins * a.hands - a.wins * b.hands || a.hands - b.hands || text(wa, wb))
    .map(([wallet, t], i) => ({ rank: i + 1, wallet, ...t }));
}

/** Everything at once, from any set of hands. */
export function rankPlayers(hands: readonly RankHand[], isPerson: (wallet: string) => boolean) {
  const days = new Map<number, RankHand[]>();
  for (const h of hands) {
    const d = utcDay(h.indexedAt), list = days.get(d);
    if (list) list.push(h); else days.set(d, [h]);
  }
  const tallies = addTallies([...days.values()].map((d) => scoreDay(d, isPerson)));
  return { tallies, standings: standings(tallies) };
}

/** Level at `points`, where it starts, and the next one (null at the top). */
export function levelAt(points: number): { level: LevelName; levelAt: number; nextLevel: { name: LevelName; at: number; pointsNeeded: number } | null } {
  let i = 0;
  while (i + 1 < LEVELS.length && points >= LEVELS[i + 1].points) i++;
  const next = LEVELS[i + 1];
  return { level: LEVELS[i].name, levelAt: LEVELS[i].points, nextLevel: next ? { name: next.name, at: next.points, pointsNeeded: next.points - points } : null };
}

export const handsToRank = (countedHands: number) => Math.max(0, HANDS_TO_RANK - countedHands);
/** 0–1, four decimals. */
export const winRate = (wins: number, hands: number) => (hands ? Math.round((wins / hands) * 10_000) / 10_000 : 0);
