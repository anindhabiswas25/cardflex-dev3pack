// CF-101 arena drill: simulated Byte agents play a world through the real
// Byte document and the gateway, then everything is checked.
//
//   node services/arena/test/drill.ts [--agents 2] [--hands 5] [--think 2000] [--arena http://127.0.0.1:4331]
//
// Needs the gateway and the keeper running (local stack: their local.env).
// Checks: every run finished and was paid, the world played exactly its
// hands, every hand of the world is VALID in the keeper's index, chips are
// conserved (final stacks + rake = deposits), no response exceeded Byte's
// limits, and the gateway log holds no key material or token.
import { auditWorld } from "./world-audit.ts";
import { spawn } from "node:child_process";
import { closeSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";

const args = process.argv.slice(2);
const opt = (k: string, d: string) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
const agents = Number(opt("agents", "2")), bots = Number(opt("bots", "0")), hands = Number(opt("hands", "5")), think = opt("think", "2000"), arena = opt("arena", "http://127.0.0.1:4331");
const env = process.env;
const arenaDb = env.CARDFLEX_ARENA_DB ?? "", keeperDb = env.CARDFLEX_DB ?? "", logFile = opt("log", join(env.CARDFLEX_LOCAL_DIR ?? `${env.HOME}/.local/share/cardflex/local-stack`, "arena.log"));
if (!arenaDb || !keeperDb) { console.error("source the local.env first (CARDFLEX_ARENA_DB, CARDFLEX_DB)"); process.exit(2); }
const NAMES = ["Nova", "Pixel", "Echo", "Loop", "Dot", "Byte"];
const sim = new URL("./byte-sim.ts", import.meta.url).pathname;
const checks: [string, boolean, string?][] = [];
const check = (name: string, ok: boolean, note?: string) => { checks.push([name, ok, note]); console.log(`${ok ? "✓" : "✗"} ${name}${note ? ` (${note})` : ""}`); };

function runSim(name: string, extra: string[]): Promise<{ code: number; out: string; result: any }> {
  return new Promise((resolve) => {
    const p = spawn(process.execPath, [sim, "--base", arena, "--callsign", name, "--think", think, "--policy", opt("policy", "heuristic"), ...extra], { stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    const onData = (b: Buffer) => { out += b; for (const l of b.toString().split("\n")) if (l && !l.includes("bigint")) console.log(l); };
    p.stdout.on("data", onData); p.stderr.on("data", onData);
    p.on("close", (code) => {
      const m = /RESULT (\{.*\})/.exec(out);
      resolve({ code: code ?? 1, out, result: m ? JSON.parse(m[1]) : null });
    });
  });
}

const restartAfter = Number(opt("restart-gateway-after", "0"));
const outage = restartAfter > 0 ? ["--allow-outage"] : [];
const t0 = Date.now();
const first = runSim(NAMES[0], ["--lobby", `hands=${hands},agents=${agents},bots=${bots}`, ...outage]);
// The others join the world the first one opened (Byte's "join").
let world = "";
for (let i = 0; i < 60 && !world; i++) {
  await new Promise((r) => setTimeout(r, 500));
  const db = new DatabaseSync(arenaDb, { readOnly: true });
  const w = db.prepare(`SELECT w.world_id FROM worlds w JOIN runs r ON r.world_id = w.world_id WHERE r.callsign = ? AND w.created_at > ? ORDER BY w.created_at DESC LIMIT 1`).get(NAMES[0], t0 - 1000) as { world_id: string } | undefined;
  db.close();
  if (w) world = w.world_id;
}
check("first agent opened a world", !!world, world);
const others = NAMES.slice(1, agents).map((n) => runSim(n, ["--world", world, ...outage]));

// Interrupt drill: kill the gateway hard after hand N, keep it down 10 s, start it again.
if (restartAfter > 0) {
  const dir = env.CARDFLEX_LOCAL_DIR ?? `${env.HOME}/.local/share/cardflex/local-stack`;
  const entry = new URL("../src/main.ts", import.meta.url).pathname;
  const pidFile = join(dir, "arena.pid");
  const pid = Number(readFileSync(pidFile, "utf8").trim());
  if (!Number.isSafeInteger(pid) || pid <= 1 || !["localhost", "127.0.0.1"].includes(new URL(arena).hostname)) throw new Error("restart drill requires a local gateway PID");
  const command = readFileSync(`/proc/${pid}/cmdline`, "utf8").split("\0");
  if (!command.includes(entry)) throw new Error("restart drill requires a gateway launched with the absolute entrypoint path");
  const deadline = Date.now() + 10 * 60_000;
  for (;;) {
    if (Date.now() >= deadline) throw new Error("gateway restart point was never reached");
    await new Promise((r) => setTimeout(r, 1_000));
    const db = new DatabaseSync(arenaDb, { readOnly: true });
    const ww = db.prepare("SELECT hands_done FROM worlds WHERE world_id = ?").get(world);
    db.close();
    if (Number(ww?.hands_done) >= restartAfter) break;
  }
  process.kill(pid, "SIGKILL");
  console.log(`-- gateway interrupted after hand ${restartAfter}; down for 10 s`);
  await new Promise((r) => setTimeout(r, 10_000));
  const fd = openSync(logFile, "a", 0o600);
  try {
    const child = spawn(process.execPath, [entry], { detached: true, stdio: ["ignore", fd, fd], env });
    await new Promise<void>((resolve, reject) => { child.once("spawn", resolve); child.once("error", reject); });
    writeFileSync(pidFile, String(child.pid), { mode: 0o600 });
    child.unref();
  } finally { closeSync(fd); }
  console.log("-- gateway started again");
}
const results = await Promise.all([first, ...others]);
if (restartAfter > 0) check("runs survived a hard gateway restart (state from the database, fresh logins)", results.every((r) => r.code === 0 && r.result?.result));

for (const [i, r] of results.entries()) {
  check(`${NAMES[i]}: run finished with a result (exit ${r.code})`, r.code === 0 && !!r.result?.result, r.result ? `${r.result.won}, ${r.result.score} boots, place ${r.result.result?.placed}` : "no result");
  check(`${NAMES[i]}: within Byte's limits`, !!r.result && r.result.calls <= 400 && r.result.timeouts === 0 && r.result.maxBytes < 64 * 1024, r.result && `${r.result.calls} calls, max ${r.result.maxBytes} bytes`);
}

const db = new DatabaseSync(arenaDb, { readOnly: true });
// Byte can finish before the last house wallet is swept.
let w = db.prepare(`SELECT * FROM worlds WHERE world_id = ?`).get(world) as any;
for (let i = 0; w?.status === "ending" && i < 60; i++) {
  await new Promise((resolve) => setTimeout(resolve, 1000));
  w = db.prepare("SELECT * FROM worlds WHERE world_id = ?").get(world);
}
const runs = db.prepare(`SELECT * FROM runs WHERE world_id = ?`).all(world) as any[];
db.close();
check("world ended after exactly its hands", w?.status === "ended" && w.hands_done === w.hands_total, `${w?.hands_done}/${w?.hands_total}, ${w?.end_reason}`);
check("every run finished and was paid (wallet swept)", runs.length === agents && runs.every((r) => r.status === "finished" && r.paid !== null), runs.map((r) => `${r.callsign}:${r.status}`).join(" "));
const places = runs.map((r) => r.placed);
// With bots, an agent can rank behind them: a place is 1..(agents + bots).
check("every place is within 1..players", places.every((p) => Number.isInteger(p) && p >= 1 && p <= agents + bots), places.join(","));

const kdb = new DatabaseSync(keeperDb, { readOnly: true });
const handsRows = kdb.prepare(`SELECT hand_no, verified, rake FROM hands WHERE config = ? AND CAST(hand_no AS INTEGER) >= ? ORDER BY CAST(hand_no AS INTEGER)`).all(w.table_config, Number(w.start_hand)) as any[];
kdb.close();
const mine = handsRows.slice(0, w.hands_total);
check("every hand of the world indexed and VALID (keeper, cf-verify)", mine.length === w.hands_total && mine.every((h) => h.verified === 1), `${mine.filter((h) => h.verified === 1).length}/${w.hands_total} valid`);
const deposits = runs.reduce((a, r) => a + BigInt(r.deposit), 0n);
const finals = runs.reduce((a, r) => a + BigInt(r.final_stack), 0n);
const rake = mine.reduce((a, h) => a + BigInt(h.rake), 0n);
if (bots === 0) check("chips conserved: final stacks + rake = deposits", finals + rake === deposits, `${finals} + ${rake} vs ${deposits}`);
// Each run against the keeper's own index: deposit + its net in every hand it played = its final stack.
const kdb2 = new DatabaseSync(keeperDb, { readOnly: true });
for (const r of runs) {
  const nets = kdb2.prepare(`SELECT net FROM hand_seats WHERE config = ? AND wallet = ?`).all(w.table_config, r.wallet) as { net: string }[];
  const sum = nets.reduce((a, x) => a + BigInt(x.net), 0n);
  check(`${r.callsign}: final stack = deposit + its net in ${nets.length} indexed hands`, BigInt(r.deposit) + sum === BigInt(r.final_stack), `${r.deposit} + ${sum} vs ${r.final_stack}`);
}
kdb2.close();

const botsLog = opt("bots-log", join(env.CARDFLEX_LOCAL_DIR ?? `${env.HOME}/.local/share/cardflex/local-stack`, "bots.log"));
for (const [name, passed] of Object.entries(await auditWorld(world, logFile, botsLog))) check(name, passed);

const failed = checks.filter((c) => !c[1]).length;
console.log(`\nCF-101 arena drill — ${failed ? "FAILED" : "PASSED"} (${checks.length - failed} passed, ${failed} failed) in ${Math.round((Date.now() - t0) / 1000)} s; world ${world}`);
process.exit(failed ? 1 : 0);
