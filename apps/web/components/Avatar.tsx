// Player avatar: a Card Flex character (public/avatars/1-8.webp). Players pick
// one in their profile (CF-115); until then it's one of the first six by
// `index` (a hash of the wallet), so each player keeps the same character. Byte Arena pages use their own set
// (public/avatars/arena/1-7.webp, `set="arena"`): agents only, never players' tables.
/** Characters given by hash. */
export const AVATAR_COUNT = 6;
/** Characters players can pick. */
export const AVATAR_TOTAL = 8;
export const ARENA_AVATAR_COUNT = 7;

export function Avatar({ name, index, size = 64, set = "table" }: { name: string; index: number; size?: number; set?: "table" | "arena" }) {
  const arena = set === "arena";
  const n = (arena ? Math.abs(index) % ARENA_AVATAR_COUNT : index >= 0 && index < AVATAR_TOTAL ? index : Math.abs(index) % AVATAR_COUNT) + 1;
  return (
    <img
      src={arena ? `/avatars/arena/${n}.webp` : `/avatars/${n}.webp`}
      alt={name}
      width={size}
      height={size}
      className="block rounded-full object-cover"
      style={{ width: size, height: size, boxShadow: "inset 0 0 0 2px rgba(255,214,102,.35)" }}
      draggable={false}
    />
  );
}

/**
 * Characters for everyone at one table. Each wallet prefers its own character
 * (hash of the address); if someone earlier in seat order already has it, it
 * takes the next free one. Characters players picked themselves (`picked`, 1-8)
 * always stay, so only two players with the same pick look the same.
 */
export function avatarIndexes(wallets: (string | null | undefined)[], hash: (w: string) => number, picked?: (w: string) => number | null | undefined): Map<string, number> {
  const out = new Map<string, number>();
  const used = new Set<number>();
  for (const w of wallets) {
    const n = w && picked?.(w);
    if (w && n) { out.set(w, n - 1); used.add(n - 1); }
  }
  for (const w of wallets) {
    if (!w || out.has(w)) continue;
    let n = Math.abs(hash(w)) % AVATAR_COUNT;
    for (let k = 0; k < AVATAR_COUNT && used.has(n); k++) n = (n + 1) % AVATAR_COUNT;
    used.add(n);
    out.set(w, n);
  }
  return out;
}
