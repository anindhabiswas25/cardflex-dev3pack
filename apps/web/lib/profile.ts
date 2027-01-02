"use client";
// Player names and looks (CF-115, docs/adr/0010-player-profiles.md): looked up
// in batches and kept for a minute; saved with a signed message (free, no
// transaction). API offline = no names: callers show the short address.
import { useEffect, useState } from "react";
import { api, type ApiProfile } from "./api";
import { API_URL } from "./env";
import type { CfWallet } from "./wallet";

const KEEP_MS = 60_000, BATCH = 50;
const known = new Map<string, { at: number; p: ApiProfile | null }>();
const listeners = new Set<() => void>();
const queue = new Set<string>();
let timer: ReturnType<typeof setTimeout> | undefined;

async function flush() {
  timer = undefined;
  const all = [...queue];
  queue.clear();
  for (let i = 0; i < all.length; i += BATCH) {
    const part = all.slice(i, i + BATCH), got = await api.profiles(part);
    for (const w of part) known.set(w, { at: Date.now(), p: got ? (got[w] ?? null) : (known.get(w)?.p ?? null) });
  }
  listeners.forEach((f) => f());
}
function ask(wallet: string) {
  const k = known.get(wallet);
  if (k && Date.now() - k.at < KEEP_MS) return;
  queue.add(wallet);
  timer ??= setTimeout(flush, 20);
}

/** Profiles of these wallets, as they arrive. */
export function useProfiles(wallets: (string | null | undefined)[]): Map<string, ApiProfile> {
  const [, redraw] = useState(0);
  const key = [...new Set(wallets.filter((w) => !!w))].sort().join(",");
  useEffect(() => {
    if (!key) return;
    const list = key.split(","), look = () => list.forEach(ask), changed = () => redraw((n) => n + 1);
    listeners.add(changed);
    look();
    const id = setInterval(look, KEEP_MS);
    return () => { listeners.delete(changed); clearInterval(id); };
  }, [key]);
  return new Map((key ? key.split(",") : []).flatMap((w) => { const p = known.get(w)?.p; return p ? [[w, p] as const] : []; }));
}

export type Look = Omit<ApiProfile, "updatedAt">;

/** Must match profileMessage in services/api/src/profiles.ts. */
const message = (wallet: string, p: Look, time: string) =>
  ["Card Flex profile", "", "Save this profile for my wallet. It's free and sends no transaction.", "", `Wallet: ${wallet}`, `Name: ${p.name ?? "(none)"}`,
    `Avatar: ${p.avatar ?? "(default)"}`, `Time: ${time}`].join("\n");

/** Signs and saves; throws with a message for the player. */
export async function saveProfile(wallet: CfWallet, { name, avatar }: Look): Promise<ApiProfile> {
  const me = wallet.publicKey.toBase58(), look = { name, avatar }, time = new Date().toISOString();
  const sig = await wallet.signMessage(new TextEncoder().encode(message(me, look, time)));
  let r: Response;
  try {
    r = await fetch(`${API_URL}/profiles`, {
      method: "POST", headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(10_000),
      body: JSON.stringify({ wallet: me, ...look, time, signature: btoa(String.fromCharCode(...sig)) }),
    });
  } catch { throw new Error("The server can't be reached, so nothing was saved. Try again in a moment."); }
  const body = (await r.json().catch(() => ({}))) as ApiProfile & { error?: string; nextNameAt?: number };
  if (!r.ok) throw new Error(body.nextNameAt ? `${body.error} Next change: ${new Date(body.nextNameAt).toLocaleDateString("en-GB", { day: "numeric", month: "long" })}.` : (body.error ?? "That couldn't be saved. Try again."));
  known.set(me, { at: Date.now(), p: body });
  listeners.forEach((f) => f());
  return body;
}
