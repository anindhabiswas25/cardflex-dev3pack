// CF-101/102: read-only evidence for a settled simulator or real Byte world.
// Log only totals. Hand records are passed directly to the offline verifier.
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { loadVerifier, verifierWasmUrl } from "@card-flex/client-sdk";

export async function auditWorld(id: string, gatewayLog: string, botsLog: string) {
  const env = process.env;
  if (!env.CARDFLEX_ARENA_DB || !env.CARDFLEX_DB || !env.CARDFLEX_BASE_RPC || !env.CARDFLEX_DEVNET_KEYPAIR) {
    throw new Error("set CARDFLEX_ARENA_DB, CARDFLEX_DB, CARDFLEX_BASE_RPC and the simulation payer path CARDFLEX_DEVNET_KEYPAIR");
  }
  const db = new DatabaseSync(env.CARDFLEX_ARENA_DB, { readOnly: true });
  const index = new DatabaseSync(env.CARDFLEX_DB, { readOnly: true });
  try {
    const world = db.prepare("SELECT table_config, status, start_hand, last_hand, hands_total, hands_done FROM worlds WHERE world_id = ?").get(id);
    if (!world || world.status !== "ended" || world.start_hand === null || world.last_hand === null) throw new Error("world has not finished with revealed hands");
    const runs = db.prepare("SELECT status, paid FROM runs WHERE world_id = ?").all(id);
    const records = index.prepare("SELECT record_json FROM hands WHERE config = ? AND CAST(hand_no AS INTEGER) BETWEEN ? AND ?").all(world.table_config, Number(world.start_hand), Number(world.last_hand));
    const verifier = await loadVerifier(readFileSync(verifierWasmUrl));
    const valid = records.filter((r) => verifier.verify(JSON.parse(String(r.record_json))).overall === "VALID").length;
    const audit = spawnSync(process.execPath, [new URL("../../../packages/probes/src/reconcile.mjs", import.meta.url).pathname, "--table", String(world.table_config), "--strict"], { encoding: "utf8", timeout: 60_000 });
    const secretish = /token=|Bearer\s+\S+|cfa_[A-Za-z0-9_-]{32}|\b(?:secretKey|salt|seed|cards)["']?\s*[:=]|(?:10|[2-9TJQKA])[♠♥♦♣]|\[\s*\d{1,3}(,\s*\d{1,3}){31,}\s*\]/i;
    const clean = (file: string) => {
      const log = readFileSync(file, "utf8");
      return log.trim().length > 0 && !secretish.test(log);
    };
    return {
      allRunsPaid: runs.length > 0 && runs.every((r) => r.status === "finished" && r.paid !== null),
      allHandsVerified: valid > 0 && valid === records.length && valid === world.hands_done && valid === world.hands_total,
      exactVault: audit.status === 0,
      gatewayLogClean: clean(gatewayLog), botsLogClean: clean(botsLog),
    };
  } finally { index.close(); db.close(); }
}

if (import.meta.main) {
  const [id, gatewayLog, botsLog] = process.argv.slice(2);
  if (!id || !gatewayLog || !botsLog) throw new Error("usage: world-audit <world> <gateway log> <bots log>");
  const checks = await auditWorld(id, gatewayLog, botsLog);
  console.log(id, checks);
  if (!Object.values(checks).every(Boolean)) process.exitCode = 1;
}
