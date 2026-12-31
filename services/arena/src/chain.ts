// Everything the gateway does on chain, in one place (so the run logic can be
// tested with a fake). Base layer: funding, buy-in, cash-out, ledgers. PER:
// one connection per run, logged in with THAT run's session key: it reads
// the runtime (a member), its own seat hand and the public hand log, and
// signs that seat's moves. Nothing here reads another seat's hand, a salt
// account or the dealer (ADR 0008).
import { Agent as HttpAgent } from "node:http";
import { Agent as HttpsAgent } from "node:https";
import { readFileSync } from "node:fs";
import { Connection, Keypair, PublicKey, SystemProgram, type TransactionInstruction } from "@solana/web3.js";
import {
  DELEGATION_PROGRAM_ID, act, buyIn, cashOut, decodeLedger, decodeRuntime, decodeSeatHand, decodeTableConfig, handLogActions, handRecordFromHandLog,
  PUBLIC_ER, TABLE_STATUS, leaveSeat, loadVerifier, newSalt, perConnection, perLogin, rpcTimeout, sendAndConfirm, submitSalt, tableAddresses,
  verifyTee, verifierWasmUrl, type SeatLedger, type TableConfig, type TableRuntime, type Verifier, type VerifyReport,
} from "@card-flex/client-sdk";

export type SeatHandView = { handNo: bigint; cards: number[]; dealt: boolean };
export type HandLogView = { handNo: bigint; actions: Uint8Array; revealed: boolean; data: Uint8Array };

/** What the gateway needs from Solana + the PER (fake in tests). */
export interface Chain {
  readTable(config: PublicKey): Promise<{ cfg: TableConfig; live: boolean; committed: TableRuntime | null } | null>;
  readLedger(config: PublicKey, seat: number): Promise<SeatLedger | null>;
  /** Several tables with every seat's ledger, in ONE base-layer request (never the PER). */
  readSeats(configs: PublicKey[]): Promise<({ cfg: TableConfig; live: boolean; ledgers: (SeatLedger | null)[] } | null)[]>;
  balance(pk: PublicKey): Promise<bigint>;
  fund(to: PublicKey, lamports: bigint): Promise<void>;
  buyIn(wallet: Keypair, config: PublicKey, seat: number, amount: bigint, session: PublicKey): Promise<void>;
  login(session: Keypair): Promise<Connection>;
  readRuntime(conn: Connection, config: PublicKey): Promise<TableRuntime | null>;
  readSeatHand(conn: Connection, config: PublicKey, seat: number): Promise<SeatHandView | null>;
  readHandLog(conn: Connection, config: PublicKey): Promise<HandLogView | null>;
  submitSalt(conn: Connection, session: Keypair, config: PublicKey, seat: number): Promise<void>;
  act(conn: Connection, session: Keypair, config: PublicKey, action: number, amount: bigint, expectedSeq: bigint, order: number[]): Promise<void>;
  leave(conn: Connection, session: Keypair, config: PublicKey, seat: number): Promise<void>;
  cashOut(payer: Keypair, config: PublicKey, seat: number, wallet: PublicKey): Promise<void>;
  sweep(from: Keypair, to: PublicKey): Promise<bigint>;
  verify(record: object): VerifyReport;
  readonly faucet: PublicKey;
}

const FEE = 5_000n;

/**
 * A table in emergency refund keeps a claimed seat's ledger, emptied: that seat
 * is paid, the same as a closed ledger (else its run waits here forever).
 */
export const openLedger = (l: SeatLedger, tableStatus: number | undefined): SeatLedger | null =>
  tableStatus === TABLE_STATUS.REFUNDED && l.synced_stack === 0n ? null : l;

