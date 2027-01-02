// Player profiles (CF-115, docs/adr/0010-player-profiles.md): a public name,
// and an avatar per wallet. Only the wallet itself can change
// them, with a signed text message (free, no transaction). Kept in their own
// database: unlike hands, they can't be rebuilt from Solana.
import { createPublicKey, verify } from "node:crypto";
import { existsSync, renameSync, rmSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { PublicKey } from "@solana/web3.js";

export const AVATARS = 8;
const DAY = 86_400_000;
/** A name can be changed once in this time. */
export const NAME_EVERY_MS = 7 * DAY;
/** A name someone gave up stays free of others this long, so nobody can pose as them at once. */
export const NAME_HOLD_MS = 30 * DAY;
/** A signed message is accepted this long after it was made (and a little before: clocks differ). */
const SIGNED_FOR_MS = 10 * 60_000, AHEAD_MS = 2 * 60_000;
/** The most wallets one lookup may ask for. */
export const LOOKUP_MAX = 50;

export type Look = { name: string | null; avatar: number | null };
export type Profile = Look & { updatedAt: number };
type Row = { wallet: string; name: string | null; name_key: string | null; avatar: number | null; name_at: number | null; signed_at: number; updated_at: number };
type Result = { status: number; body: Record<string, unknown> };
const refuse = (status: number, error: string): Result => ({ status, body: { error } });

/** What the wallet signs. apps/web/lib/profile.ts builds the same text. */
export function profileMessage(wallet: string, p: Look, time: string): string {
  return ["Card Flex profile", "", "Save this profile for my wallet. It's free and sends no transaction.", "", `Wallet: ${wallet}`, `Name: ${p.name ?? "(none)"}`,
    `Avatar: ${p.avatar ?? "(default)"}`, `Time: ${time}`].join("\n");
}

/** Names that look alike share a key: case, spaces, `_` and look-alike digits don't make a new name. */
export const nameKey = (name: string) => name.toLowerCase().replace(/[\s_]/g, "").replace(/0/g, "o").replace(/[1i]/g, "l").replace(/3/g, "e").replace(/4/g, "a").replace(/5/g, "s").replace(/7/g, "t");
const keys = (s: string) => s.split(" ").map(nameKey);
/** Not anywhere in a name: would pass for us. */
const OFFICIAL = keys("cardflex admin moderator support official");
/** Not as the whole name. */
const RESERVED = new Set(keys("you me bot bots byte house dealer keeper mod staff team system solana magicblock player anonymous null undefined rook blaze ghost mira ox"));
/** Not anywhere in a name. */
const BAD = keys("fuck shit cunt bitch nigger nigga faggot whore slut rapist hitler nazi porn pussy penis vagina dildo jizz asshole bastard wank retard kike chink pedo");
/** Too short to look for inside other words (class, Scunthorpe). */
const BAD_WORDS = new Set(keys("ass arse tit tits cock dick cum fag rape sex spic coon twat"));

/** Why this name can't be used, or null. */
export function nameProblem(name: string, taken: Iterable<string> = []): string | null {
  if (!/^[A-Za-z0-9_ ]{3,16}$/.test(name)) return "Use 3 to 16 letters, numbers, spaces or _.";
  if (name !== name.trim() || /\s\s/.test(name)) return "No spaces at the ends or twice in a row.";
  if (!/[A-Za-z]/.test(name)) return "Use at least one letter.";
  const key = nameKey(name);
  if (key.length < 2) return "That name is too short.";
  if (OFFICIAL.some((w) => key.includes(w)) || RESERVED.has(key) || /^player[\s_]/i.test(name)) return "That name is reserved.";
  for (const t of taken) if (nameKey(t) === key) return "That name is reserved.";
  if (BAD.some((w) => key.includes(w)) || name.split(/[\s_]+/).some((w) => BAD_WORDS.has(nameKey(w))) || BAD_WORDS.has(key)) return "Please pick another name.";
  return null;
}

const DER = Buffer.from("302a300506032b6570032100", "hex"); // an Ed25519 public key in SPKI form, without the key
function signedBy(wallet: string, message: string, signature: string): boolean {
  const sig = Buffer.from(signature, "base64");
  if (sig.length !== 64) return false;
  try {
    return verify(null, Buffer.from(message), createPublicKey({ key: Buffer.concat([DER, new PublicKey(wallet).toBytes()]), format: "der", type: "spki" }), sig);
  } catch { return false; }
}
const isWallet = (s: unknown): s is string => { try { return typeof s === "string" && new PublicKey(s).toBase58() === s; } catch { return false; } };

export class Profiles {
  readonly db: DatabaseSync;
  private readonly path: string;
  private readonly now: () => number;
  constructor(path = ":memory:", now: () => number = Date.now) {
    this.path = path;
    this.now = now;
    this.db = new DatabaseSync(path);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA busy_timeout = 3000;
      CREATE TABLE IF NOT EXISTS profiles (wallet TEXT PRIMARY KEY, name TEXT, name_key TEXT UNIQUE, avatar INTEGER,
        name_at INTEGER, signed_at INTEGER, updated_at INTEGER);
      -- Names nobody else may take until then (given up, or removed by us: no end).
      CREATE TABLE IF NOT EXISTS held_names (name_key TEXT PRIMARY KEY, wallet TEXT, until INTEGER);
    `);
  }
  private row(wallet: string) { return this.db.prepare("SELECT * FROM profiles WHERE wallet = ?").get(wallet) as Row | undefined; }
  get(wallet: string): Profile | null {
    const r = this.row(wallet);
    return r ? { name: r.name, avatar: r.avatar, updatedAt: r.updated_at } : null;
  }

  /** Checks and saves a signed profile. `botNames`, `botWallets`: AI agents and house bots, whose names nobody may copy. */
  save(input: unknown, bots: { wallet: string; name: string }[] = []): Result {
    const b = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
    const { wallet, time, signature } = b;
    if (!isWallet(wallet) || typeof time !== "string" || typeof signature !== "string" || signature.length > 100) return refuse(400, "That request isn't complete.");
    const name = b.name ?? null, avatar = b.avatar ?? null;
    if (name !== null && typeof name !== "string") return refuse(400, "That name can't be used.");
    if (avatar !== null && !(Number.isInteger(avatar) && (avatar as number) >= 1 && (avatar as number) <= AVATARS)) return refuse(400, "Unknown avatar.");
    const look = { name, avatar } as Look;

    const at = Date.parse(time), now = this.now();
    if (!Number.isFinite(at) || new Date(at).toISOString() !== time || at < now - SIGNED_FOR_MS || at > now + AHEAD_MS) return refuse(400, "That signature is too old, or your device's clock is wrong. Try again.");
    if (!signedBy(wallet, profileMessage(wallet, look, time), signature)) return refuse(401, "The signature doesn't match this wallet.");
    if (bots.some((x) => x.wallet === wallet)) return refuse(403, "AI agents and house bots can't have a player profile.");
    const old = this.row(wallet);
    // Every signature works once: it must be newer than the last one used.
    if (old && at <= old.signed_at) return refuse(409, "That signature was already used. Try again.");

    const renamed = name !== (old?.name ?? null), key = name === null ? null : nameKey(name as string);
    if (renamed && name !== null) {
      const problem = nameProblem(name as string, bots.map((x) => x.name));
      if (problem) return refuse(400, problem);
      if (old?.name_at && now < old.name_at + NAME_EVERY_MS) return { status: 429, body: { error: "You can change your name once every 7 days.", nextNameAt: old.name_at + NAME_EVERY_MS } };
      const owner = this.db.prepare("SELECT wallet FROM profiles WHERE name_key = ?").get(key) as { wallet: string } | undefined;
      const held = this.db.prepare("SELECT wallet, until FROM held_names WHERE name_key = ?").get(key) as { wallet: string | null; until: number | null } | undefined;
      if ((owner && owner.wallet !== wallet) || (held && held.wallet !== wallet && (held.until === null || held.until > now))) return refuse(409, "That name, or one that looks like it, is taken.");
    }
    this.db.exec("BEGIN IMMEDIATE");
    try {
      if (renamed && old?.name_key && old.name_key !== key) this.hold(old.name_key, wallet, now + NAME_HOLD_MS);
      if (renamed && key) this.db.prepare("DELETE FROM held_names WHERE name_key = ?").run(key);
      this.db.prepare(`INSERT INTO profiles VALUES (:wallet,:name,:name_key,:avatar,:name_at,:signed_at,:updated_at)
        ON CONFLICT(wallet) DO UPDATE SET name=excluded.name, name_key=excluded.name_key, avatar=excluded.avatar,
        name_at=excluded.name_at, signed_at=excluded.signed_at, updated_at=excluded.updated_at`).run({
        wallet, name: look.name, name_key: key, avatar: look.avatar,
        // Taking a name off doesn't restart the 7 days, and doesn't end them.
        name_at: renamed && name !== null ? now : (old?.name_at ?? null), signed_at: at, updated_at: now,
      });
      this.db.exec("COMMIT");
    } catch (e) { this.db.exec("ROLLBACK"); throw e; }
    return { status: 200, body: { ...this.get(wallet)! } };
  }
  private hold(key: string, wallet: string | null, until: number | null) {
    this.db.prepare("INSERT INTO held_names VALUES (?,?,?) ON CONFLICT(name_key) DO UPDATE SET wallet=excluded.wallet, until=excluded.until").run(key, wallet, until);
  }

  /** For us (profile-admin.ts): takes a name away for good. Its player can pick another at once. */
  removeName(name: string): string | null {
    const key = nameKey(name), r = this.db.prepare("SELECT wallet FROM profiles WHERE name_key = ?").get(key) as { wallet: string } | undefined;
    this.hold(key, null, null);
    if (r) this.db.prepare("UPDATE profiles SET name = NULL, name_key = NULL, name_at = NULL, updated_at = ? WHERE wallet = ?").run(this.now(), r.wallet);
    return r?.wallet ?? null;
  }
  /** One copy per weekday next to the database, so the last 7 days can be restored. */
  backup(): string | null {
    if (this.path === ":memory:") return null;
    const to = `${this.path}.backup-${new Date(this.now()).getUTCDay()}`, tmp = `${to}.tmp`;
    if (existsSync(tmp)) rmSync(tmp);
    this.db.prepare("VACUUM INTO ?").run(tmp);
    renameSync(tmp, to);
    return to;
  }
}

/** At most `max` saves a minute per address. */
export class SaveLimit {
  private counts = new Map<string, number>();
  private minute = 0;
  private readonly max: number;
  constructor(max = 20) { this.max = max; }
  allow(ip: string, now = Date.now()): boolean {
    const m = Math.floor(now / 60_000);
    if (m !== this.minute) { this.minute = m; this.counts.clear(); }
    const n = (this.counts.get(ip) ?? 0) + 1;
    this.counts.set(ip, n);
    return n <= this.max;
  }
}
