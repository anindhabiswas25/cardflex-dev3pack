// Arena gateway storage (node:sqlite, like services/api, ADR 0006).
//
// Secrets: `run_keys` holds each run's Devnet wallet and session key (the
// gateway is the custodian of that seat, ADR 0008). They never leave this
// file's table: no API response, log line or other table carries them. The
// database file must be private to the gateway (0600, its own user).
import { DatabaseSync } from "node:sqlite";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { chmodSync, closeSync, existsSync, openSync } from "node:fs";

/**
 * Opens a SQLite file that holds keys, private to this user from the first
 * byte: owner-only umask while SQLite creates it and its -wal/-shm files,
 * the file pre-created 0600, and all three chmod-ed 0600 (an older file too).
 */
export function openPrivateDb(path: string): DatabaseSync {
  if (path === ":memory:") return new DatabaseSync(path);
  const old = process.umask(0o077);
  try {
    if (!existsSync(path)) closeSync(openSync(path, "wx", 0o600));
    const db = new DatabaseSync(path);
    db.exec("PRAGMA journal_mode = WAL;");
    for (const f of [path, `${path}-wal`, `${path}-shm`]) if (existsSync(f)) chmodSync(f, 0o600);
    return db;
  } finally { process.umask(old); }
}

export type RunStatus = "waiting" | "seating" | "playing" | "leaving" | "paying" | "finished";
export type WorldStatus = "waiting" | "running" | "ending" | "ended";
export type Mode = "arena";

export type RunRow = {
  run_id: string; callsign: string; world_id: string; seat: number; wallet: string; session: string;
  status: RunStatus; deposit: string; boot: string; created_at: number; started_hand: string | null;
  hands_played: number; final_stack: string | null; paid: string | null; placed: number | null;
  end_reason: string | null; ended_at: number | null; last_error: string | null;
  /** 1 = started with the operator's start key (ARENA_START_KEY): only these count in agent records. */
  verified?: number;
  /** Moves that landed (state/wait calls don't count). */
  moves?: number;
  /** Per-run hand counters (JSON `RunStats`, view.ts) for Byte's bets; from revealed hands only. */
  stats?: string | null;
  /** 'byte' (started from a Byte game) or 'api' (a developer's own agent, with its agent key). */
  source?: string;
};
/** A developer's own agent (CF-104 bring your own agent): the name it owns. Only the key's hash is kept. */
export type AgentKeyRow = { name: string; key_hash: string; created_at: number };
export type WorldRow = {
  world_id: string; table_config: string; mode: Mode; hands_total: number; agents: number; bots: number;
  status: WorldStatus; created_at: number; started_at: number | null; start_hand: string | null;
  hands_done: number; end_reason: string | null;
  /** The last revealed hand counted for this world (a restart must not count it again). */
  last_hand?: string | null;
};
/** Who sits where, per sit-down (feeds names on stream and agent records). */
export type SeatRow = { table_config: string; seat: number; epoch: number; kind: "agent" | "bot" | "human"; name: string; run_id: string | null; world_id: string | null; from_hand: string; to_hand: string | null };

export const hashKey = (apiKey: string) => createHash("sha256").update(apiKey).digest("hex");
export const newId = (prefix: string) => `${prefix}_${randomBytes(6).toString("hex")}`;
export const newApiKey = () => `cfa_${randomBytes(24).toString("base64url")}`;
/** CF-113: the secret in a run's stream URL that unlocks its own seen cards (run ids are public). */
export const newWatchKey = () => `cfw_${randomBytes(18).toString("base64url")}`;

