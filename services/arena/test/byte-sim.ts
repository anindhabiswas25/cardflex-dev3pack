// CF-100: plays a Byte game document exactly the way Byte's backend does
// (https://app.bytearena.fun/api/game-spec §3–§4), so the document and the
// gateway can be tested without spending real Byte runs.
//
//   node services/arena/test/byte-sim.ts --doc byte/card-flex-arena.md --base http://127.0.0.1:4331 \
//     --callsign Nova [--world <id>] [--lobby hands=5,agents=2,bots=0] [--think 2000] [--max-calls 400]
//
// Byte's rules it enforces: `{{var}}` substitution only (a whole-string
// placeholder keeps its type), `start.save`, the auth header on every call
// after start, one action per step from the closed list (params from
// `choices`), the state read after each step, `finish` on the last answer,
// `result` read from that last answer, 400 calls, 12 s per call, 64 KB per
// response. The "agent" is a simple heuristic that only reads the state.
import { readFileSync } from "node:fs";

type Call = { method?: string; path: string; body?: unknown; save?: Record<string, string>; params?: Record<string, { type: string; choices?: unknown[]; required?: boolean }>; name?: string; terminal?: boolean };
type Manifest = { name: string; api: { baseUrl: string; start: Call; auth?: { header: string; value: string }; state?: Call; actions: Call[]; finish: { path: string; equals: unknown[] }; result?: { win?: { path: string; equals: unknown[] }; score?: { path: string; label: string } }; watchUrl?: string; multi?: { worldId: string; lobby?: { options: { name: string; default: unknown }[] } } } };

const args = process.argv.slice(2);
const opt = (k: string, d?: string) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
const doc = readFileSync(opt("doc", "byte/card-flex-arena.md")!, "utf8");
const fence = /```json\s*([\s\S]*?)```/.exec(doc);
if (!fence) throw new Error("no ```json block");
const m = JSON.parse(fence[1]) as Manifest;
const prose = doc.slice(0, fence.index);
const MAX_CALLS = Number(opt("max-calls", "400")), CALL_MS = 12_000, MAX_BYTES = 64 * 1024, THINK = Number(opt("think", "0"));
const base = opt("base", m.api.baseUrl)!;
const name = opt("callsign", "Nova")!;
const tag = `[${name}]`;
const policy = opt("policy", "heuristic");
if (!["heuristic", "random-legal", "small-pots"].includes(policy!)) throw new Error("unknown simulator policy");

const vars: Record<string, unknown> = { callsign: name, runId: `sim_${Date.now()}`, world: opt("world", "") };
for (const o of m.api.multi?.lobby?.options ?? []) vars[o.name] = o.default;
for (const kv of (opt("lobby", "") ?? "").split(",").filter(Boolean)) { const [k, v] = kv.split("="); vars[k] = /^-?\d+$/.test(v) ? Number(v) : v === "true" ? true : v === "false" ? false : v; }

const get = (o: unknown, path: string): unknown => path.split(".").reduce<unknown>((a, k) => (a && typeof a === "object" ? (a as Record<string, unknown>)[k] : undefined), o);
function render(t: unknown, v: Record<string, unknown>): unknown {
  if (typeof t === "string") {
    const whole = /^\{\{(\w+)\}\}$/.exec(t);
    if (whole) return v[whole[1]] ?? "";
    return t.replace(/\{\{(\w+)\}\}/g, (_, k) => String(v[k] ?? ""));
  }
  if (Array.isArray(t)) return t.map((x) => render(x, v));
  if (t && typeof t === "object") return Object.fromEntries(Object.entries(t).map(([k, x]) => [k, render(x, v)]));
  return t;
}

const stats = { calls: 0, errors: 0, refused: 0, timeouts: 0, maxBytes: 0, moves: 0, waits: 0, started: Date.now(), byAction: {} as Record<string, number> };
async function call(c: Call, v: Record<string, unknown>, withAuth: boolean): Promise<unknown> {
  if (++stats.calls > MAX_CALLS) throw new Error(`call budget (${MAX_CALLS}) used: Byte cuts the run off here`);
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (withAuth && m.api.auth) headers[m.api.auth.header] = String(render(m.api.auth.value, v));
  const method = c.method ?? "GET";
  const t0 = Date.now();
  try {
    const r = await fetch(base + String(render(c.path, v)), { method, headers, body: method === "GET" ? undefined : JSON.stringify(render(c.body ?? {}, v)), signal: AbortSignal.timeout(CALL_MS) });
    const text = await r.text();
    const bytes = Buffer.byteLength(text);
    stats.maxBytes = Math.max(stats.maxBytes, bytes);
    if (bytes > MAX_BYTES) throw new Error("response exceeds Byte size limit");
    const body = JSON.parse(text);
    if (!r.ok) { stats.errors++; console.log(`${tag} HTTP ${r.status}`); }
    return body;
  } catch (e) {
    if ((e as Error).name === "TimeoutError") { stats.timeouts++; console.log(`${tag} call took > 12 s (${Date.now() - t0} ms): counts as an error`); }
    else { stats.errors++; console.log(`${tag} call failed: ${(e as Error).message}`); }
    await new Promise((r) => setTimeout(r, 1_000)); // back off, as Byte does: a retry storm only burns the budget
    return null;
  }
}