export class SolanaChain implements Chain {
  readonly base: Connection;
  readonly faucet: PublicKey;
  private readonly o: { baseUrl: string; perUrl: string; faucet: Keypair; verifier: Verifier };
  private constructor(o: { baseUrl: string; perUrl: string; faucet: Keypair; verifier: Verifier }) {
    this.o = o;
    this.base = new Connection(o.baseUrl, { commitment: "confirmed", ...rpcTimeout() });
    this.faucet = o.faucet.publicKey;
  }
  static async create(o: { baseUrl: string; perUrl: string; faucet: Keypair }) {
    const chain = new SolanaChain({ ...o, verifier: await loadVerifier(readFileSync(verifierWasmUrl)) });
    const urls = [new URL(o.baseUrl), new URL(o.perUrl)];
    const local = urls.every((u) => ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname));
    if (!local) {
      if (urls.some((u) => u.protocol !== "https:")) throw new Error("Devnet RPC endpoints require HTTPS");
      if (await chain.base.getGenesisHash() !== "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG") throw new Error("arena requires Solana Devnet");
      if (!PUBLIC_ER && !(await verifyTee(o.perUrl)).ok) throw new Error("PER failed pinned TEE attestation");
    }
    return chain;
  }

  async readTable(config: PublicKey) {
    const t = tableAddresses(config);
    const [c, r] = await this.base.getMultipleAccountsInfo([config, t.runtime]);
    if (!c) return null;
    let committed: TableRuntime | null = null;
    try { committed = r ? decodeRuntime(r.data) : null; } catch { committed = null; }
    return { cfg: decodeTableConfig(c.data), live: !!r?.owner.equals(DELEGATION_PROGRAM_ID), committed };
  }
  async readLedger(config: PublicKey, seat: number) {
    const [a, c] = await this.base.getMultipleAccountsInfo([tableAddresses(config).ledger(seat), config]);
    return a ? openLedger(decodeLedger(a.data), c ? decodeTableConfig(c.data).status : undefined) : null;
  }
  async readSeats(configs: PublicKey[]) {
    const N = 6, per = 2 + N;
    const infos = await this.base.getMultipleAccountsInfo(configs.flatMap((c) => {
      const t = tableAddresses(c);
      return [c, t.runtime, ...Array.from({ length: N }, (_, s) => t.ledger(s))];
    }));
    return configs.map((_, i) => {
      const [c, r, ...ls] = infos.slice(i * per, (i + 1) * per);
      if (!c) return null;
      const cfg = decodeTableConfig(c.data);
      return { cfg, live: !!r?.owner.equals(DELEGATION_PROGRAM_ID), ledgers: ls.map((a) => (a ? openLedger(decodeLedger(a.data), cfg.status) : null)) };
    });
  }
  async balance(pk: PublicKey) { return BigInt(await this.base.getBalance(pk)); }
  async fund(to: PublicKey, lamports: bigint) {
    await this.send(this.base, [SystemProgram.transfer({ fromPubkey: this.o.faucet.publicKey, toPubkey: to, lamports })], [this.o.faucet]);
  }
  async buyIn(wallet: Keypair, config: PublicKey, seat: number, amount: bigint, session: PublicKey) {
    await this.send(this.base, [buyIn({ wallet: wallet.publicKey, config, seat, amount, sessionKey: session })], [wallet]);
  }
  async login(session: Keypair) {
    const { token } = await perLogin(session, this.o.perUrl);
    const agent = this.o.perUrl.startsWith("https:") ? new HttpsAgent({ keepAlive: true, maxSockets: 4 }) : new HttpAgent({ keepAlive: true, maxSockets: 4 });
    return perConnection(token, this.o.perUrl, "confirmed", agent);
  }
  async readRuntime(conn: Connection, config: PublicKey) {
    const a = await conn.getAccountInfo(tableAddresses(config).runtime);
    return a ? decodeRuntime(a.data) : null;
  }
  async readSeatHand(conn: Connection, config: PublicKey, seat: number) {
    const a = await conn.getAccountInfo(tableAddresses(config).seatHand(seat));
    if (!a) return null;
    const h = decodeSeatHand(a.data);
    return { handNo: h.handNo, cards: h.cards, dealt: h.dealt };
  }
  async readHandLog(conn: Connection, config: PublicKey) {
    const a = await conn.getAccountInfo(tableAddresses(config).handLog);
    if (!a) return null;
    const { handNo, actions } = handLogActions(a.data);
    return { handNo, actions, revealed: !!handRecordFromHandLog(a.data), data: a.data };
  }
  async submitSalt(conn: Connection, session: Keypair, config: PublicKey, seat: number) {
    // The salt is fresh per hand and never logged or stored (it is redacted in PER, CF-009).
    await this.send(conn, [submitSalt({ session: session.publicKey, config, seat, salt: newSalt() })], [session], true);
  }
  async act(conn: Connection, session: Keypair, config: PublicKey, action: number, amount: bigint, expectedSeq: bigint, order: number[]) {
    await this.send(conn, [act({ session: session.publicKey, config, action, amount, expectedSeq, dealingOrder: order })], [session], true);
  }
  async leave(conn: Connection, session: Keypair, config: PublicKey, seat: number) {
    await this.send(conn, [leaveSeat({ signer: session.publicKey, config, seat })], [session], true);
  }
  async cashOut(payer: Keypair, config: PublicKey, seat: number, wallet: PublicKey) {
    await this.send(this.base, [cashOut({ payer: payer.publicKey, config, seat, wallet })], [payer]);
  }
  async sweep(from: Keypair, to: PublicKey) {
    const bal = await this.balance(from.publicKey);
    if (bal <= FEE) return 0n;
    await this.send(this.base, [SystemProgram.transfer({ fromPubkey: from.publicKey, toPubkey: to, lamports: bal - FEE })], [from]);
    return bal - FEE;
  }
  verify(record: object) { return this.o.verifier.verify(record); }

  // CF-067: never a hand-rolled retry; on-chain errors are final.
  private async send(conn: Connection, ixs: TransactionInstruction[], signers: Keypair[], skipPreflight = false) {
    await sendAndConfirm(conn, ixs, signers, { skipPreflight });
  }
}
