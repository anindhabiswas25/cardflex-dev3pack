// A public projection for the indexer. The API service never needs read
// permission on the database containing the gateway's wallet and session keys.
import type { DatabaseSync } from "node:sqlite";

export function attachPublicRecords(db: DatabaseSync, path: string) {
  db.prepare("ATTACH DATABASE ? AS records").run(path);
  const projections = [
    { table: "worlds", key: "world_id", columns: ["world_id", "table_config", "mode", "hands_total"] },
    { table: "bot_wallets", key: "wallet", columns: ["wallet", "name"] },
    { table: "runs", key: "run_id", columns: ["run_id", "callsign", "wallet", "world_id", "seat", "status", "deposit", "boot", "final_stack", "placed", "hands_played", "end_reason", "created_at", "ended_at", "verified", "moves", "source"] },
  ];
  db.exec("BEGIN");
  try {
    for (const { table, key, columns } of projections) {
      const cols = columns.join(", ");
      const rows = `SELECT ${cols} FROM main.${table}`;
      const published = `public_${table}`;
      db.exec(`
        CREATE TABLE IF NOT EXISTS records.${published} AS ${rows} LIMIT 0;
        DROP VIEW IF EXISTS records.${table};
      `);
      // A projection made by an older gateway lacks newer columns: add them.
      const have = new Set((db.prepare(`SELECT name FROM records.pragma_table_info(?)`).all(published) as { name: string }[]).map((c) => c.name));
      for (const c of columns) if (!have.has(c)) db.exec(`ALTER TABLE records.${published} ADD COLUMN ${c}`);
      db.exec(`
        CREATE UNIQUE INDEX IF NOT EXISTS records.idx_${table} ON ${published}(${key});
        CREATE VIEW IF NOT EXISTS records.${table} AS SELECT ${cols} FROM ${published};
        DELETE FROM records.${published};
        INSERT INTO records.${published} ${rows};
      `);
      for (const event of table === "runs" ? ["INSERT", "UPDATE"] : ["INSERT"]) {
        db.exec(`CREATE TEMP TRIGGER publish_${table}_${event} AFTER ${event} ON main.${table}
          BEGIN INSERT OR REPLACE INTO ${published} (${cols}) VALUES (${columns.map((c) => "NEW." + c).join(", ")}); END`);
      }
    }
    db.exec("COMMIT");
  } catch (e) { db.exec("ROLLBACK"); throw e; }
}