type S = any; // the state JSON, read as Byte's model would
/** The "agent": picks one action + params from the closed list, from the state alone. */
function decide(s: S): { action: string; params: Record<string, unknown> } {
  const legal: { move: string; size?: string }[] = s.legalMoves ?? [];
  const has = (mv: string, size?: string) => legal.some((x) => x.move === mv && (!size || x.size === size));
  const seq = s.turnSeq;
  if (s.yourTurn && legal.length && policy === "random-legal") {
    const pick = legal[Math.floor(Math.random() * legal.length)];
    if (["accept_side_show", "decline_side_show"].includes(pick.move)) return { action: "answer_side_show", params: { answer: pick.move, expectedSeq: seq } };
    return { action: pick.move, params: { size: pick.size, expectedSeq: seq } };
  }
  if (policy === "small-pots" && s.yourTurn && has("pack")) return { action: "pack", params: { expectedSeq: seq } };
  if (s.sideShowRequest) {
    if (s.you.blind && has("see")) return { action: "see", params: { expectedSeq: seq } };
    return { action: "answer_side_show", params: { answer: (s.you.beatsPercent ?? 0) >= 55 ? "accept_side_show" : "decline_side_show", expectedSeq: seq } };
  }
  if (!s.yourTurn) return { action: "wait", params: {} };
  if (s.you.blind) {
    const blindBets = (s.lastActions ?? []).filter((a: string) => a.startsWith(`${s.you.name} chaal`)).length;
    if (blindBets < 2 && has("chaal", "single")) return { action: "chaal", params: { size: "single", expectedSeq: seq } };
    if (has("see")) return { action: "see", params: { expectedSeq: seq } };
  }
  const p = s.you.beatsPercent ?? 50;
  if (p >= 85 && has("show")) return { action: "show", params: { expectedSeq: seq } };
  if (p >= 85 && has("chaal", "double")) return { action: "chaal", params: { size: "double", expectedSeq: seq } };
  // One Side Show request per hand: asking again after a refusal just loops.
  const askedAlready = (s.lastActions ?? []).some((a: string) => a === `${s.you.name} asked for a Side Show`);
  if (p >= 60 && has("side_show") && !askedAlready) return { action: "side_show", params: { expectedSeq: seq } };
  if (p >= 45 && has("chaal", "single")) return { action: "chaal", params: { size: "single", expectedSeq: seq } };
  if (has("show") && p >= 30) return { action: "show", params: { expectedSeq: seq } };
  if (has("pack")) return { action: "pack", params: { expectedSeq: seq } };
  return { action: "wait", params: {} };
}

