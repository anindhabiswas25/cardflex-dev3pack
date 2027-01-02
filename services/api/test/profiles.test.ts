import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generateKeyPairSync, sign } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { PublicKey } from "@solana/web3.js";
import { AgentRecords } from "../src/agents.ts";
import { NAME_EVERY_MS, NAME_HOLD_MS, Profiles, SaveLimit, nameProblem, profileMessage, type Look } from "../src/profiles.ts";
import { startServer } from "../src/server.ts";
import { Store } from "../src/store.ts";

function player() {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const wallet = new PublicKey(publicKey.export({ format: "der", type: "spki" }).subarray(12)).toBase58();
  const signed = (look: Partial<Look>, at: number) => {
    const l: Look = { name: null, avatar: null, ...look }, time = new Date(at).toISOString();
    return { wallet, ...l, time, signature: sign(null, Buffer.from(profileMessage(wallet, l, time)), privateKey).toString("base64") };
  };
  return { wallet, signed };
}
const T = Date.UTC(2027, 0, 10);

test("a signed profile is saved; a changed, foreign, old or reused signature isn't", () => {
  let now = T;
  const db = new Profiles(":memory:", () => now), a = player(), b = player();
  const ok = a.signed({ name: "Riya K", avatar: 8 }, T);
  assert.equal(db.save({ ...ok, name: "Riya X" }).status, 401);
  assert.equal(db.save({ ...ok, wallet: b.wallet }).status, 401);
  assert.equal(db.save({ ...ok, signature: "AA==" }).status, 401);
  assert.equal(db.get(a.wallet), null);
  assert.deepEqual(db.save(ok), { status: 200, body: { name: "Riya K", avatar: 8, updatedAt: T } });
  assert.equal(db.save(ok).status, 409);
  assert.equal(db.save(a.signed({ name: "Riya K" }, T - 1)).status, 409);
  now = T + 11 * 60_000;
  assert.equal(db.save(b.signed({}, T)).status, 400);
  assert.equal(db.save(b.signed({}, now + 5 * 60_000)).status, 400);
  for (const bad of [null, 5, [], {}, { ...ok, avatar: 9 }, { ...ok, avatar: 1.5 }, { ...ok, avatar: "1" }, { ...ok, name: {} }, { ...ok, time: "now" }]) assert.equal(db.save(bad).status, 400);
});

test("names: one owner (look-alikes too), one change in 7 days, held for 30", () => {
  let now = T;
  const db = new Profiles(":memory:", () => now), a = player(), b = player();
  const save = (p: typeof a, look: Partial<Look>) => db.save(p.signed(look, ++now)).status;
  assert.equal(save(a, { name: "Lucky Ace" }), 200);
  for (const same of ["lucky ace", "Lucky_Ace", "LuckyAce", "1ucky Ac3"]) assert.equal(save(b, { name: same }), 409, same);
  assert.equal(save(a, { name: "Other" }), 429);
  assert.equal(save(a, { name: "Lucky Ace", avatar: 3 }), 200); // looks can change any time
  assert.equal(save(a, { avatar: 3 }), 200); // so can taking the name off
  assert.equal(save(a, { name: "Other" }), 429);
  assert.equal(save(b, { name: "Lucky Ace" }), 409);
  now += NAME_EVERY_MS;
  assert.equal(save(a, { name: "Other" }), 200);
  now += NAME_HOLD_MS;
  assert.equal(save(b, { name: "Lucky Ace" }), 200);
  assert.equal(db.removeName("lucky ace"), b.wallet);
  assert.equal(db.get(b.wallet)!.name, null);
  assert.equal(save(b, { name: "Lucky Ace" }), 409); // removed for good
  assert.equal(save(b, { name: "Nice Name" }), 200); // but another one at once
});

