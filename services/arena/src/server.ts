// HTTP API that Byte calls (docs/byte-arena-plan.md §7). Every answer is the
// full state JSON; a refused move comes back as `state.error` in words (200),
// so the agent reads why and recovers. Auth: `Authorization: Bearer <apiKey>`
// from the start call. Only public, non-secret fields leave this server.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { Arena, ArenaError, type Companions } from "./arena.ts";
import { isMode } from "./view.ts";

const MAX_BODY = 4_096;
const MAX_WAIT_MS = 9_000; // Byte gives each call 12 s

type Json = Record<string, unknown> | unknown[];

async function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > MAX_BODY) throw new ArenaError(413, "request body too large");
    chunks.push(c as Buffer);
  }
  if (!size) return {};
  try {
    const v = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    return v && typeof v === "object" && !Array.isArray(v) ? v : {};
  } catch { throw new ArenaError(400, "the body must be JSON"); }
}

/** Per key: at most 8 calls per second (an agent needs ~1; protects the PER and the keeper). */
function limiter() {
  const hits = new Map<string, number[]>();
  return (key: string) => {
    const now = Date.now();
    const h = (hits.get(key) ?? []).filter((t) => now - t < 1_000);
    h.push(now);
    hits.set(key, h);
    if (hits.size > 10_000) hits.clear();
    return h.length <= 8;
  };
}

/** At most `n` hits per key per hour (agent registration). */
function hourly(n: number) {
  const hits = new Map<string, number[]>();
  return (key: string) => {
    const now = Date.now();
    const h = (hits.get(key) ?? []).filter((t) => now - t < 3_600_000);
    if (h.length >= n) return false;
    h.push(now);
    hits.set(key, h);
    if (hits.size > 10_000) hits.clear();
    return true;
  };
}
// Behind nginx the client address is the LAST X-Forwarded-For entry (nginx
// appends it; earlier entries come from the client and can be forged). The
// gateway listens on 127.0.0.1 only, so the header always comes via nginx.
const clientIp = (req: IncomingMessage) => String(req.headers["x-forwarded-for"] ?? "").split(",").map((x) => x.trim()).filter(Boolean).pop() || req.socket.remoteAddress || "?";

