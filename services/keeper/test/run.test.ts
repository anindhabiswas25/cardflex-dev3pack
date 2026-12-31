import { test } from "node:test";
import assert from "node:assert/strict";
import { Keypair, type Connection, type PublicKey } from "@solana/web3.js";
import { discriminatorOf, sizeOf } from "@card-flex/client-sdk";
import { runKeeper, withDeadline } from "../src/run.ts";
import type { Keeper } from "../src/keeper.ts";

test("CF-061: a slow table doesn't hold back others; reads are batched; no step on a stale snapshot", async () => {
  const tables = Array.from({ length: 30 }, () => Keypair.generate().publicKey);
  const slow = tables[0].toBase58();
  const calls = { slot: 0, multi: 0 };
  const per = {
    getSlot: async () => { calls.slot++; return 1; },
    getMultipleAccountsInfo: async (keys: PublicKey[]) => { calls.multi++; return keys.map(() => null); },
  } as unknown as Connection;
  const ticks = new Map<string, number>();
  const stale: string[] = [];
  const lastDone = new Map<string, number>();
  const keeper = {
    tick: async (c: PublicKey, snap: { at: number }) => {
      const id = c.toBase58();
      if (snap.at <= (lastDone.get(id) ?? 0)) stale.push(id);
      ticks.set(id, (ticks.get(id) ?? 0) + 1);
      if (id === slow) await new Promise((r) => setTimeout(r, 1_500)); // a commit + sync
      lastDone.set(id, Date.now());
      return { kind: "wait", why: "test" };
    },
  } as unknown as Keeper;
  const t0 = Date.now();
  await runKeeper(keeper, { per, tables: async () => tables, tickMs: 100, stop: () => Date.now() - t0 > 1_200, log: () => {} });

  const fast = ticks.get(tables[1].toBase58()) ?? 0;
  assert.equal(ticks.get(slow), 1, "the slow table is still in its one step");
  assert.ok(fast >= 6, `a fast table kept going (${fast} ticks)`);
  assert.ok(tables.slice(1).every((c) => (ticks.get(c.toBase58()) ?? 0) >= 6), "every fast table kept going");
  const rounds = calls.slot;
  assert.equal(calls.multi, rounds, "one batched read per round for 30 tables (not 30)");
  assert.deepEqual(stale, [], "no step on a snapshot taken before the table's previous step finished");
});

test("a read that never answers fails at its deadline instead of hanging the loop", async () => {
  await assert.rejects(withDeadline(new Promise(() => {}), 50), /no answer within 50 ms/);
});

test("a read that answers in time passes its value (and errors) through", async () => {
  assert.equal(await withDeadline(Promise.resolve(7), 1_000), 7);
  await assert.rejects(withDeadline(Promise.reject(new Error("boom")), 1_000), /boom/);
});

test("reads slow down only while every table is empty and between hands", async () => {
  const c = Keypair.generate().publicKey;
  const reads = async (occupied: number) => {
    let n = 0;
    const data = new Uint8Array(8 + sizeOf({ defined: { name: "TableRuntime" } })); // phase 0 = IDLE
    data.set(discriminatorOf("TableRuntime"), 0);
    data[8 + 32 + 32 + 1] = occupied; // after config, authority, max_seats
    const per = { getSlot: async () => { n++; return 1; }, getMultipleAccountsInfo: async (k: PublicKey[]) => k.map(() => ({ data, lamports: 1 })) } as unknown as Connection;
    const keeper = { tick: async () => ({ kind: "wait", why: "test" }) } as unknown as Keeper;
    const t0 = Date.now();
    await runKeeper(keeper, { per, tables: async () => [c], tickMs: 50, idleTickMs: 400, stop: () => Date.now() - t0 > 1_000, log: () => {} });
    return n;
  };
  const [idle, busy] = await Promise.all([reads(0), reads(1)]);
  assert.ok(idle <= 4, `idle: ${idle} reads in 1 s`);
  assert.ok(busy >= 10, `a seated player: ${busy} reads in 1 s`);
});