test("which names are allowed", () => {
  for (const ok of ["Ace", "Riya K", "x_Flash_x", "Cassidy", "Class Act", "Grass", "Dixon", "Peacock", "King 7", "Assam Tea"]) assert.equal(nameProblem(ok), null, ok);
  for (const no of ["ab", "a".repeat(17), " Ace", "Ace ", "A  ce", "1234", "Zoë", "A\nB", "<b>", "Card Flex", "CardF1ex Team", "Adm1n", "You", "Byte", "Rook", "Gh0st", "Player 7v54", "sh1t happens", "Big Dick"]) assert.ok(nameProblem(no), no);
  assert.ok(nameProblem("Nova", ["nova"]));
});

test("HTTP: save, look up, limits; the rest stays read-only", async () => {
  const profiles = new Profiles(join(mkdtempSync(join(tmpdir(), "cf-prof-")), "p.db")), server = await startServer(new Store(), 0, "127.0.0.1", undefined, undefined, profiles);
  const at = `http://127.0.0.1:${(server.address() as { port: number }).port}`, a = player();
  const post = (body: string, ip = "1.1.1.1", path = "/profiles") => fetch(at + path, { method: "POST", body, headers: { "content-type": "application/json", "x-forwarded-for": `9.9.9.9, ${ip}` } });
  try {
    assert.equal((await post(JSON.stringify(a.signed({ name: "Riya" }, Date.now())))).status, 200);
    assert.deepEqual(Object.keys((await (await fetch(`${at}/profiles?wallets=${a.wallet},${player().wallet},x`)).json()) as object), [a.wallet]);
    assert.equal((await fetch(`${at}/profiles?wallets=${Array.from({ length: 51 }, (_, i) => `w${i}`)}`)).status, 400);
    assert.equal((await post("{")).status, 400);
    assert.equal((await post(" ".repeat(5_000))).status, 400);
    assert.equal((await post("{}", "1.1.1.1", "/tables")).status, 405);
    assert.equal((await fetch(`${at}/profiles`, { method: "OPTIONS" })).status, 204);
    const many = await Promise.all(Array.from({ length: 25 }, () => post("{}", "2.2.2.2")));
    assert.ok(many.some((r) => r.status === 429));
    assert.equal((await post("{}", "3.3.3.3")).status, 400); // someone else isn't held up
    assert.deepEqual(new Profiles(profiles.backup()!).get(a.wallet), profiles.get(a.wallet));
  } finally { server.close(); server.closeAllConnections(); }
  const l = new SaveLimit(1);
  assert.deepEqual([l.allow("a", 0), l.allow("a", 1), l.allow("a", 60_000)], [true, false, true]);
});

test("HTTP: nothing is saved while the list of bots and agents can't be read", async () => {
  const dir = mkdtempSync(join(tmpdir(), "cf-prof-")), file = join(dir, "arena.db"), store = new Store(), profiles = new Profiles(":memory:");
  const server = await startServer(store, 0, "127.0.0.1", new AgentRecords(store, file), undefined, profiles), bot = player(), a = player(), b = player();
  const post = async (body: unknown) => (await fetch(`http://127.0.0.1:${(server.address() as { port: number }).port}/profiles`, { method: "POST", body: JSON.stringify(body) })).status;
  try {
    assert.equal(await post(a.signed({ name: "Nova" }, Date.now())), 503); // no file
    const db = new DatabaseSync(file);
    db.exec("CREATE TABLE runs (wallet TEXT, callsign TEXT, status TEXT, verified INTEGER)");
    assert.equal(await post(a.signed({ name: "Nova" }, Date.now())), 503); // no bot table yet
    assert.equal(profiles.get(a.wallet), null);
    db.exec("CREATE TABLE bot_wallets (wallet TEXT, name TEXT)");
    db.prepare("INSERT INTO runs VALUES ('x', 'Nova', 'finished', 1), ('y', 'Riya', 'finished', 0)").run();
    db.prepare("INSERT INTO bot_wallets VALUES (?, 'Zed')").run(bot.wallet);
    assert.equal(await post(a.signed({ name: "Nova" }, Date.now())), 400); // an agent's name
    assert.equal(await post(bot.signed({ avatar: 1 }, Date.now())), 403);
    assert.equal(await post(b.signed({ name: "Riya" }, Date.now())), 200); // typed by an unverified run: free
  } finally { server.close(); server.closeAllConnections(); }
});
