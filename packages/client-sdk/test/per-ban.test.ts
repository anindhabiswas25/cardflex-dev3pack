import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { Keypair } from "@solana/web3.js";
import { perConnection, perLogin, perPausedMs } from "../src/index.ts";

test("a PER ban pauses every request of the process; a plain 429 doesn't", async () => {
  let hits = 0, banned = false;
  const srv = createServer((req, res) => {
    if (req.url?.startsWith("/auth/challenge")) { res.end(JSON.stringify({ challenge: "hello" })); return; }
    hits++;
    if (banned) { res.writeHead(429).end('{"jsonrpc":"2.0","id":null,"error":{"code":-32005,"message":"client temporarily banned"}}'); return; }
    if (req.url === "/auth/login") { res.end(JSON.stringify({ token: "a.b.c" })); return; }
    if (hits === 2) { res.writeHead(429).end("slow down"); return; }
    let raw = ""; req.on("data", (c) => (raw += c)).on("end", () => res.end(JSON.stringify({ jsonrpc: "2.0", id: JSON.parse(raw).id, result: 7 })));
  });
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
  try {
    const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`, key = Keypair.generate();
    assert.equal((await perLogin(key, url)).token, "a.b.c");
    const conn = perConnection(null, url);
    assert.equal(await conn.getSlot(), 7); // one plain 429 on the way, retried by web3.js
    assert.equal(perPausedMs(), 0);
    banned = true; hits = 0;
    await assert.rejects(perLogin(key, url), /HTTP 429.*client temporarily banned/);
    assert.ok(perPausedMs() > 50_000);
    await assert.rejects(conn.getSlot(), /PER paused/);
    await assert.rejects(perLogin(key, url), /PER paused/);
    assert.equal(hits, 1); // nothing reached the server after the ban answer
  } finally { srv.closeAllConnections(); srv.close(); }
});
