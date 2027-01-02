// HTTP API (CF-018). JSON only; amounts are lamport strings. Read-only, except
// that a wallet can save its own profile (POST /profiles, CF-115).
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { Store } from "./store.ts";
import { PublicKey } from "@solana/web3.js";
import type { AgentRecords } from "./agents.ts";
import type { PlayerBoard } from "./board.ts";
import { LOOKUP_MAX, SaveLimit, type Profiles } from "./profiles.ts";

type Json = Record<string, unknown> | unknown[];

const isWallet = (s: string) => { try { return new PublicKey(s).toBase58() === s; } catch { return false; } };
const wholeNumber = (s: string | null, fallback: number) => (s !== null && /^\d{1,9}$/.test(s) ? Number(s) : fallback);
/** These read the player board, which has to be brought up to date first. */
const usesBoard = (url: URL) => /^\/(leaderboard|players\/[^/]+\/card)\/?$/.test(url.pathname);

export function apiHandler(store: Store, agents?: AgentRecords, board?: PlayerBoard, profiles?: Profiles) {
  const withProfile = <T extends { wallet: string }>(x: T) => (profiles ? { ...x, profile: profiles.get(x.wallet) } : x);
  const tableView = (t: NonNullable<ReturnType<Store["table"]>>) => ({
    config: t.config, authority: t.authority, tableId: t.table_id, maxSeats: t.max_seats,
    status: t.status === 1 ? "active" : t.status === 2 ? "refunded" : "unknown", live: t.live === 1,
    boot: t.boot, buyIn: { min: t.min_buy_in, max: t.max_buy_in }, rake: { bps: t.rake_bps, cap: t.rake_cap },
    seated: t.seated, openSeats: Math.max(0, t.max_seats - t.seated), phase: t.phase, handNo: t.hand_no,
    seats: JSON.parse(t.seats_json), lastSyncTime: t.last_sync_time, updatedAt: t.updated_at,
  });
  const handView = (h: NonNullable<ReturnType<Store["hand"]>>) => ({
    table: h.config, handNo: h.hand_no, endReason: h.end_reason, winners: JSON.parse(h.winners_json), pot: h.pot, rake: h.rake,
    verified: h.verified === 1, seats: store.handSeats(h.config, h.hand_no).map((x) => ({
      seat: x.seat, wallet: x.wallet, startStack: x.start_stack, bet: x.contributed, payout: x.payout, net: x.net, cards: JSON.parse(x.cards_json), won: x.won === 1,
    })), indexedAt: h.indexed_at,
  });

  return (method: string, url: URL): { status: number; body: Json } => {
    if (method !== "GET") return { status: 405, body: { error: "read-only API" } };
    const p = url.pathname.split("/").filter(Boolean);
    const limit = Math.min(200, Math.max(1, Number(url.searchParams.get("limit") ?? 50) || 50));
    if (p.length === 1 && p[0] === "health") return { status: 200, body: { ok: true } };
    if (p[0] === "tables" && p.length === 1) return { status: 200, body: store.tables().map(tableView) };
    if (p[0] === "tables" && p.length === 2) {
      const t = store.table(p[1]);
      return t ? { status: 200, body: tableView(t) } : { status: 404, body: { error: "unknown table" } };
    }
    if (p[0] === "tables" && p.length === 3 && p[2] === "hands") {
      // ?from=&to= (hand numbers): one arena world's hands, oldest first.
      const from = url.searchParams.get("from"), to = url.searchParams.get("to");
      if (from !== null && /^\d{1,19}$/.test(from) && (to === null || /^\d{1,19}$/.test(to))) {
        return { status: 200, body: store.handsBetween(p[1], BigInt(from), to === null ? 2n ** 62n : BigInt(to), limit).map(handView) };
      }
      return { status: 200, body: store.hands(p[1], limit).map(handView) };
    }
    if (p[0] === "hands" && p.length === 3) {
      const h = store.hand(p[1], p[2]);
      if (!h) return { status: 404, body: { error: "unknown hand" } };
      return { status: 200, body: { ...handView(h), record: JSON.parse(h.record_json), checks: JSON.parse(h.verify_json) } };
    }
    if (p[0] === "players" && p.length === 2) {
      const totals = store.playerTotals(p[1]);
      return {
        status: 200,
        body: {
          wallet: p[1], handsPlayed: totals.hands, handsWon: totals.won, net: store.playerNet(p[1]).toString(),
          recent: store.playerHands(p[1], limit).map((x) => ({ table: x.config, handNo: x.hand_no, seat: x.seat, net: x.net, won: x.won === 1, endReason: x.end_reason, verified: x.verified === 1, cards: JSON.parse(x.cards_json),
            // CF-107: the other wallets at the hand (public), e.g. to mark hands with Byte.
            others: store.handSeats(x.config, x.hand_no).map((o) => o.wallet).filter((w) => w !== p[1]) })),
        },
      };
    }
    // CF-114: player ranking (ADR 0009).
    if (board && p[0] === "leaderboard" && p.length === 1) {
      const page = board.leaderboard(Math.min(100, Math.max(1, wholeNumber(url.searchParams.get("limit"), 50))), wholeNumber(url.searchParams.get("offset"), 0), url.searchParams.get("period") === "month" ? "month" : "all");
      return page ? { status: 200, body: { ...page, rows: page.rows.map(withProfile) } } : { status: 503, body: { error: board.paused! } };
    }
    if (board && p[0] === "players" && p.length === 3 && p[2] === "card") {
      if (!isWallet(p[1])) return { status: 400, body: { error: "not a wallet address" } };
      const card = board.card(p[1]);
      return card ? { status: 200, body: withProfile(card) } : { status: 503, body: { error: board.paused! } };
    }
    // CF-115: names and looks for some wallets; those without one are left out.
    if (profiles && p[0] === "profiles" && p.length === 1) {
      const ask = [...new Set((url.searchParams.get("wallets") ?? "").split(",").filter(Boolean))];
      if (ask.length > LOOKUP_MAX) return { status: 400, body: { error: `at most ${LOOKUP_MAX} wallets` } };
      return { status: 200, body: Object.fromEntries(ask.map((w) => [w, profiles.get(w)]).filter(([, x]) => x)) };
    }
    // CF-098: Byte agent records (from verified hands; needs CARDFLEX_ARENA_DB).
    if (p[0] === "agents" && agents?.enabled) {
      if (p.length === 1) return { status: 200, body: agents.list() };
      if (p.length === 2 && p[1] === "wallets") return { status: 200, body: agents.wallets() };
      if (p.length === 2) {
        const src = url.searchParams.get("source");
        const r = agents.record(decodeURIComponent(p[1]), src === "api" || src === "byte" ? src : undefined);
        return r ? { status: 200, body: r } : { status: 404, body: { error: "unknown agent" } };
      }
    }
    return { status: 404, body: { error: "not found" } };
  };
}

