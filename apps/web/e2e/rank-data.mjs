// Test data for e2e/rank.mjs: a real indexer API over a temporary database of
// made-up hands, and a stand-in for Solana's RPC inside the test browser. The
// app itself has no mock data.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Keypair, PublicKey } from "@solana/web3.js";
import { DELEGATION_PROGRAM_ID, PROGRAM_ID, decodeAccount, discriminatorOf, encode, sizeOf, tableAddresses } from "@card-flex/client-sdk";
import { AgentRecords } from "../../../services/api/src/agents.ts";
import { PlayerBoard } from "../../../services/api/src/board.ts";
import { startServer } from "../../../services/api/src/server.ts";
import { Store } from "../../../services/api/src/store.ts";
import { seedHand, seedMany, wallet } from "../../../services/api/test/seed.ts";

const key = (n) => Keypair.fromSeed(new Uint8Array(32).fill(n));
export const VETERAN = key(11), NEWCOMER = key(12), STARTER = key(13);
export const addr = (k) => k.publicKey.toBase58();

export async function startApi(port) {
  const dir = mkdtempSync(join(tmpdir(), "cf-rank-e2e-"));
  const store = new Store(join(dir, "hands.db"));
  const from = Date.now() - 6 * 86_400_000;
  seedMany(store, 2_500, { players: 130, days: 6, from });
  const me = addr(VETERAN);
  const hands = [[11, 24, 37], [9, 23, 36], [12, 11, 10], [3, 17, 30], [47, 48, 49]];
  for (let i = 0; i < 90; i++) {
    const rivals = Array.from({ length: 1 + (i % 4) }, (_, k) => wallet(3 + ((i * 7 + k * 11) % 60)));
    const won = i % 5 < 2 || i > 86;
    seedHand(store, { table: wallet(900_001), no: 10_000 + i, at: from + i * 5_000_000, wallets: [me, ...rivals], winners: [won ? 0 : 1], pot: BigInt(6 + (i % 37)) * 1_000_000n, seen: i % 3 ? [] : [0],
      cards: [hands[i % 5], [25, 38, 51], [1, 16, 31], [2, 18, 33], [4, 19, 34]].slice(0, rivals.length + 1), endReason: i % 2 ? "show" : "last_player" });
  }
  for (let i = 0; i < 6; i++) seedHand(store, { table: wallet(900_001), no: 20_000 + i, at: from + i * 1000, wallets: [addr(STARTER), wallet(70)], winners: [i % 2] });
  const board = new PlayerBoard(store, new AgentRecords(store));
  await board.refresh();
  const server = await startServer(store, port, "127.0.0.1", undefined, board);
  return { store, board, server };
}

function account(name, patch) {
  const zero = new Uint8Array(8 + sizeOf({ defined: { name } }));
  zero.set(discriminatorOf(name), 0);
  const obj = decodeAccount(name, zero);
  patch(obj);
  const out = [...discriminatorOf(name)];
  encode({ defined: { name } }, obj, out);
  return Buffer.from(out).toString("base64");
}
/** Seats for `owner`, as raw accounts: kind = cashout | stalled | refund | joining. */
export function seatAccounts(owner, kinds) {
  const ledgers = [], accounts = {};
  kinds.forEach((kind, i) => {
    const config = key(40 + i).publicKey, now = Math.floor(Date.now() / 1000);
    const acc = (data, program) => ({ data: [data, "base64"], executable: false, lamports: 1_000_000, owner: program.toBase58(), rentEpoch: 0, space: 0 });
    ledgers.push({ pubkey: key(60 + i).publicKey.toBase58(), account: acc(account("SeatLedger", (l) => { l.config = config; l.wallet = new PublicKey(owner); l.seat = i; l.left = kind === "cashout"; l.synced_stack = 125_000_000n + BigInt(i) * 10_000_000n; }), PROGRAM_ID) });
    accounts[config.toBase58()] = acc(account("TableConfig", (c) => { c.max_seats = 6; c.status = kind === "refund" ? 2 : 1; c.refund_timeout_secs = 1800; c.last_sync_time = BigInt(kind === "stalled" ? now - 9_000 : now); }), PROGRAM_ID);
    accounts[tableAddresses(config).runtime.toBase58()] = acc("AAAA", kind === "stalled" ? DELEGATION_PROGRAM_ID : PROGRAM_ID);
  });
  return { ledgers, accounts };
}
/** Runs in the page before the app: a connected test wallet, Solana's answers, and (optionally) no API. */
export function pageSetup({ who, seats = { ledgers: [], accounts: {} }, api, apiOffline = false }) {
  return `(() => {
    ${who ? `localStorage.setItem("cf:test-wallet", ${JSON.stringify(JSON.stringify([...who.secretKey]))}); localStorage.setItem("cf:last-wallet", "Devnet test wallet");` : "localStorage.clear();"}
    const seats = ${JSON.stringify(seats)}, real = window.fetch;
    const answer = (q) => {
      if (q.method === "getProgramAccounts") return seats.ledgers;
      if (q.method === "getMultipleAccounts") return { context: { slot: 1 }, value: q.params[0].map((k) => seats.accounts[k] ?? null) };
      if (q.method === "getBalance") return { context: { slot: 1 }, value: 2345000000 };
      if (q.method === "getAccountInfo") return { context: { slot: 1 }, value: null };
      return null;
    };
    window.fetch = async (input, init) => {
      const url = String(input?.url ?? input);
      if (url.startsWith(${JSON.stringify(api)})) { if (${apiOffline}) throw new TypeError("Failed to fetch"); return real(input, init); }
      if (init?.method === "POST" && !url.startsWith(location.origin)) {
        const q = JSON.parse(init.body), one = (x) => ({ jsonrpc: "2.0", id: x.id, result: answer(x) });
        return new Response(JSON.stringify(Array.isArray(q) ? q.map(one) : one(q)), { headers: { "content-type": "application/json" } });
      }
      return real(input, init);
    };
  })();`;
}