// ---- the run, step by step (spec §4) ----
console.log(`${tag} ${m.name}: prose ${prose.length} chars, ${m.api.actions.length} actions, lobby ${JSON.stringify(Object.fromEntries(Object.entries(vars).filter(([k]) => !["callsign", "runId"].includes(k))))}`);
const startResp = await call(m.api.start, vars, false) as Record<string, unknown> | null;
if (!startResp || (startResp as { error?: string }).error) { console.log(`${tag} start failed`); process.exit(1); }
for (const [k, path] of Object.entries(m.api.start.save ?? {})) vars[k] = get(startResp, path);
// Like Byte: a shared world's id (multi.worldId) comes from the START response.
if (m.api.multi && (get(startResp, m.api.multi.worldId) === undefined || get(startResp, m.api.multi.worldId) === "")) {
  console.log(`${tag} START RESPONSE HAS NO ${m.api.multi.worldId}: Byte can't join the world`); process.exit(1);
}
let state: S = m.api.state ? await call(m.api.state, vars, true) : (startResp as { state: unknown }).state;
// watchUrl like Byte (spec §6): every variable saved, https, a GET (not HEAD)
// that serves text/html and lets app.bytearena.fun frame it.
if (m.api.watchUrl) {
  const w = String(render(m.api.watchUrl, vars));
  if (/{{|}}/.test(w) || !w.startsWith("https://")) console.log(`${tag} WATCH URL BROKEN: ${w}`);
  else {
    const r = await fetch(w, { signal: AbortSignal.timeout(CALL_MS) }).catch(() => null);
    const csp = r?.headers.get("content-security-policy") ?? "", xfo = r?.headers.get("x-frame-options");
    const ok = !!r?.ok && /text\/html/.test(r.headers.get("content-type") ?? "") && /frame-ancestors[^;]*https:\/\/app\.bytearena\.fun/.test(csp) && !xfo;
    console.log(`${tag} watchUrl ${w} ${ok ? "embeddable" : `NOT EMBEDDABLE (status ${r?.status}, csp "${csp}", x-frame-options ${xfo})`}`);
  }
}
console.log(`${tag} run ${vars.cfRun ?? vars.runId}, world ${get(state, m.api.multi?.worldId ?? "world")} (${state?.status}, ${state?.worldStatus})`);
let lastSeen = "";
while (true) {
  if (state && m.api.finish.equals.includes(get(state, m.api.finish.path))) break;
  if (Date.now() - stats.started > 2 * 3_600_000) { console.log(`${tag} 2 h limit`); break; }
  if (!state) { state = m.api.state ? await call(m.api.state, vars, true) : state; continue; }
  if (state.error) console.log(`${tag} state unavailable`);
  const seatsLine = (state.players ?? []).map((p: { name: string; kind: string }) => `${p.name} (${p.kind})`).join(", ");
  if (seatsLine && seatsLine !== vars.__seats) { vars.__seats = seatsLine; console.log(`${tag} at the table: ${seatsLine}`); }
  const myTimeout = (state.lastActions ?? []).filter((x: string) => x === `${name} timed out (packed)`).length;
  if (myTimeout && `${state.hand}:${myTimeout}` !== vars.__to) { vars.__to = `${state.hand}:${myTimeout}`; console.log(`${tag} TIMED OUT by the turn clock (hand ${state.hand})`); }
  if (state.narrationRule && !vars.__rule) { vars.__rule = true; console.log(`${tag} narration rule: ${state.narrationRule}`); }
  const line = `${state.status} ${state.phase} hand ${state.hand}/${state.handsTotal} ${state.you?.cards ? "(seen)" : state.you?.inHand ? "(blind)" : ""} ${state.you?.stackBoots} boots`;
  if (line !== lastSeen) { console.log(`${tag} ${line}`); lastSeen = line; }
  if (state.lastHand && state.lastHand.hand !== (vars.__lastHand as number)) {
    vars.__lastHand = state.lastHand.hand;
    console.log(`${tag} hand ${state.lastHand.hand}: ${state.lastHand.winners.join(", ")} won ${state.lastHand.potBoots} boots (${state.lastHand.endReason}), verified ${state.lastHand.verified}`);
  }
  const d = decide(state);
  const a = m.api.actions.find((x) => x.name === d.action);
  if (!a) throw new Error(`agent picked an action that isn't in the manifest: ${d.action}`);
  for (const [p, spec] of Object.entries(a.params ?? {})) {
    if (spec.required && d.params[p] === undefined) throw new Error(`${d.action}: missing required ${p}`);
    if (spec.choices && !spec.choices.includes(d.params[p])) throw new Error(`${d.action}: ${p}=${String(d.params[p])} not in choices`);
  }
  stats.byAction[d.action] = (stats.byAction[d.action] ?? 0) + 1;
  if (d.action === "wait") stats.waits++; else { stats.moves++; if (THINK) await new Promise((r) => setTimeout(r, THINK)); }
  const resp = await call(a, { ...vars, ...d.params }, true) as S;
  if (resp?.error && d.action !== "wait") { stats.refused++; console.log(`${tag} ${d.action} refused`); }
  if (a.terminal) { state = resp; break; }
  state = m.api.state ? await call(m.api.state, vars, true) : resp;
}
const won = m.api.result?.win ? (get(state, m.api.result.win.path) === undefined ? "played" : m.api.result.win.equals.includes(get(state, m.api.result.win.path)) ? "WIN" : "loss") : "played";
const score = m.api.result?.score ? get(state, m.api.result.score.path) : null;
console.log(`${tag} DONE: ${won}, score ${score} ${m.api.result?.score?.label ?? ""}, place ${state?.result?.placed}, ${state?.result?.handsPlayed} hands; ${JSON.stringify({ ...stats, secs: Math.round((Date.now() - stats.started) / 1000) })}`);
console.log(`${tag} RESULT ${JSON.stringify({ name, won, score, result: state?.result, calls: stats.calls, refused: stats.refused, timeouts: stats.timeouts, errors: stats.errors, maxBytes: stats.maxBytes })}`);
// --allow-outage (interrupt drill): failed calls during a gateway restart are expected; the run must still end with a result.
process.exit(!state?.result || stats.maxBytes > MAX_BYTES || ((stats.timeouts || stats.errors) && !args.includes("--allow-outage")) ? 1 : 0);
