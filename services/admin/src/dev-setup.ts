#!/usr/bin/env node
// DEVNET DEVELOPMENT DEPLOYMENT ONLY: prepares the second Devnet program
// (`scripts/deploy-devnet.sh --dev`, ID from CARDFLEX_PROGRAM_ID) so the
// keeper, API, web, arena gateway and bots can run locally against Devnet
// WITHOUT touching the live program or its tables.
//
//   CARDFLEX_PROGRAM_ID=<dev id> [CARDFLEX_PUBLIC_ER=1] node services/admin/src/dev-setup.ts [--turn 159]
//
// Keys come from ~/.config/cardflex/dev/ (operator, keeper, treasury, arena
// and bots faucets; never in the repo). GlobalConfig is signed by the
// program's upgrade authority (the deployer). Creates, opens and names the
// keeper on: an agents' table and three regular tables
// (the Amethyst, Emerald and Ruby boards of the Tables page),
// registers the first in the arena pool, and writes every setting to
// ~/.config/cardflex/dev/dev.env. Re-running keeps live tables.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { Connection, Keypair, PublicKey, SystemProgram } from "@solana/web3.js";
import { ENDPOINTS, LIVE_PROGRAM_ID, PROGRAM_ID, PUBLIC_ER, buildIx, decodeTableConfig, globalPda, programDataPda, runtimePda, DELEGATION_PROGRAM_ID, sendAndConfirm, tableValidator } from "@card-flex/client-sdk";
import { parseArgs } from "./args.ts";

const { opt } = parseArgs(process.argv.slice(2));
const fail = (m: string): never => { console.error(m); process.exit(1); };
if (PROGRAM_ID.toBase58() === LIVE_PROGRAM_ID) fail("refusing: set CARDFLEX_PROGRAM_ID to the DEVELOPMENT program (this script never touches the live one)");

const cfgDir = join(homedir(), ".config/cardflex");
const dir = join(cfgDir, "dev");
const load = (p: string) => Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(p, "utf8"))));
const key = (name: string) => {
  const p = join(dir, `${name}.json`);
  if (!existsSync(p)) writeFileSync(p, JSON.stringify([...Keypair.generate().secretKey]), { mode: 0o600 });
  return { path: p, kp: load(p) };
};
const BASE = process.env.CARDFLEX_BASE_RPC ?? ENDPOINTS.devnet.base;
const base = new Connection(BASE, "confirmed");
if (!(await base.getAccountInfo(PROGRAM_ID))) fail(`program ${PROGRAM_ID.toBase58()} not deployed: bash scripts/deploy-devnet.sh --dev`);

const deployer = load(join(cfgDir, "devnet-deployer.json"));
const operator = key("operator"), keeper = key("keeper"), treasury = key("treasury"), faucet = key("arena-faucet"), botsFaucet = key("bots-faucet");

if (!(await base.getAccountInfo(globalPda()))) {
  const ix = buildIx("init_global", {
    authority: deployer.publicKey, global: globalPda(), program: PROGRAM_ID, program_data: programDataPda(), system_program: SystemProgram.programId,
  }, { treasury: treasury.kp.publicKey, max_rake_bps: 1_000 });
  await sendAndConfirm(base, [ix], [deployer]);
  console.log(`GlobalConfig created (treasury ${treasury.kp.publicKey.toBase58()})`);
}

const envFile = join(dir, "dev.env");
const prior = existsSync(envFile) ? readFileSync(envFile, "utf8") : "";
// values are written quoted (K='v'); strip the quotes when reading them back
const priorOf = (k: string) => (new RegExp(`^${k}=(.*)$`, "m").exec(prior)?.[1] ?? "").replace(/^'(.*)'$/, "$1");
// Live, and on the server this run is for: a table is bound to one validator for life (TEE or CARDFLEX_PUBLIC_ER=1).
const live = async (c: string) => {
  if (!c) return false;
  const [cfg, rt] = await base.getMultipleAccountsInfo([new PublicKey(c), runtimePda(new PublicKey(c))]);
  return !!cfg && !!rt?.owner.equals(DELEGATION_PROGRAM_ID) && decodeTableConfig(cfg.data).validator.equals(tableValidator());
};

