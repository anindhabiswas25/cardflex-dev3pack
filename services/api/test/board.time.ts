// How long the player board takes with many hands (CF-114). Made-up hands in a
// temporary database: node test/board.time.ts [hands=50000]
import { mkdtempSync, rmSync } from "node:fs";
import { monitorEventLoopDelay, performance } from "node:perf_hooks";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PlayerBoard } from "../src/board.ts";
import { startServer } from "../src/server.ts";
import { Store } from "../src/store.ts";
import { seedHand, seedMany, wallet } from "./seed.ts";

const count = Number(process.argv[2] ?? 50_000);
const dir = mkdtempSync(join(tmpdir(), "cf-board-time-"));
const ms = (x: number) => `${x.toFixed(1)} ms`;
async function blocked(what: string, f: () => Promise<unknown>) {
  const h = monitorEventLoopDelay({ resolution: 1 });
  h.enable();
  await new Promise((r) => setTimeout(r, 20));
  const t0 = performance.now();
  await f();
  const took = performance.now() - t0;
  await new Promise((r) => setTimeout(r, 20));
  h.disable();
  console.log(`${what}: ${ms(took)}, longest block ${ms(h.max / 1e6)}`);
}
try {
  for (const days of [60, 1]) {
    const file = join(dir, `${days}.db`), store = new Store(file), keeper = new Store(file);
    seedMany(store, count, { days });
    console.log(`\n${count} hands over ${days} day(s)`);
    const board = new PlayerBoard(store, undefined, 0);
    await blocked("first build", () => board.refresh());
    seedHand(keeper, { table: wallet(900_009), no: 1, at: Date.UTC(2026, 9, 1), wallets: [wallet(1), wallet(2)], winners: [0] });
    await blocked("refresh after one new hand", () => board.refresh());
    await blocked("refresh with nothing new", () => board.refresh());
    const server = await startServer(store, 0, "127.0.0.1", undefined, new PlayerBoard(store));
    const at = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    for (const path of ["/leaderboard?limit=100", `/players/${wallet(0)}/card`]) {
      const times: number[] = [];
      for (let i = 0; i < 201; i++) { const t0 = performance.now(); await (await fetch(at + path)).json(); times.push(performance.now() - t0); }
      const [first, ...rest] = times;
      rest.sort((a, b) => a - b);
      console.log(`${path.slice(0, 22)}…: first ${ms(first)}, cached p50 ${ms(rest[100])}, p99 ${ms(rest[197])}, max ${ms(rest[199])}`);
    }
    server.close();
  }
} finally { rmSync(dir, { recursive: true }); }
