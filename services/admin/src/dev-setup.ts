#!/usr/bin/env node
// DEVNET DEVELOPMENT DEPLOYMENT ONLY: prepares the second Devnet program
// (`scripts/deploy-devnet.sh --dev`, ID from CARDFLEX_PROGRAM_ID) so the
// keeper, API, web, arena gateway and bots can run locally against Devnet
// WITHOUT touching the live program or its tables.
//
//   CARDFLEX_PROGRAM_ID=<dev id> node services/admin/src/dev-setup.ts [--turn 75]
//
// Keys come from ~/.config/cardflex/dev/ (operator, keeper, treasury, arena
// and bots faucets; never in the repo). GlobalConfig is signed by the
// program's upgrade authority (the deployer). Creates, opens and names the
// keeper on: an agents' table, a Human vs Byte table and one regular table,
// registers the first two in the arena pool, and writes every setting to
// ~/.config/cardflex/dev/dev.env. Re-running keeps live tables.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { Connection, Keypair, PublicKey, SystemProgram } from "@solana/web3.js";
import { ENDPOINTS, LIVE_PROGRAM_ID, PROGRAM_ID, buildIx, globalPda, programDataPda, runtimePda, DELEGATION_PROGRAM_ID, sendAndConfirm } from "@card-flex/client-sdk";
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
const priorOf = (k: string) => new RegExp(`^${k}=(.*)$`, "m").exec(prior)?.[1] ?? "";
const live = async (c: string) => !!c && ((await base.getAccountInfo(runtimePda(new PublicKey(c)), { dataSlice: { offset: 0, length: 0 } }))?.owner.equals(DELEGATION_PROGRAM_ID) ?? false);

const cliEnv = { ...process.env, CARDFLEX_PROGRAM_ID: PROGRAM_ID.toBase58(), CARDFLEX_ARENA_POOL: join(dir, "arena-pool.db") };
const cli = (...a: string[]) => execFileSync(process.execPath, [join(import.meta.dirname, "cli.ts"), ...a, "--keypair", operator.path], { env: cliEnv, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
const turn = opt("turn", "75")!;
// Small boots (0.0001 SOL): a 100-boot buy-in is 0.01 Devnet SOL.
const BOOT = "100000";
async function table(name: string, kind: "arena" | "human" | "lobby") {
  const was = priorOf(name);
  if (await live(was)) return was;
  const out = cli("table", "create", "--boot", BOOT, "--rake-bps", "1000", "--rake-cap", "50000", "--refund-timeout", "1800", "--id", String(Date.now()));
  const config = /table (\w{32,44}) /.exec(out)?.[1] ?? fail(`could not read the new table from: ${out}`);
  cli("table", "open", config);
  cli("table", "keeper", config, keeper.kp.publicKey.toBase58());
  cli("table", "turn", config, kind === "lobby" ? "default" : turn);
  if (kind !== "lobby") cli("arena", "pool", "add", config, kind);
  console.log(`${name} ${config} open (${kind}, keeper named, turn ${kind === "lobby" ? 25 : turn} s)`);
  return config;
}
const agentTable = await table("DEV_AGENT_TABLE", "arena");
const humanTable = await table("DEV_HUMAN_TABLE", "human");
const lobbyTable = await table("DEV_LOBBY_TABLE", "lobby");

const startKey = priorOf("ARENA_START_KEY") || [...crypto.getRandomValues(new Uint8Array(24))].map((b) => b.toString(16).padStart(2, "0")).join("");
const env = {
  CARDFLEX_PROGRAM_ID: PROGRAM_ID.toBase58(), NEXT_PUBLIC_CARDFLEX_PROGRAM_ID: PROGRAM_ID.toBase58(),
  DEV_AGENT_TABLE: agentTable, DEV_HUMAN_TABLE: humanTable, DEV_LOBBY_TABLE: lobbyTable,
  CARDFLEX_TABLES: [agentTable, humanTable, lobbyTable].join(","),
  CARDFLEX_KEEPER_KEY: keeper.path, CARDFLEX_OPERATOR_KEY: operator.path,
  CARDFLEX_ARENA_FAUCET_KEY: faucet.path, CARDFLEX_ARENA_POOL: join(dir, "arena-pool.db"), CARDFLEX_ARENA_DB: join(dir, "arena.db"),
  CARDFLEX_ARENA_PUBLIC_DB: join(dir, "arena-public.db"), ARENA_START_KEY: startKey, ARENA_VERIFIED_CALLSIGNS: "",
  CARDFLEX_BOTS_FAUCET_KEY: botsFaucet.path, CARDFLEX_BOTS_DB: join(dir, "bots.db"), BOTS_PORT: "4342", BOTS_URL: "http://127.0.0.1:4342",
  CARDFLEX_DB: join(dir, "cardflex.db"), RECYCLE_EMPTY_AT: "12", HAND_GAP_SECS: "9",
  HEALTH_PORT: "9541", PORT: "4141", ARENA_PORT: "4341", WEB_PORT: "3141",
  VERIFY_BASE: "http://localhost:3141/verify",
  NEXT_PUBLIC_API_URL: "http://127.0.0.1:4141", NEXT_PUBLIC_ARENA_URL: "http://127.0.0.1:4341",
  NEXT_PUBLIC_LOBBY: JSON.stringify([
    { config: lobbyTable, name: "Dev Lobby", tier: "Entry", tone: "violet", board: "amethyst" },
    { config: agentTable, name: "Dev Arena (agents)", tier: "Arena", tone: "neon", board: "emerald" },
    { config: humanTable, name: "Dev Human vs Byte", tier: "Arena", tone: "ember", board: "ruby" },
  ]),
};
writeFileSync(envFile, Object.entries(env).map(([k, v]) => `${k}='${v}'`).join("\n") + "\n", { mode: 0o600 });
console.log(`dev deployment ready; settings in ${envFile}`);