/** Reads a small JSON body; null if it's too big, too slow or not JSON. */
async function readJson(req: IncomingMessage, max = 4_096): Promise<unknown> {
  const parts: Buffer[] = [];
  let size = 0;
  req.setTimeout(5_000, () => req.destroy());
  try {
    for await (const c of req) { size += (c as Buffer).length; if (size > max) return null; parts.push(c as Buffer); }
    return JSON.parse(Buffer.concat(parts).toString("utf8"));
  } catch { return null; }
}
/** The caller's address: nginx on this machine adds it as the last X-Forwarded-For entry. */
function callerOf(req: IncomingMessage): string {
  const peer = req.socket.remoteAddress ?? "";
  const sent = String(req.headers["x-forwarded-for"] ?? "").split(",").at(-1)!.trim();
  return /^(::ffff:)?127\.|^::1$/.test(peer) && sent ? sent : peer;
}

export function startServer(store: Store, port: number, host = "127.0.0.1", agents?: AgentRecords, board?: PlayerBoard, profiles?: Profiles): Promise<Server> {
  const handle = apiHandler(store, agents, board, profiles), limit = new SaveLimit();
  const savesProfile = async (req: IncomingMessage): Promise<{ status: number; body: Json }> => {
    if (!limit.allow(callerOf(req))) return { status: 429, body: { error: "Too many tries. Wait a minute." } };
    const body = await readJson(req);
    if (body === null) return { status: 400, body: { error: "That request can't be read." } };
    // Without the list of bots and agents, anyone could take their names: save nothing until it can be read.
    let bots: { wallet: string; name: string }[];
    try { bots = agents?.known() ?? []; } catch (e) {
      console.error("profile not saved: the list of bots can't be read:", String((e as Error).message ?? e));
      return { status: 503, body: { error: "Profiles can't be saved right now. Try again later." } };
    }
    return profiles!.save(body, bots);
  };
  const server = createServer(async (req, res) => {
    // Never let one request crash the process (security review of CF-018):
    // a malformed URL is a 400, any handler error a 500.
    let status = 500, body: Json = { error: "internal error" };
    let url: URL | null = null;
    try {
      url = new URL(req.url ?? "/", "http://localhost");
    } catch {
      status = 400;
      body = { error: "bad request" };
    }
    if (url) {
      try {
        const saves = profiles && url.pathname === "/profiles";
        if (saves && req.method === "OPTIONS") {
          res.writeHead(204, { "access-control-allow-origin": "*", "access-control-allow-methods": "GET, POST", "access-control-allow-headers": "content-type", "access-control-max-age": "86400" });
          return void res.end();
        }
        if (saves && req.method === "POST") ({ status, body } = await savesProfile(req));
        else {
          if (board && usesBoard(url)) await board.ready();
          ({ status, body } = handle(req.method ?? "GET", url));
        }
      } catch (e) {
        console.error("request failed:", req.method, req.url, String((e as Error).message ?? e));
      }
    }
    res.writeHead(status, { "content-type": "application/json", "access-control-allow-origin": "*", "cache-control": "no-store" });
    res.end(JSON.stringify(body));
  });
  return new Promise((ok) => server.listen(port, host, () => ok(server)));
}
