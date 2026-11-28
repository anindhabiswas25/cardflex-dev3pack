// Public table addresses only. The operator writes this database and the gateway
// reads it when allocating a new world. Retirement never interrupts an active run.
import { DatabaseSync } from "node:sqlite";
import { PublicKey } from "@solana/web3.js";

export type PoolMode = "arena" | "human";

export class ArenaPool {
  private db: DatabaseSync;
  constructor(path: string, readOnly = true) {
    this.db = new DatabaseSync(path, { readOnly });
    this.db.exec("PRAGMA busy_timeout = 5000");
    if (!readOnly) this.db.exec("CREATE TABLE IF NOT EXISTS pool (address TEXT PRIMARY KEY, mode TEXT NOT NULL CHECK(mode IN ('arena','human')))");
  }

  list() {
    return this.db.prepare("SELECT address, mode FROM pool ORDER BY address").all() as { address: string; mode: PoolMode }[];
  }

  add(address: PublicKey, mode: PoolMode) {
    this.db.prepare("INSERT INTO pool VALUES (?, ?) ON CONFLICT(address) DO UPDATE SET mode = excluded.mode").run(address.toBase58(), mode);
  }

  retire(address: PublicKey) {
    this.db.prepare("DELETE FROM pool WHERE address = ?").run(address.toBase58());
  }

  close() { this.db.close(); }
}
