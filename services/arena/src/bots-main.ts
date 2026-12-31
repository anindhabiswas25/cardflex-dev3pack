// House bots process (CF-096): a separate process from the gateway, with its
// own faucet key and database. The gateway asks it for bots over a small
// internal HTTP API on 127.0.0.1 (never exposed publicly):
//   POST /seat  {table, seats, world} -> [{seat, name}]
//   POST /leave {table, world} -> {pending}
//   GET  /companions -> {tables, bots: [{table, seat, wallet, name}]}
// COMPANION_TABLES: player tables where a lone player gets one bot until a second player arrives.
// Env: CARDFLEX_BASE_RPC, CARDFLEX_PER_RPC, CARDFLEX_BOTS_FAUCET_KEY, CARDFLEX_BOTS_DB,
//      BOTS_PORT (4332), BUY_IN_BOOTS (100), BOT_THINK_MS ("2000-6000"), TICK_MS (500),
//      COMPANION_TABLES (none), COMPANION_RESERVE (lamports the faucet keeps for the arena, 200000000)
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { Keypair } from "@solana/web3.js";
import { ENDPOINTS } from "@card-flex/client-sdk";
import { SolanaChain } from "./chain.ts";
import { BotStore, House } from "./bots.ts";

const env = process.env;
const fail = (m: string): never => { console.error(m); process.exit(2); };
const faucet = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(env.CARDFLEX_BOTS_FAUCET_KEY ?? fail("set CARDFLEX_BOTS_FAUCET_KEY"), "utf8"))));
const chain = await SolanaChain.create({ baseUrl: env.CARDFLEX_BASE_RPC ?? ENDPOINTS.devnet.base, perUrl: env.CARDFLEX_PER_RPC ?? ENDPOINTS.devnet.per, faucet });
const [lo, hi] = (env.BOT_THINK_MS ?? "2000-6000").split("-").map(Number);
const house = new House(new BotStore(env.CARDFLEX_BOTS_DB ?? fail("set CARDFLEX_BOTS_DB")), chain, {
  buyInBoots: BigInt(env.BUY_IN_BOOTS ?? 100), feeMargin: 10_000_000n, tickMs: Number(env.TICK_MS ?? 500), thinkMs: [lo, hi],
  companion: { tables: (env.COMPANION_TABLES ?? "").split(",").map((s) => s.trim()).filter(Boolean), everyMs: 3_000, reserve: BigInt(env.COMPANION_RESERVE ?? 200_000_000) },
});
house.start();
const port = Number(env.BOTS_PORT ?? 4332);
createServer(async (req, res) => {
  let status = 200, body: unknown = { ok: true };
  try {
    let raw = "";
    for await (const c of req) { raw += c; if (raw.length > 4096) throw new Error("too large"); }
    const b = raw ? JSON.parse(raw) : {};
    const seats = Array.isArray(b.seats) ? b.seats.map(Number).filter((s: number) => Number.isInteger(s) && s >= 0 && s < 6) : [];
    if (req.method === "POST" && req.url === "/seat") body = await house.seat(String(b.table), seats, String(b.world ?? ""));
    else if (req.method === "POST" && req.url === "/leave") { body = { pending: house.leave(String(b.table), String(b.world)) }; }
    else if (req.method === "GET" && req.url === "/companions") body = house.companions();
    else if (req.method === "GET" && req.url === "/health") body = { ok: true, bots: house.store.live().length };
    else { status = 404; body = { error: "not found" }; }
  } catch (e) { status = 400; body = { error: String((e as Error).message).slice(0, 200) }; }
  res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
}).listen(port, "127.0.0.1", () => console.log(`house bots on 127.0.0.1:${port} · faucet ${faucet.publicKey.toBase58()}`));
