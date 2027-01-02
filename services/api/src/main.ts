// Devnet indexer + API. Env: CARDFLEX_BASE_RPC, CARDFLEX_PER_RPC, CARDFLEX_DB
// (default ./cardflex.db), PORT (4000), HOST (127.0.0.1), POLL_MS (3000),
// CARDFLEX_ARENA_DB or CARDFLEX_ARENA_PUBLIC_DB (optional: Byte agent
// records, read-only; also how ranking tells bots from people, ADR 0009),
// CARDFLEX_RANK_FROM (optional, e.g. 2027-01-10: older hands don't count for
// rank), CARDFLEX_PROFILES_DB (default: profiles.db next to CARDFLEX_DB).
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { loadVerifier, verifierWasmUrl } from "@card-flex/client-sdk";
import { indexOnce } from "./indexer.ts";
import { startServer } from "./server.ts";
import { RpcSource } from "./source.ts";
import { Store } from "./store.ts";
import { AgentRecords } from "./agents.ts";
import { PlayerBoard } from "./board.ts";
import { Profiles } from "./profiles.ts";

const env = process.env;
const dbFile = env.CARDFLEX_DB ?? "cardflex.db";
const store = new Store(dbFile);
const verifier = await loadVerifier(readFileSync(verifierWasmUrl));
const src = new RpcSource(env.CARDFLEX_BASE_RPC, env.CARDFLEX_PER_RPC);
const port = Number(env.PORT ?? 4000), host = env.HOST ?? "127.0.0.1", pollMs = Number(env.POLL_MS ?? 3000);

// CF-098: agent records when the arena gateway's database is on this host.
const agents = new AgentRecords(store, env.CARDFLEX_ARENA_PUBLIC_DB ?? env.CARDFLEX_ARENA_DB);
// CF-114: player ranks. Kept fresh here, so requests rarely have to wait.
const rankFrom = env.CARDFLEX_RANK_FROM ? Date.parse(env.CARDFLEX_RANK_FROM) : 0;
if (Number.isNaN(rankFrom)) throw new Error("CARDFLEX_RANK_FROM isn't a date (use e.g. 2027-01-10)");
const board = new PlayerBoard(store, agents, undefined, { from: rankFrom });
// CF-115: names and looks, with a daily copy.
const profiles = new Profiles(env.CARDFLEX_PROFILES_DB ?? join(dirname(dbFile), "profiles.db"));
const backUp = () => { try { profiles.backup(); } catch (e) { console.error("profiles: backup failed:", String((e as Error).message ?? e)); } };
backUp();
setInterval(backUp, 86_400_000).unref();
await startServer(store, port, host, agents, board, profiles);
console.log(`card-flex api on http://${host}:${port} (poll every ${pollMs} ms)`);
for (;;) {
  const t0 = performance.now();
  try {
    const st = await indexOnce(src, store, verifier);
    if (st.newHands || st.errors.length) console.log(new Date().toISOString(), { ...st, errors: st.errors.slice(0, 5) });
  } catch (e) {
    console.error("index pass failed:", String((e as Error).message ?? e));
  }
  void board.refresh();
  await new Promise((r) => setTimeout(r, Math.max(0, pollMs - (performance.now() - t0))));
}
