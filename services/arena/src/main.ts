// Arena gateway (CF-092, ADR 0008). Settings from the environment:
//   CARDFLEX_BASE_RPC, CARDFLEX_PER_RPC     endpoints (Devnet defaults; the local stack's local.env sets both)
//   CARDFLEX_ARENA_FAUCET_KEY               keypair that funds each run wallet (Devnet / local SOL only)
//   CARDFLEX_ARENA_TABLES                   arena table configs, comma-separated (default CARDFLEX_TABLES)
//   CARDFLEX_ARENA_DB                       sqlite file (holds run keys: keep it private)
//   ARENA_START_KEY                         operator start key; only runs started with it count in agent records
//   ARENA_VERIFIED_CALLSIGNS                optional: comma-separated callsigns the start key may verify
//   ARENA_PORT (4331), ARENA_HOST (127.0.0.1), VERIFY_BASE, BUY_IN_BOOTS (100),
//   WAIT_SECS (180), IDLE_SECS (300), TICK_MS (500), BOTS_URL (house bots, e.g. http://127.0.0.1:4332)
import { readFileSync } from "node:fs";
import { Keypair, PublicKey } from "@solana/web3.js";
import { ENDPOINTS } from "@card-flex/client-sdk";
import { ArenaPool } from "@card-flex/client-sdk/arena-pool";
import { attachPublicRecords } from "./public-records.ts";
import { Store } from "./store.ts";
import { SolanaChain } from "./chain.ts";
import { Arena, type Companions } from "./arena.ts";
import { startServer } from "./server.ts";
import { botsClient, fetchCompanions } from "./bots-client.ts";

const env = process.env;
const fail = (m: string): never => { console.error(m); process.exit(2); };
const tables = (env.CARDFLEX_ARENA_TABLES ?? env.CARDFLEX_TABLES ?? "").split(",").map((s) => s.trim()).filter(Boolean);
const pool = env.CARDFLEX_ARENA_POOL ? new ArenaPool(env.CARDFLEX_ARENA_POOL) : null;
if (!pool && !tables.length) fail("set CARDFLEX_ARENA_TABLES (arena table configs)");
const faucetPath = env.CARDFLEX_ARENA_FAUCET_KEY ?? fail("set CARDFLEX_ARENA_FAUCET_KEY");
const faucet = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(faucetPath, "utf8"))));
const store = new Store(env.CARDFLEX_ARENA_DB ?? fail("set CARDFLEX_ARENA_DB"));
if (env.CARDFLEX_ARENA_PUBLIC_DB) attachPublicRecords(store.db, env.CARDFLEX_ARENA_PUBLIC_DB);
const chain = await SolanaChain.create({ baseUrl: env.CARDFLEX_BASE_RPC ?? ENDPOINTS.devnet.base, perUrl: env.CARDFLEX_PER_RPC ?? ENDPOINTS.devnet.per, faucet });
const arena = new Arena(store, chain, {
  tables: pool ? (mode) => pool.list().filter((row) => row.mode === mode).map((row) => new PublicKey(row.address)) : tables.map((t) => new PublicKey(t)),
  buyInBoots: BigInt(env.BUY_IN_BOOTS ?? 100),
  startKey: env.ARENA_START_KEY || undefined,
  verifiedCallsigns: env.ARENA_VERIFIED_CALLSIGNS ? env.ARENA_VERIFIED_CALLSIGNS.split(",").map((s) => s.trim()).filter(Boolean) : undefined,
  feeMargin: 10_000_000n,
  verifyBase: env.VERIFY_BASE ?? "http://localhost:3131/verify",
  waitSecs: Number(env.WAIT_SECS ?? 180),
  idleSecs: Number(env.IDLE_SECS ?? 300),
  tickMs: Number(env.TICK_MS ?? 500),
  recycleEmptyAt: env.RECYCLE_EMPTY_AT ? Number(env.RECYCLE_EMPTY_AT) : undefined,
  // CF-096: the house bots process (separate keys and faucet), if configured.
  bots: env.BOTS_URL ? botsClient(env.BOTS_URL) : undefined,
});
arena.start();
const port = Number(env.ARENA_PORT ?? 4331);
// Companion bots at the player tables: named on the site, and recorded as bots in the hand history.
let companions: Companions = { tables: [], bots: [] };
if (env.BOTS_URL) setInterval(async () => {
  companions = await fetchCompanions(env.BOTS_URL!) ?? { tables: [], bots: [] };
  for (const b of companions.bots) store.addBotWallet(b.wallet, b.name);
}, 2_000);
await startServer(arena, port, env.ARENA_HOST ?? "127.0.0.1", () => companions);
console.log(`arena gateway on :${port} · ${pool ? pool.list().length : tables.length} table(s) · faucet ${faucet.publicKey.toBase58()}`);
