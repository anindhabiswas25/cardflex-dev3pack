// LOCAL STACK ONLY: stands in for MagicBlock's VRF oracle on the local
// MagicBlock stack (ADR 0008 local development). MagicBlock's local tools
// can't fulfil the ephemeral VRF queue the program pins (its local copy
// belongs to MagicBlock's oracle key), so this process watches every table
// in the local rollup and, when one waits for randomness (phase VRF_PENDING),
// sends `local_vrf_deal` with 32 fresh random bytes. The program then runs
// the same salt checks and seed derivation as the real callback.
//
// `local_vrf_deal` exists only in `local-stack` builds; its key is derived
// from a public seed, so this is worthless anywhere but a local validator.
// It reads only the public runtime fields (phase, hand number, dealing
// order); it never reads salts, the dealer or seat hands.
//
// Usage: node packages/probes/src/local-vrf.mjs   (ER_RPC, default http://127.0.0.1:7799)
import { createHash, randomBytes } from "node:crypto";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { PROGRAM_ID, RT, PHASE, loadDiscriminators, makeIx, send, w, r, u64, log, sleep } from "./common.mjs";

const ER_RPC = process.env.ER_RPC ?? "http://127.0.0.1:7799";
if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/?$/.test(ER_RPC)) {
  console.error(`local-vrf runs against a LOCAL rollup only (got ${ER_RPC})`);
  process.exit(2);
}
const oracle = Keypair.fromSeed(createHash("sha256").update("card-flex local-stack vrf oracle v1").digest());
const conn = new Connection(ER_RPC, "confirmed");
const ix = makeIx(loadDiscriminators());
const RUNTIME_DISC = createHash("sha256").update("account:TableRuntime").digest().subarray(0, 8);
const pda = (...seeds) => PublicKey.findProgramAddressSync(seeds, PROGRAM_ID)[0];
const done = new Set(); // `${runtime}:${hand}` already fulfilled

log(`local-vrf: oracle ${oracle.publicKey.toBase58()} on ${ER_RPC}`);
// The rollup charges no fees (session keys sign unfunded), so the oracle needs no SOL.
for (;;) {
  try {
    const runtimes = await conn.getProgramAccounts(PROGRAM_ID, {
      filters: [{ memcmp: { offset: 0, bytes: RUNTIME_DISC.toString("base64"), encoding: "base64" } }],
    });
    for (const { pubkey, account } of runtimes) {
      const d = account.data;
      if (d.length < RT.last_hand_end || d[RT.phase] !== PHASE.VRF_PENDING) continue;
      const hand = d.readBigUInt64LE(RT.hand_no);
      const key = `${pubkey.toBase58()}:${hand}`;
      if (done.has(key)) continue;
      const order = [...d.subarray(RT.dealing_order, RT.dealing_order + d[RT.dealing_count])];
      const salts = order.map((s) => r(pda(Buffer.from("salt"), pubkey.toBuffer(), Buffer.from([s]))));
      const data = Buffer.concat([randomBytes(32), u64(hand)]);
      try {
        await send(conn, [ix("local_vrf_deal", [r(oracle.publicKey, true), w(pubkey), w(pda(Buffer.from("dealer"), pubkey.toBuffer())), ...salts], data)], [oracle], { skipPreflight: true });
        done.add(key);
        log(`local-vrf: table ${pubkey.toBase58().slice(0, 8)}… hand ${hand} seeded`);
      } catch (e) {
        log(`local-vrf: table ${pubkey.toBase58().slice(0, 8)}… hand ${hand} failed: ${String(e.message ?? e).slice(0, 160)}`);
        await sleep(1_000);
      }
    }
  } catch (e) {
    log(`local-vrf: read failed: ${String(e.message ?? e).slice(0, 160)}`);
  }
  await sleep(250);
}
