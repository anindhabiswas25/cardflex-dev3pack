// CF-101 human drill: a simulated Byte agent opens a Human vs Byte world and a
// scripted HUMAN joins it the way the Card Flex app does (own wallet, own
// session key, buy-in on the base layer, seated by the keeper between hands,
// own salts and moves). Checks: the agent saw a human and got the narration
// rule, the human was paid when it left, every hand of the world is VALID.
//
//   node services/arena/test/human-drill.ts [--hands 4] [--arena http://127.0.0.1:4331]
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { Connection, Keypair, PublicKey, SystemProgram } from "@solana/web3.js";
import {
  PHASE, act, buyIn, decodeLedger, decodeRuntime, decodeTableConfig, decodeSeatHand, leaveSeat, newSalt, perConnection, perLogin, rules,
  sendAndConfirm, submitSalt, tableAddresses, verifyTee,
} from "@card-flex/client-sdk";

const args = process.argv.slice(2);
const opt = (k: string, d: string) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
const hands = Number(opt("hands", "4")), arena = opt("arena", "http://127.0.0.1:4331");
const env = process.env;
const base = new Connection(env.CARDFLEX_BASE_RPC!, "confirmed");
const perUrl = env.CARDFLEX_PER_RPC!;
const local = [env.CARDFLEX_BASE_RPC!, perUrl].every((url) => ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname));
if (!local && (await base.getGenesisHash() !== "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG" || !(await verifyTee(perUrl)).ok)) throw new Error("human drill requires Devnet and pinned TEE attestation");
const funder = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(env.CARDFLEX_ARENA_FAUCET_KEY!, "utf8"))));
const checks: [string, boolean, string?][] = [];
const check = (n: string, ok: boolean, note?: string) => { checks.push([n, ok, note]); console.log(`${ok ? "✓" : "✗"} ${n}${note ? ` (${note})` : ""}`); };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// 1. The agent opens a Human vs Byte world with one house bot.
let out = "";
const sim = spawn(process.execPath, [new URL("./byte-sim.ts", import.meta.url).pathname, "--doc", "byte/card-flex-human-vs-byte.md", "--base", arena, "--callsign", "Nova", "--think", "2000", "--lobby", `hands=${hands},bots=1`], { stdio: ["ignore", "pipe", "pipe"] });
const onData = (b: Buffer) => { out += b; for (const l of b.toString().split("\n")) if (l && !l.includes("bigint")) console.log(l); };
sim.stdout.on("data", onData); sim.stderr.on("data", onData);
const simDone = new Promise<number>((r) => sim.on("close", (c) => r(c ?? 1)));
let world = "";
for (let i = 0; i < 60 && !world; i++) { await sleep(500); world = /world (w_\w+)/.exec(out)?.[1] ?? ""; }
check("agent opened a Human vs Byte world", !!world, world);
const adb = new DatabaseSync(env.CARDFLEX_ARENA_DB!, { readOnly: true });
const table = (adb.prepare(`SELECT table_config FROM worlds WHERE world_id = ?`).get(world) as { table_config: string }).table_config;
adb.close();
const config = new PublicKey(table);
const t = tableAddresses(config);

// 2. A human sits down from "the app": own wallet + session key, buy-in on base.
const wallet = Keypair.generate(), session = Keypair.generate();
const buyInAmount = 100n * decodeRuntime((await base.getAccountInfo(t.runtime))!.data).boot;
await sendAndConfirm(base, [SystemProgram.transfer({ fromPubkey: funder.publicKey, toPubkey: wallet.publicKey, lamports: buyInAmount + 10_000_000n })], [funder]);
const startBal = BigInt(await base.getBalance(wallet.publicKey));
let seat = -1;
for (let i = 0; i < 60 && seat < 0; i++) {
  await sleep(1_000);
  const cfg = await base.getAccountInfo(config);
  const seated = cfg ? decodeTableConfig(cfg.data).seated : 0xff; // TableConfig.seated
  const free = [0, 1, 2, 3, 4, 5].find((s) => !((seated >> s) & 1));
  if (free === undefined) continue;
  try {
    await sendAndConfirm(base, [buyIn({ wallet: wallet.publicKey, config, seat: free, amount: buyInAmount, sessionKey: session.publicKey })], [wallet]);
    seat = free;
  } catch { /* the gateway or the bots took it a moment earlier */ }
}
check("human bought in from outside the gateway", seat >= 0, `seat ${seat}`);
const per = perConnection((await perLogin(session, perUrl)).token, perUrl);