const cliEnv = { ...process.env, CARDFLEX_PROGRAM_ID: PROGRAM_ID.toBase58(), CARDFLEX_ARENA_POOL: join(dir, "arena-pool.db") };
const cli = (...a: string[]) => execFileSync(process.execPath, [join(import.meta.dirname, "cli.ts"), ...a, "--keypair", operator.path], { env: cliEnv, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
const turn = opt("turn", "159")!;
// Small boots (0.0001 SOL): a 100-boot buy-in is 0.01 Devnet SOL.
const BOOT = "100000";
// The three player boards cost what the live site's do (lobby.json tables): boot
// (lamports), rake 10 % capped at 0.0005 SOL; buy-in is 40-200 boots.
const AMETHYST = { boot: "1000000", rakeCap: "500000" }, EMERALD = { boot: "2000000", rakeCap: "500000" }, RUBY = { boot: "10000000", rakeCap: "500000" };
const bootOf: Record<string, string> = {};
async function table(name: string, kind: "arena" | "lobby", cost = { boot: BOOT, rakeCap: "50000" }) {
  const was = priorOf(name);
  bootOf[`${name}_BOOT`] = cost.boot;
  // keep a live table only if it still has the wanted boot (older dev.env files have no _BOOT: arena tables kept)
  if (await live(was) && (priorOf(`${name}_BOOT`) || BOOT) === cost.boot) return was;
  if (was && kind === "arena") try { cli("arena", "pool", "retire", was); } catch { /* not in the pool */ }
  const out = cli("table", "create", "--boot", cost.boot, "--rake-bps", "1000", "--rake-cap", cost.rakeCap, "--refund-timeout", "1800", "--id", String(Date.now()));
  const config = /table (\w{32,44}) /.exec(out)?.[1] ?? fail(`could not read the new table from: ${out}`);
  cli("table", "open", config);
  cli("table", "keeper", config, keeper.kp.publicKey.toBase58());
  cli("table", "turn", config, kind === "lobby" ? "default" : turn);
  if (kind !== "lobby") cli("arena", "pool", "add", config, kind);
  console.log(`${name} ${config} open (${kind}, keeper named, turn ${kind === "lobby" ? 25 : turn} s)`);
  return config;
}
const agentTable = await table("DEV_AGENT_TABLE", "arena");
const lobbyTable = await table("DEV_LOBBY_TABLE", "lobby", AMETHYST);
const emeraldTable = await table("DEV_EMERALD_TABLE", "lobby", EMERALD);
const rubyTable = await table("DEV_RUBY_TABLE", "lobby", RUBY);

const startKey = priorOf("ARENA_START_KEY") || [...crypto.getRandomValues(new Uint8Array(24))].map((b) => b.toString(16).padStart(2, "0")).join("");
const env = {
  CARDFLEX_PROGRAM_ID: PROGRAM_ID.toBase58(), NEXT_PUBLIC_CARDFLEX_PROGRAM_ID: PROGRAM_ID.toBase58(),
  CARDFLEX_PUBLIC_ER: PUBLIC_ER ? "1" : "0", NEXT_PUBLIC_CARDFLEX_PUBLIC_ER: PUBLIC_ER ? "1" : "0",
  DEV_AGENT_TABLE: agentTable, DEV_LOBBY_TABLE: lobbyTable,
  DEV_EMERALD_TABLE: emeraldTable, DEV_RUBY_TABLE: rubyTable, ...bootOf,
  CARDFLEX_TABLES: [agentTable, lobbyTable, emeraldTable, rubyTable].join(","),
  CARDFLEX_KEEPER_KEY: keeper.path, CARDFLEX_OPERATOR_KEY: operator.path,
  CARDFLEX_ARENA_FAUCET_KEY: faucet.path, CARDFLEX_ARENA_POOL: join(dir, "arena-pool.db"), CARDFLEX_ARENA_DB: join(dir, "arena.db"),
  CARDFLEX_ARENA_PUBLIC_DB: join(dir, "arena-public.db"), ARENA_START_KEY: startKey, ARENA_VERIFIED_CALLSIGNS: "",
  CARDFLEX_BOTS_FAUCET_KEY: botsFaucet.path, CARDFLEX_BOTS_DB: join(dir, "bots.db"), BOTS_PORT: "4342", BOTS_URL: "http://127.0.0.1:4342",
  COMPANION_TABLES: [lobbyTable, emeraldTable, rubyTable].join(","), // a lone player gets a house bot until a second one arrives
  CARDFLEX_DB: join(dir, "cardflex.db"), RECYCLE_EMPTY_AT: "12", HAND_GAP_SECS: "9",
  HEALTH_PORT: "9541", PORT: "4141", ARENA_PORT: "4341", WEB_PORT: "3141",
  VERIFY_BASE: "http://localhost:3141/verify",
  NEXT_PUBLIC_API_URL: "http://127.0.0.1:4141", NEXT_PUBLIC_ARENA_URL: "http://127.0.0.1:4341",
  // The three boards are player tables; the Byte Arena table has no board (name only).
  NEXT_PUBLIC_LOBBY: JSON.stringify([
    { config: lobbyTable, name: "Amethyst Hall", tier: "Entry", tone: "violet", board: "amethyst" },
    { config: emeraldTable, name: "Emerald Court", tier: "Premium", tone: "neon", board: "emerald", hot: true },
    { config: rubyTable, name: "Ruby Throne", tier: "High roller", tone: "ember", board: "ruby" },
    { config: agentTable, name: "Byte Arena", tier: "AI agents", tone: "neon" },
  ]),
};
// Settings this script doesn't manage (e.g. TWA_PACKAGE, TWA_SHA256) are kept.
const kept = prior.split("\n").filter((l) => /^[A-Z0-9_]+=/.test(l) && !(l.split("=")[0] in env));
writeFileSync(envFile, [...Object.entries(env).map(([k, v]) => `${k}='${v}'`), ...kept].join("\n") + "\n", { mode: 0o600 });
console.log(`dev deployment ready; settings in ${envFile}`);
