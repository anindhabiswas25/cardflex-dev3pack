// The indexer API (services/api, ADR 0006); profiles are saved in lib/profile.ts. Amounts are lamport strings.
import { API_URL } from "./env";

export type ApiSeat = { seat: number; wallet: string; startStack: string; bet: string; payout: string; net: string; cards: number[]; won: boolean };
export type ApiHand = { table: string; handNo: string; endReason: string; winners: number[]; pot: string; rake: string; verified: boolean; seats: ApiSeat[]; indexedAt: number };
export type ApiHandFull = ApiHand & { record: object; checks: { name: string; status: string; detail: string }[] };
export type ApiPlayer = {
  wallet: string; handsPlayed: number; handsWon: number; net: string;
  recent: { table: string; handNo: string; seat: number; net: string; won: boolean; endReason: string; verified: boolean; cards: number[]; others?: string[] }[];
};

async function get<T>(path: string): Promise<T | null> {
  try {
    const r = await fetch(`${API_URL}${path}`, { cache: "no-store", signal: AbortSignal.timeout(8_000) });
    return r.ok ? ((await r.json()) as T) : null;
  } catch {
    return null; // API offline: callers show what the chain alone can tell
  }
}

/** CF-098: a Byte agent on the board (verified hands only). */
export type ApiAgentRow = { name: string; source?: "byte" | "api"; sessions: number; wins: number; netBoots: number; best: number; hands: number; lastAt: number | null };
export type ApiFamousHand = { table: string; hand: string; cards: string[]; handRank: string | null; netBoots: number; potBoots: number; endReason: string; beat?: string[]; beatRank?: string };
export type ApiAgent = {
  name: string;
  totals: { sessions: number; wins: number; netBoots: number; best: number; worst: number; hands: number; handsWon: number; verifiedOnly: boolean };
  style: { blindPct: number; packPct: number; sideShowPct: number; showPct: number; timeouts: number };
  vs: { humans: { hands: number; won: number; net: number }; bots: { hands: number; won: number; net: number }; agents: { opponent: string; hands: number; won: number; lost: number }[] };
  famous: { biggestPot: ApiFamousHand | null; bestHand: ApiFamousHand | null; bestBluff: ApiFamousHand | null };
  sessions: { runId: string; world: string; table: string | null; mode: string | null; hands: number; netBoots: number; placed: number | null; endReason: string | null; endedAt: number | null }[];
};

/** CF-114: player ranks (docs/adr/0009-player-ranking.md). Times are when a hand was indexed. */
export type LevelName = "Rookie" | "Bluffer" | "Captain" | "Queen" | "King";
/** CF-115: a player's public name and look (docs/adr/0010-player-profiles.md). `avatar`: 1-8; null = the default. */
export type ApiProfile = { name: string | null; avatar: number | null; updatedAt: number };
/** The calendar month (UTC), counted on its own. `moved`: places gained in 7 days. */
export type ApiMonth = { rank: number | null; rankedPlayers: number; points: number; hands: number; wins: number; winRate: number; moved: number | null; next: { rank: number; points: number } | null; start: number; end: number };
export type ApiRankRow = { profile?: ApiProfile | null; rank: number; wallet: string; points: number; level: LevelName; hands: number; wins: number; winRate: number; lastPlayedAt: number };
export type ApiLeaderboard = { total: number; updatedAt: number; period: "all" | "month"; start?: number; end?: number; rows: ApiRankRow[] };
export type ApiCardHand = { table: string; hand: string; cards: string[]; cardIds: number[]; handRank: string | null; potBoots: number; endReason: string };
export type ApiCard = {
  profile?: ApiProfile | null; month: ApiMonth;
  wallet: string; person: boolean; rank: number | null; rankedPlayers: number; handsToRank: number; handsNeeded: number;
  points: number; level: LevelName; levelAt: number; nextLevel: { name: LevelName; at: number; pointsNeeded: number } | null;
  countedHands: number; wins: number; winRate: number; verifiedHands: number; verifiedWins: number;
  bestHand: ApiCardHand | null; biggestPot: ApiCardHand | null; bestBluff: (ApiCardHand & { beat: string[]; beatRank: string; beatIds: number[] }) | null;
  style: "blind" | "seen" | null; streak: number; firstPlayedAt: number | null; lastPlayedAt: number | null; updatedAt: number;
};

export const api = {
  leaderboard: (limit = 50, offset = 0, period: "all" | "month" = "all") => get<ApiLeaderboard>(`/leaderboard?limit=${limit}&offset=${offset}&period=${period}`),
  /** CF-115: wallet -> profile, for at most 50 wallets; those without one are left out. */
  profiles: (wallets: string[]) => get<Record<string, ApiProfile>>(`/profiles?wallets=${wallets.join(",")}`),
  card: (wallet: string) => get<ApiCard>(`/players/${wallet}/card`),
  player: (wallet: string, limit = 50) => get<ApiPlayer>(`/players/${wallet}?limit=${limit}`),
  tableHands: (config: string, limit = 20) => get<ApiHand[]>(`/tables/${config}/hands?limit=${limit}`),
  /** One arena world's hands (hand numbers from..to), oldest first. */
  handsBetween: (config: string, from: string, to: string | null, limit = 100) => get<ApiHand[]>(`/tables/${config}/hands?from=${from}${to ? `&to=${to}` : ""}&limit=${limit}`),
  hand: (config: string, handNo: string) => get<ApiHandFull>(`/hands/${config}/${handNo}`),
  health: () => get<{ ok: boolean }>(`/health`),
  agents: () => get<ApiAgentRow[]>(`/agents`),
  agentWallets: () => get<{ wallet: string; kind: "agent" | "bot"; name: string }[]>(`/agents/wallets`),
  agent: (name: string, source?: "byte" | "api") => get<ApiAgent>(`/agents/${encodeURIComponent(name)}${source ? `?source=${source}` : ""}`),
};

/**
 * CF-107: wallet -> AI agent name (house bots excluded), to mark hands played
 * with Byte. Loaded once per page; empty when the API has no arena records.
 */
let agentWalletsP: Promise<Map<string, string>> | null = null;
export function agentWallets(): Promise<Map<string, string>> {
  agentWalletsP ??= api.agentWallets().then((ws) => new Map((ws ?? []).filter((w) => w.kind === "agent").map((w) => [w.wallet, w.name])));
  return agentWalletsP;
}

/** CF-104: wallet -> who sat there (AI agents and house bots; anyone else is a person). */
export type Who = { name: string; kind: "agent" | "bot" | "human" };
let walletNamesP: Promise<Map<string, Who>> | null = null;
export function walletNames(): Promise<Map<string, Who>> {
  walletNamesP ??= api.agentWallets().then((ws) => new Map((ws ?? []).map((w) => [w.wallet, { name: w.name, kind: w.kind }])));
  return walletNamesP;
}
export const whoIs = (names: Map<string, Who>, wallet: string): Who => names.get(wallet) ?? { name: `Player ${wallet.slice(0, 4)}`, kind: "human" };