// 3. The human plays (salts, see, simple moves) until the agent's world ends, then leaves.
let saltFor = -1n, seated = false, played = 0, leftAt = 0;
const deadline = Date.now() + 30 * 60_000;
while (Date.now() < deadline) {
  await sleep(700);
  const a = await per.getAccountInfo(t.runtime).catch(() => null);
  if (!a) {
    if (seated && leftAt) {
      const ledger = await base.getAccountInfo(t.ledger(seat));
      if (!ledger || !decodeLedger(ledger.data).session_key.equals(session.publicKey)) break;
    }
    continue;
  }
  const rt = decodeRuntime(a.data);
  const mine = ((rt.occupied >> seat) & 1) === 1 && rt.session_keys[seat].equals(session.publicKey);
  if (mine) seated = true;
  const pub = await fetch(`${arena}/v1/public/runs/${/run (run_\w+)/.exec(out)?.[1]}`).then((r) => r.json()).catch(() => null);
  const agentGone = pub?.status === "finished" || pub?.status === "paying";
  if (seated && !mine) break; // departed
  if (!mine) continue;
  if (agentGone && rt.phase === PHASE.IDLE && Date.now() - leftAt > 15_000) {
    await sendAndConfirm(per, [leaveSeat({ signer: session.publicKey, config, seat })], [session], { skipPreflight: true }).catch(() => {});
    leftAt = Date.now();
    continue;
  }
  const dealt = rt.dealing_order.slice(0, rt.dealing_count).includes(seat);
  if (rt.phase === PHASE.SALTS_PENDING && dealt && !((rt.salts_in >> seat) & 1) && saltFor !== rt.hand_no) {
    saltFor = rt.hand_no;
    await sendAndConfirm(per, [submitSalt({ session: session.publicKey, config, seat, salt: newSalt() })], [session], { skipPreflight: true }).catch(() => { saltFor = -1n; });
    continue;
  }
  if (rt.phase !== PHASE.DEALT || !dealt) continue;
  const h = rules.Hand.fromGameState(rt.game);
  if (h.over || h.toAct() !== seat) continue;
  const legal = rules.legalActions(h, seat);
  const send = (action: number, amount = 0n) => sendAndConfirm(per, [act({ session: session.publicKey, config, action, amount, expectedSeq: rt.action_seq, dealingOrder: rt.game.order.slice(0, rt.game.n) })], [session], { skipPreflight: true }).catch(() => {});
  if (h.pending?.target === seat) { await send(5, 0n); continue; } // decline Side Shows
  if (!h.seats[seat].seen) { await send(0); continue; }               // see first
  const sh = await per.getAccountInfo(t.seatHand(seat)).catch(() => null);
  const strong = sh ? rules.handKey(decodeSeatHand(sh.data).cards) >>> 24 >= 2 : false; // pair or better
  if (legal.show && strong) await send(3);
  else if (legal.chaal && (strong || Math.random() < 0.5)) await send(1, legal.chaal);
  else await send(2);
  played++;
}
check("human was seated by the keeper and played", seated && played > 0, `${played} moves`);
const code = await simDone;
check("agent run finished with a result", code === 0 && /RESULT/.test(out));
check("agent saw the human (kind: human)", /at the table: .*Player \w+ \(human\)/.test(out));
check("agent got the narration rule", /narration rule: Humans play at this table/.test(out));

// 4. The human is paid like anyone: the keeper cashes out departed seats.
let paid = false;
for (let i = 0; i < 120 && !paid; i++) { await sleep(2_000); const l = await base.getAccountInfo(t.ledger(seat)); paid = !l || !decodeLedger(l.data).session_key.equals(session.publicKey); }
const endBal = BigInt(await base.getBalance(wallet.publicKey));
check("human left and was paid (ledger closed)", paid, `wallet ${startBal} → ${endBal}`);

const kdb = new DatabaseSync(env.CARDFLEX_DB!, { readOnly: true });
const w = new DatabaseSync(env.CARDFLEX_ARENA_DB!, { readOnly: true }).prepare(`SELECT * FROM worlds WHERE world_id = ?`).get(world) as any;
const rows = kdb.prepare(`SELECT hand_no, verified FROM hands WHERE config = ? AND CAST(hand_no AS INTEGER) >= ? ORDER BY CAST(hand_no AS INTEGER)`).all(table, Number(w.start_hand)) as any[];
const net = kdb.prepare(`SELECT SUM(CAST(net AS INTEGER)) AS n, COUNT(*) AS c FROM hand_seats WHERE config = ? AND wallet = ?`).get(table, wallet.publicKey.toBase58()) as { n: number; c: number };
check("every hand of the world VALID", rows.length >= w.hands_done && rows.every((r) => r.verified === 1), `${rows.filter((r) => r.verified === 1).length}/${rows.length}`);
// Δwallet = its net in the hands, less base-layer fees (the buy-in's ledger rent comes back at cash-out).
const gap = Number(endBal - startBal) - Number(net.n ?? 0);
check("human's wallet change = its net in the indexed hands (minus fees)", paid && gap <= 0 && gap >= -20_000, `Δwallet ${endBal - startBal}, net ${net.n} over ${net.c} hands, fees ${-gap}`);
if (paid && endBal > 5_000n) await sendAndConfirm(base, [SystemProgram.transfer({ fromPubkey: wallet.publicKey, toPubkey: funder.publicKey, lamports: endBal - 5_000n })], [wallet]);
const failed = checks.filter((c) => !c[1]).length;
console.log(`\nCF-101 human drill — ${failed ? "FAILED" : "PASSED"} (${checks.length - failed} passed, ${failed} failed); world ${world}`);
process.exit(failed ? 1 : 0);
