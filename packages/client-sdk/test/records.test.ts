import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { PublicKey } from "@solana/web3.js";
import { handRecordFromHandLog } from "../src/records.ts";
import { sizeOf } from "../src/borsh.ts";
import { handLogBytes } from "../src/testing.ts";

const probes = new URL("../../../docs/probes/", import.meta.url);

test("a revealed HandLog becomes exactly the published cf-hand-record/2", () => {
  const files = readdirSync(probes).filter((f) => /-game-hand\d+\.json$/.test(f)).slice(0, 4);
  assert.ok(files.length > 0);
  for (const f of files) {
    const rec = JSON.parse(readFileSync(new URL(f, probes), "utf8"));
    const got = handRecordFromHandLog(handLogBytes(rec), rec.hands);
    assert.deepEqual(got, rec, f);
  }
});

// Found by the arena gateway (ADR 0008): the next hand's first action writes
// its hand number into the action tail while the log still holds the last
// revealed hand. A record built then would mix two hands; it must be null.
test("no record from a log whose action tail belongs to the next hand", () => {
  const f = readdirSync(probes).filter((x) => /-game-hand\d+\.json$/.test(x))[0];
  const rec = JSON.parse(readFileSync(new URL(f, probes), "utf8"));
  const data = handLogBytes(rec, PublicKey.default);
  assert.ok(handRecordFromHandLog(data, rec.hands));
  const tailAt = 8 + sizeOf({ defined: { name: "HandLog" } });
  new DataView(data.buffer, data.byteOffset).setBigUint64(tailAt, BigInt(rec.hand_no) + 1n, true);
  assert.equal(handRecordFromHandLog(data, rec.hands), null);
});
