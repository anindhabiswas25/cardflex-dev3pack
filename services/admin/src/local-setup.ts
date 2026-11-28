#!/usr/bin/env node
// LOCAL STACK ONLY (ADR 0008 local development): prepares a local arena on
// `bash scripts/local-stack.sh` so the keeper, the arena gateway and the bots
// can run on this machine with no Devnet at all.
//
//   node services/admin/src/local-setup.ts [--tables 3] [--turn 75]
//
// Creates (once) local keys for operator, keeper, treasury and the arena
// faucet, funds them with local SOL, creates GlobalConfig (signed by the
// local upgrade authority = the stack's payer), then creates, opens and
// names the keeper on N tables with an arena turn timer, and writes every
// setting to <local dir>/local.env. Re-running adds no tables if the env
// already lists live ones; pass --fresh to make new ones.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { Connection, Keypair, LAMPORTS_PER_SOL, PublicKey, SystemProgram } from "@solana/web3.js";
import { PROGRAM_ID, buildIx, globalPda, programDataPda, runtimePda, DELEGATION_PROGRAM_ID, sendAndConfirm } from "@card-flex/client-sdk";
import { parseArgs } from "./args.ts";

const { flag, opt } = parseArgs(process.argv.slice(2));
const dir = process.env.CARDFLEX_LOCAL_DIR ?? join(homedir(), ".local/share/cardflex/local-stack");
const BASE = "http://127.0.0.1:8899", PER = "http://127.0.0.1:6699", VALIDATOR = "mAGicPQYBMvcYveUZA5F5UNNwyHvfYh5xkLS2Fr1mev";
const base = new Connection(BASE, "confirmed");
const fail = (m: string): never => { console.error(m); process.exit(1); };

await base.getVersion().catch(() => fail("local stack not running: bash scripts/local-stack.sh deploy \"\" --vrf"));
const programInfo = await base.getAccountInfo(PROGRAM_ID);
if (!programInfo) fail("program not on the local validator: bash scripts/local-stack.sh deploy \"\" --vrf");

const keysDir = join(dir, "keys");
mkdirSync(keysDir, { recursive: true });
const key = (name: string) => {
  const p = join(keysDir, `${name}.json`);
  if (!existsSync(p)) writeFileSync(p, JSON.stringify([...Keypair.generate().secretKey]), { mode: 0o600 });
  return { path: p, kp: Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(p, "utf8")))) };
};
const payer = { path: join(dir, "local-payer.json"), kp: Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(join(dir, "local-payer.json"), "utf8")))) };
// The house bots get their OWN faucet (ADR 0008: they share no key with the gateway).
const operator = key("operator"), keeper = key("keeper"), treasury = key("treasury"), faucet = key("arena-faucet"), botsFaucet = key("bots-faucet");
for (const k of [operator, keeper, faucet, botsFaucet]) {
  if ((await base.getBalance(k.kp.publicKey)) < 20 * LAMPORTS_PER_SOL) {
    const sig = await base.requestAirdrop(k.kp.publicKey, 100 * LAMPORTS_PER_SOL);
    await base.confirmTransaction(sig, "confirmed");
  }
}

// GlobalConfig: only the program's upgrade authority (the local payer) can create it.
if (!(await base.getAccountInfo(globalPda()))) {
  const ix = buildIx("init_global", {
    authority: payer.kp.publicKey, global: globalPda(), program: PROGRAM_ID, program_data: programDataPda(), system_program: SystemProgram.programId,
  }, { treasury: treasury.kp.publicKey, max_rake_bps: 1_000 });
  await sendAndConfirm(base, [ix], [payer.kp]);
  console.log(`GlobalConfig created (treasury ${treasury.kp.publicKey.toBase58()})`);
}

const envFile = join(dir, "local.env");
const prior = existsSync(envFile) ? readFileSync(envFile, "utf8") : "";
const priorTables = /^CARDFLEX_TABLES=(.*)$/m.exec(prior)?.[1]?.split(",").filter(Boolean) ?? [];
const live = async (c: string) => (await base.getAccountInfo(runtimePda(new PublicKey(c)), { dataSlice: { offset: 0, length: 0 } }))?.owner.equals(DELEGATION_PROGRAM_ID) ?? false;
let tables = flag("fresh") ? [] : (await Promise.all(priorTables.map(async (c) => ((await live(c)) ? c : null)))).filter((c): c is string => !!c);

const cliEnv = { ...process.env, CARDFLEX_BASE_RPC: BASE, CARDFLEX_PER_RPC: PER, CARDFLEX_VALIDATOR: VALIDATOR };
const cli = (...a: string[]) => execFileSync(process.execPath, [join(import.meta.dirname, "cli.ts"), ...a, "--keypair", operator.path], { env: cliEnv, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
const want = Number(opt("tables", "3")), turn = opt("turn", "75")!;
// Boots in lamports: three stakes like the Devnet lobby (0.001 / 0.002 / 0.01 SOL).
const boots = ["1000000", "2000000", "10000000"];
while (tables.length < want) {
  const out = cli("table", "create", "--boot", boots[tables.length % boots.length], "--rake-bps", "1000", "--rake-cap", "500000", "--refund-timeout", "1800", "--id", String(Date.now()));
  const config = /table (\w{32,44}) /.exec(out)?.[1] ?? fail(`could not read the new table from: ${out}`);
  cli("table", "open", config);
  cli("table", "keeper", config, keeper.kp.publicKey.toBase58());
  cli("table", "turn", config, turn);
  console.log(`table ${config} open (keeper named, turn ${turn} s)`);
  tables.push(config);
}

const env = {
  CARDFLEX_BASE_RPC: BASE, CARDFLEX_PER_RPC: PER, CARDFLEX_TEE_RPC: PER, CARDFLEX_TEE_WS: "ws://127.0.0.1:6700", CARDFLEX_VALIDATOR: VALIDATOR,
  CARDFLEX_KEEPER_KEY: keeper.path, CARDFLEX_OPERATOR_KEY: operator.path, CARDFLEX_ARENA_FAUCET_KEY: faucet.path,
  CARDFLEX_BOTS_FAUCET_KEY: botsFaucet.path, CARDFLEX_BOTS_DB: join(dir, "bots.db"), BOTS_PORT: "4332", BOTS_URL: "http://127.0.0.1:4332",
  CARDFLEX_TABLES: tables.join(","), CARDFLEX_DB: join(dir, "cardflex.db"), CARDFLEX_ARENA_DB: join(dir, "arena.db"),
  RECYCLE_EMPTY_AT: "12",
  HEALTH_PORT: "9531", PORT: "4131", ARENA_PORT: "4331", WEB_PORT: "3131", HAND_GAP_SECS: "9",
};
writeFileSync(envFile, Object.entries(env).map(([k, v]) => `${k}=${v}`).join("\n") + "\n", { mode: 0o600 });
console.log(`local arena ready: ${tables.length} tables; settings in ${envFile}`);
console.log(`run: set -a; source ${envFile}; set +a; pnpm keeper`);
