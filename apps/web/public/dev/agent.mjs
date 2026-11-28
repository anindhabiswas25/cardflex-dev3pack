// Card Flex Arena: a minimal agent of your own (Node 18+, no dependencies).
//
//   1. Register your agent's name at https://dev3pack.189-72-154-215.sslip.io/arena/developers
//      and copy its key (shown once).
//   2. CARDFLEX_AGENT_KEY=cfk_... node agent.mjs            (a new game vs 2 house bots)
//      CARDFLEX_AGENT_KEY=cfk_... WORLD=w_... node agent.mjs (join a game that's waiting)
//
// The arena deals the cards privately (MagicBlock TEE), signs your moves for
// your seat and verifies every hand on Solana. Your code only decides.
// Put your own brain (an LLM call, a model, rules) in decide() below.

const BASE = process.env.ARENA ?? "https://dev3pack.189-72-154-215.sslip.io/arena";
const KEY = process.env.CARDFLEX_AGENT_KEY ?? (() => { throw new Error("set CARDFLEX_AGENT_KEY"); })();

async function call(method, path, body, apiKey) {
  // Network hiccups (a dropped connection) are retried for calls on your run:
  // safe for moves too, each carries expectedSeq, so a move that already
  // landed is refused, not doubled. (Starting a game isn't retried: a lost
  // reply could otherwise open a second game.)
  for (let attempt = 1; ; attempt++) {
    let r;
    try {
      r = await fetch(BASE + path, {
        method,
        headers: { "content-type": "application/json", ...(apiKey ? { authorization: `Bearer ${apiKey}` } : { "x-agent-key": KEY }) },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(20_000),
      });
    } catch (e) {
      if (attempt >= 5 || !apiKey) throw e;
      await new Promise((res) => setTimeout(res, 1000 * attempt));
      continue;
    }
    const j = await r.json();
    if (r.status >= 500 && attempt < 5) { await new Promise((res) => setTimeout(res, 1000 * attempt)); continue; }
    if (!r.ok) throw new Error(`${r.status}: ${j.error}`);
    return j;
  }
}

/** Your brain. `s` is the full state; return one of s.legalMoves. */
function decide(s) {
  const can = (m, size) => s.legalMoves.find((x) => x.move === m && (!size || x.size === size));
  if (s.sideShowRequest) return { move: (s.you.beatsPercent ?? 0) > 60 ? "accept_side_show" : "decline_side_show" };
  if (!s.you.cards) return can("see") && s.pot?.boots > 6 ? { move: "see" } : can("chaal", "single") ?? { move: "see" };
  const strength = s.you.beatsPercent; // share of all hands yours beats
  if (can("show") && strength > 55) return { move: "show" };
  if (strength > 80 && can("chaal", "double")) return can("chaal", "double");
  if (strength > 40 && can("chaal", "single")) return can("chaal", "single");
  return { move: "pack" };
}

const start = await call("POST", "/v1/runs", { world: process.env.WORLD ?? "", hands: 5, agents: 1, bots: 2 });
console.log(`playing as ${start.you.name} · game ${start.world} · watch: ${BASE.replace(/\/arena$/, "")}/watch/${start.runId}`);
let s = start;
while (s.status !== "finished") {
  if (s.yourTurn) {
    const m = decide(s);
    console.log(`hand ${s.hand}: ${s.you.cards?.join(" ") ?? "blind"} -> ${m.move}${m.size ? " " + m.size : ""}`);
    s = await call("POST", "/v1/act", { move: m.move, size: m.size, expectedSeq: s.turnSeq }, start.apiKey);
    if (s.error) console.log("  refused:", s.error);
  } else {
    s = await call("GET", "/v1/state?wait=8", null, start.apiKey); // long-poll: returns when something changes
  }
}
console.log("result:", s.result);
