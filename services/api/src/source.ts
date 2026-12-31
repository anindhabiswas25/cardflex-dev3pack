// Where the indexer reads chain state. Real implementation: base layer for
// tables (committed state), PER for the public HandLog (fresh, no token).
import { Connection, PublicKey } from "@solana/web3.js";
import { DELEGATION_PROGRAM_ID, ENDPOINTS, PROGRAM_ID, handLogPda, perConnection, runtimePda, sizeOf } from "@card-flex/client-sdk";

export type RawTable = { config: PublicKey; configData: Uint8Array; runtimeData: Uint8Array | null; runtimeOwner: PublicKey | null };

export interface ChainSource {
  listTables(): Promise<RawTable[]>;
  /** Latest HandLog bytes of a table (PER if live, else base). */
  handLog(config: PublicKey, live: boolean): Promise<Uint8Array | null>;
}

const TABLE_CONFIG_LEN = 8 + sizeOf({ defined: { name: "TableConfig" } });

export class RpcSource implements ChainSource {
  readonly base: Connection;
  readonly per: Connection;
  /** Live tables' HandLogs of this pass, read together in listTables (one PER request, not one per table). */
  private logs = new Map<string, Uint8Array>();
  constructor(baseUrl: string = ENDPOINTS.devnet.base, perUrl: string = ENDPOINTS.devnet.per) {
    this.base = new Connection(baseUrl, "confirmed");
    this.per = perConnection(null, perUrl); // pauses when the PER bans this IP
  }

  async listTables(): Promise<RawTable[]> {
    // Every TableConfig of the current layout (older Devnet test layouts differ in size).
    const configs = await this.base.getProgramAccounts(PROGRAM_ID, { filters: [{ dataSize: TABLE_CONFIG_LEN }] });
    // getMultipleAccountsInfo takes at most 100 keys (Devnet has hundreds of tables).
    const keys = configs.map((c) => runtimePda(c.pubkey));
    const runtimes: Awaited<ReturnType<Connection["getMultipleAccountsInfo"]>> = [];
    for (let i = 0; i < keys.length; i += 100) runtimes.push(...(await this.base.getMultipleAccountsInfo(keys.slice(i, i + 100))));
    this.logs = new Map();
    const live = keys.filter((_, i) => runtimes[i]?.owner.equals(DELEGATION_PROGRAM_ID)).map((k) => handLogPda(k));
    for (let i = 0; i < live.length; i += 100) {
      const part = live.slice(i, i + 100);
      const got = await this.per.getMultipleAccountsInfo(part).catch(() => []); // else: the committed copies
      got.forEach((a, k) => { if (a) this.logs.set(part[k].toBase58(), Uint8Array.from(a.data)); });
    }
    return configs.map((c, i) => ({
      config: c.pubkey,
      configData: Uint8Array.from(c.account.data),
      runtimeData: runtimes[i] ? Uint8Array.from(runtimes[i]!.data) : null,
      runtimeOwner: runtimes[i]?.owner ?? null,
    }));
  }

  async handLog(config: PublicKey, live: boolean): Promise<Uint8Array | null> {
    const addr = handLogPda(runtimePda(config));
    if (live) {
      const log = this.logs.get(addr.toBase58());
      if (log) return log;
      /* fall back to the committed copy */
    }
    const a = await this.base.getAccountInfo(addr);
    return a ? Uint8Array.from(a.data) : null;
  }
}