export function arenaHandler(arena: Arena, companions: () => Companions = () => ({ tables: [], bots: [] })) {
  const allow = limiter();
  const allowRegister = hourly(5);
  const auth = (req: IncomingMessage) => {
    const m = /^Bearer\s+(\S+)$/i.exec(String(req.headers.authorization ?? ""));
    const run = m ? arena.store.runByKey(m[1]) : undefined;
    if (!run) throw new ArenaError(401, "missing or unknown api key (Authorization: Bearer <apiKey> from the start call)");
    if (!allow(run.run_id)) throw new ArenaError(429, "too many calls: at most 8 per second");
    return run;
  };
  const waitMs = (url: URL) => Math.min(MAX_WAIT_MS, Math.max(0, Number(url.searchParams.get("wait") ?? 0) * 1000 || 0));

  return async (req: IncomingMessage, url: URL): Promise<{ status: number; body: Json }> => {
    const p = url.pathname.replace(/\/+$/, "");
    const m = req.method ?? "GET";
    if (m === "GET" && p === "/health") return { status: 200, body: { ok: true } };
    // CF-104 bring your own agent: register a name, get its agent key (once).
    if (m === "POST" && p === "/v1/agents") {
      const b = await readBody(req);
      if (!allowRegister(clientIp(req))) throw new ArenaError(429, "too many registrations from here: try again in an hour");
      return { status: 200, body: { ...arena.registerAgent(String(b.name ?? "")), note: "Keep this key secret: it's shown once and it is your agent's name. Send it as X-Agent-Key when you start a game." } };
    }
    if (m === "POST" && p === "/v1/runs") {
      const b = await readBody(req);
      const agentKey = String(req.headers["x-agent-key"] ?? b.agentKey ?? "").trim() || undefined;
      if (!allow(`start:${clientIp(req)}`)) throw new ArenaError(429, "too many starts");
      const mode = b.mode === undefined || b.mode === "" ? undefined : b.mode;
      if (mode !== undefined && !isMode(mode)) throw new ArenaError(400, 'mode must be "arena"');
      const r = await arena.open({
        callsign: String(b.callsign ?? b.agentName ?? ""), startKey: b.startKey === undefined ? undefined : String(b.startKey), agentKey, world: b.world === undefined ? "" : String(b.world),
        hands: b.hands as number, agents: b.agents as number, bots: b.bots as number, mode,
      });
      // The state's fields at the top level too: Byte reads multi.worldId, the
      // roster and the lobby's "waiting" straight from the start response.
      return { status: 200, body: { ...r.state, runId: r.runId, apiKey: r.apiKey, watchKey: r.watchKey, state: r.state } };
    }
    if (m === "GET" && p === "/v1/state") return { status: 200, body: await arena.state(auth(req).run_id, waitMs(url)) };
    if (m === "POST" && p === "/v1/wait") {
      const run = auth(req);
      await readBody(req);
      return { status: 200, body: await arena.state(run.run_id, MAX_WAIT_MS - 500) };
    }
    if (m === "POST" && p === "/v1/act") {
      const run = auth(req);
      const b = await readBody(req);
      // Optional for Byte (a human on its button pad has no turnSeq): missing,
      // empty or an unfilled "{{expectedSeq}}" placeholder = no stale check.
      const rawSeq = b.expectedSeq;
      const seq = rawSeq === undefined || rawSeq === null || rawSeq === "" || (typeof rawSeq === "string" && rawSeq.includes("{{")) ? undefined : Number(rawSeq);
      if (seq !== undefined && !Number.isInteger(seq)) throw new ArenaError(400, "expectedSeq must be the integer turnSeq from the state");
      return { status: 200, body: await arena.act(run.run_id, String(b.move ?? ""), b.size === undefined || (typeof b.size === "string" && b.size.includes("{{")) ? undefined : String(b.size), seq) };
    }
    if (m === "POST" && p === "/v1/leave") {
      const run = auth(req);
      await readBody(req);
      return { status: 200, body: await arena.leave(run.run_id) };
    }
    // Public (no auth): the arena hub and each world's live feed (CF-097).
    if (m === "GET" && p === "/v1/public/worlds") return { status: 200, body: arena.worlds() };
    // Public (no auth): house bots keeping lone players company at the player tables, so pages can mark them BOT.
    if (m === "GET" && p === "/v1/public/companions") return { status: 200, body: companions() };
    const wf = /^\/v1\/public\/worlds\/([\w-]{1,40})$/.exec(p);
    if (m === "GET" && wf) {
      // CF-113: ?run=<runId>&k=<watchKey> adds that run's own seen cards; the key is required (run ids are public).
      const run = url.searchParams.get("run"), k = url.searchParams.get("k");
      const watch = run && k && /^[\w-]{1,40}$/.test(run) && /^[\w-]{1,80}$/.test(k) ? { runId: run, key: k } : undefined;
      const f = arena.feed(wf[1], watch);
      return f ? { status: 200, body: f } : { status: 404, body: { error: "unknown world" } };
    }
    // Public (no auth): which world and seat a run is (the watch page, A5).
    const pub = /^\/v1\/public\/runs\/([\w-]{1,40})$/.exec(p);
    if (m === "GET" && pub) {
      const r = arena.publicRun(pub[1]);
      return r ? { status: 200, body: r } : { status: 404, body: { error: "unknown run" } };
    }
    return { status: 404, body: { error: "not found" } };
  };
}

export function startServer(arena: Arena, port: number, host = "127.0.0.1", companions?: () => Companions): Promise<Server> {
  const handle = arenaHandler(arena, companions);
  const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    let status = 500, body: Json = { error: "internal error" };
    try {
      const url = new URL(req.url ?? "/", "http://localhost");
      ({ status, body } = await handle(req, url));
    } catch (e) {
      if (e instanceof ArenaError) { status = e.status; body = { error: e.message }; }
      else console.error("arena request failed");
    }
    res.writeHead(status, {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...(req.url?.startsWith("/v1/public/") ? { "access-control-allow-origin": "*" } : {}),
    });
    res.end(JSON.stringify(body));
  });
  server.requestTimeout = 15_000;
  return new Promise((resolve) => server.listen(port, host, () => resolve(server)));
}