export class Store {
  readonly db: DatabaseSync;
  constructor(path = ":memory:") {
    this.db = openPrivateDb(path);
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS worlds (
        world_id TEXT PRIMARY KEY, table_config TEXT NOT NULL, mode TEXT NOT NULL, hands_total INTEGER NOT NULL,
        agents INTEGER NOT NULL, bots INTEGER NOT NULL, status TEXT NOT NULL, created_at INTEGER NOT NULL,
        started_at INTEGER, start_hand TEXT, hands_done INTEGER NOT NULL DEFAULT 0, end_reason TEXT);
      CREATE INDEX IF NOT EXISTS worlds_table ON worlds (table_config, status);
      CREATE TABLE IF NOT EXISTS runs (
        run_id TEXT PRIMARY KEY, api_key_hash TEXT UNIQUE NOT NULL, callsign TEXT NOT NULL, world_id TEXT NOT NULL,
        seat INTEGER NOT NULL, wallet TEXT NOT NULL, session TEXT NOT NULL, status TEXT NOT NULL, deposit TEXT NOT NULL,
        boot TEXT NOT NULL, created_at INTEGER NOT NULL, started_hand TEXT, hands_played INTEGER NOT NULL DEFAULT 0,
        final_stack TEXT, paid TEXT, placed INTEGER, end_reason TEXT, ended_at INTEGER, last_error TEXT);
      CREATE INDEX IF NOT EXISTS runs_world ON runs (world_id);
      CREATE INDEX IF NOT EXISTS runs_wallet ON runs (wallet);
      CREATE TABLE IF NOT EXISTS run_keys (run_id TEXT PRIMARY KEY, wallet_secret BLOB NOT NULL, session_secret BLOB NOT NULL);
      CREATE TABLE IF NOT EXISTS seats (
        table_config TEXT NOT NULL, seat INTEGER NOT NULL, epoch INTEGER NOT NULL, kind TEXT NOT NULL, name TEXT NOT NULL,
        run_id TEXT, world_id TEXT, from_hand TEXT NOT NULL, to_hand TEXT, PRIMARY KEY (table_config, seat, epoch));
    `);
    // CF-098: house bot wallets, so records can tell a human opponent from a bot.
    this.db.exec(`CREATE TABLE IF NOT EXISTS bot_wallets (wallet TEXT PRIMARY KEY, name TEXT NOT NULL)`);
    // Added after the first local databases existed.
    try { this.db.exec(`ALTER TABLE worlds ADD COLUMN last_hand TEXT`); } catch { /* already there */ }
    try { this.db.exec(`ALTER TABLE runs ADD COLUMN verified INTEGER NOT NULL DEFAULT 0`); } catch { /* already there */ }
    try { this.db.exec(`ALTER TABLE runs ADD COLUMN moves INTEGER NOT NULL DEFAULT 0`); } catch { /* already there */ }
    try { this.db.exec(`ALTER TABLE runs ADD COLUMN source TEXT NOT NULL DEFAULT 'byte'`); } catch { /* already there */ }
    try { this.db.exec(`ALTER TABLE runs ADD COLUMN stats TEXT`); } catch { /* already there */ }
    // CF-113: hash of the run's watch key (its stream's secret); never read back out, like the api key hash.
    try { this.db.exec(`ALTER TABLE runs ADD COLUMN watch_key_hash TEXT`); } catch { /* already there */ }
    // Developers' own agents: a name (case-insensitive, unique) bound to a key.
    this.db.exec(`CREATE TABLE IF NOT EXISTS agent_keys (name TEXT PRIMARY KEY COLLATE NOCASE, key_hash TEXT UNIQUE NOT NULL, created_at INTEGER NOT NULL)`);
  }

  // ---- worlds ----
  addWorld(w: WorldRow) {
    this.db.prepare(`INSERT INTO worlds (world_id, table_config, mode, hands_total, agents, bots, status, created_at, started_at, start_hand, hands_done, end_reason, last_hand)
      VALUES (:world_id,:table_config,:mode,:hands_total,:agents,:bots,:status,:created_at,:started_at,:start_hand,:hands_done,:end_reason,:last_hand)`).run({ ...w, last_hand: w.last_hand ?? null });
  }
  world(id: string): WorldRow | undefined { return this.db.prepare(`SELECT * FROM worlds WHERE world_id = ?`).get(id) as WorldRow | undefined; }
  openWorldOn(table: string): WorldRow | undefined {
    return this.db.prepare(`SELECT * FROM worlds WHERE table_config = ? AND status IN ('waiting','running','ending') ORDER BY created_at DESC LIMIT 1`).get(table) as WorldRow | undefined;
  }
  liveWorlds(): WorldRow[] { return this.db.prepare(`SELECT * FROM worlds WHERE status IN ('waiting','running','ending') ORDER BY created_at`).all() as WorldRow[]; }
  recentWorlds(limit = 50): WorldRow[] { return this.db.prepare(`SELECT * FROM worlds ORDER BY created_at DESC LIMIT ?`).all(limit) as WorldRow[]; }
  updateWorld(id: string, f: Partial<WorldRow>) { this.update("worlds", "world_id", id, f); }

  // ---- runs ----
  addRun(r: RunRow, apiKey: string, walletSecret: Uint8Array, sessionSecret: Uint8Array, watchKey?: string) {
    this.db.exec("BEGIN");
    try {
      this.db.prepare(`INSERT INTO runs (run_id, api_key_hash, callsign, world_id, seat, wallet, session, status, deposit, boot, created_at, started_hand, hands_played, final_stack, paid, placed, end_reason, ended_at, last_error, verified, source)
        VALUES (:run_id,:api_key_hash,:callsign,:world_id,:seat,:wallet,:session,:status,:deposit,:boot,:created_at,:started_hand,:hands_played,:final_stack,:paid,:placed,:end_reason,:ended_at,:last_error,:verified,:source)`)
        .run({ ...r, verified: r.verified ?? 0, source: r.source ?? "byte", api_key_hash: hashKey(apiKey) });
      this.db.prepare(`INSERT INTO run_keys VALUES (?, ?, ?)`).run(r.run_id, walletSecret, sessionSecret);
      if (watchKey) this.db.prepare(`UPDATE runs SET watch_key_hash = ? WHERE run_id = ?`).run(hashKey(watchKey), r.run_id);
      this.db.exec("COMMIT");
    } catch (e) { this.db.exec("ROLLBACK"); throw e; }
  }
  /** CF-113: does `watchKey` belong to run `id`? (Compares hashes; a run without a key matches nothing.) */
  watchKeyMatches(id: string, watchKey: string): boolean {
    const row = this.db.prepare(`SELECT watch_key_hash FROM runs WHERE run_id = ?`).get(id) as { watch_key_hash: string | null } | undefined;
    if (!row?.watch_key_hash || !watchKey) return false;
    const a = Buffer.from(row.watch_key_hash, "hex"), b = Buffer.from(hashKey(watchKey), "hex");
    return a.length === b.length && timingSafeEqual(a, b);
  }
  run(id: string): RunRow | undefined { return this.db.prepare(`SELECT ${RUN_COLS} FROM runs WHERE run_id = ?`).get(id) as RunRow | undefined; }
  runByKey(apiKey: string): RunRow | undefined { return this.db.prepare(`SELECT ${RUN_COLS} FROM runs WHERE api_key_hash = ?`).get(hashKey(apiKey)) as RunRow | undefined; }
  // ---- developers' own agents ----
  addAgentKey(name: string, agentKey: string) {
    this.db.prepare(`INSERT INTO agent_keys (name, key_hash, created_at) VALUES (?, ?, ?)`).run(name, hashKey(agentKey), Date.now());
  }
  agentByKey(agentKey: string): AgentKeyRow | undefined { return this.db.prepare(`SELECT * FROM agent_keys WHERE key_hash = ?`).get(hashKey(agentKey)) as AgentKeyRow | undefined; }
  agentByName(name: string): AgentKeyRow | undefined { return this.db.prepare(`SELECT * FROM agent_keys WHERE name = ? COLLATE NOCASE`).get(name) as AgentKeyRow | undefined; }
  /** A name a Byte agent already plays under (verified runs from Byte): not registrable. */
  isByteName(name: string): boolean {
    return !!this.db.prepare(`SELECT 1 FROM runs WHERE callsign = ? COLLATE NOCASE AND verified = 1 AND source = 'byte' LIMIT 1`).get(name);
  }
  /** Unfinished runs of one developer agent (a cap per key). */
  openApiRuns(name: string): number {
    return (this.db.prepare(`SELECT COUNT(*) n FROM runs WHERE callsign = ? COLLATE NOCASE AND source = 'api' AND status <> 'finished'`).get(name) as { n: number }).n;
  }
  runsIn(worldId: string): RunRow[] { return this.db.prepare(`SELECT ${RUN_COLS} FROM runs WHERE world_id = ? ORDER BY created_at`).all(worldId) as RunRow[]; }
  liveRuns(): RunRow[] { return this.db.prepare(`SELECT ${RUN_COLS} FROM runs WHERE status != 'finished' ORDER BY created_at`).all() as RunRow[]; }
  runKeys(id: string): { wallet: Uint8Array; session: Uint8Array } | undefined {
    const k = this.db.prepare(`SELECT wallet_secret, session_secret FROM run_keys WHERE run_id = ?`).get(id) as { wallet_secret: Uint8Array; session_secret: Uint8Array } | undefined;
    return k && { wallet: new Uint8Array(k.wallet_secret), session: new Uint8Array(k.session_secret) };
  }
  updateRun(id: string, f: Partial<RunRow>) { this.update("runs", "run_id", id, f); }

  // ---- seats ----
  putSeat(s: SeatRow) {
    this.db.prepare(`INSERT OR REPLACE INTO seats VALUES (:table_config,:seat,:epoch,:kind,:name,:run_id,:world_id,:from_hand,:to_hand)`).run(s);
  }
  seat(table: string, seat: number, epoch: number): SeatRow | undefined {
    return this.db.prepare(`SELECT * FROM seats WHERE table_config = ? AND seat = ? AND epoch = ?`).get(table, seat, epoch) as SeatRow | undefined;
  }
  playerByWallet(wallet: string): { name: string; kind: "agent" | "bot" } | undefined {
    return this.db.prepare("SELECT callsign AS name, 'agent' AS kind FROM runs WHERE wallet = ? UNION ALL SELECT name, 'bot' FROM bot_wallets WHERE wallet = ? LIMIT 1").get(wallet, wallet) as { name: string; kind: "agent" | "bot" } | undefined;
  }
  addBotWallet(wallet: string, name: string) { this.db.prepare(`INSERT OR IGNORE INTO bot_wallets VALUES (?, ?)`).run(wallet, name); }
  /** ADR 0008: bots asked for by a world, before they sit (epoch -1 = "pending"). */
  clearPending(worldId: string) { this.db.prepare(`DELETE FROM seats WHERE world_id = ? AND epoch = -1`).run(worldId); }
  seatsByName(name: string): SeatRow[] { return this.db.prepare(`SELECT * FROM seats WHERE name = ? AND kind = 'agent' ORDER BY from_hand`).all(name) as SeatRow[]; }

  private update(table: string, key: string, id: string, f: Record<string, unknown>) {
    const cols = Object.keys(f);
    if (!cols.length) return;
    this.db.prepare(`UPDATE ${table} SET ${cols.map((c) => `${c} = :${c}`).join(", ")} WHERE ${key} = :__id`).run({ ...f, __id: id } as Record<string, string | number | null>);
  }
}

// Every run column except the api key hash (never read back out).
const RUN_COLS = "run_id, callsign, world_id, seat, wallet, session, status, deposit, boot, created_at, started_hand, hands_played, final_stack, paid, placed, end_reason, ended_at, last_error, verified, moves, source, stats";
