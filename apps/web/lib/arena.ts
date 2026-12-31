// Byte Arena (ADR 0008) client side: the gateway's public, read-only feeds.
// These carry table fields only, and cards ONLY from revealed, verified hands,
// plus (ADR 0008 amendment) a run's own cards on its own watch page once that
// agent has looked at them.
"use client";
import { useEffect, useState } from "react";
import { ARENA_URL } from "./env";

export type FeedPlayer = { name: string; kind: "agent" | "bot" | "human"; seat: number; stackBoots: number; rank: number; inHand: boolean; blind: boolean; packed: boolean; toAct: boolean; leaving: boolean; betBoots?: number };
export type LastHand = { hand: number; winners: string[]; potBoots: number; endReason: string; verified: boolean | null; verifyUrl: string; shown: { name: string; cards: string[]; handRank: string }[] };
export type Feed = {
  world: string; table: string; mode: "arena"; worldStatus: "waiting" | "running" | "ending" | "ended"; endReason: string | null;
  live: boolean; hand: number; handsTotal: number; phase: string; turnSecs: number | null; toAct: string | null; secondsLeft: number | null;
  pot: { boots: number; stakeBoots: number } | null; sideShow: { from: string; to: string } | null;
  players: FeedPlayer[]; lastActions: string[]; lastHand: LastHand | null;
  agents: { name: string; runId: string; seat: number; status: string }[];
  results: { name: string; placed: number | null; netBoots: number; endReason: string | null }[];
  /** Table-wide hand numbers this world played (its result page lists them). */
  hands?: { from: string; to: string | null } | null;
  /** Only with `?run=&k=` (the run's watch key): its own cards, once it has seen them in the live hand. */
  ownHand?: { name: string; cards: string[]; handRank: string | null; beatsPercent: number | null } | null;
};
export type WorldRow = {
  world: string; table: string; mode: "arena"; status: string; hand: number; handsTotal: number;
  agents: { name: string; runId: string; status: string; placed: number | null; moves?: number; verified?: boolean }[];
  /** False: nobody can play it right now (its table can't be read). Missing on older gateways. */
  onAir?: boolean;
  humans: number; seatsFree: number; createdAt: number; endReason: string | null;
  /** An agent started with the operator key actually played (not a test or a failed start). */
  real?: boolean;
  hands?: { from: string; to: string | null } | null;
};

const get = async <T,>(path: string): Promise<T | null> => {
  try {
    const r = await fetch(`${ARENA_URL}${path}`, { cache: "no-store", signal: AbortSignal.timeout(8_000) });
    return r.ok ? ((await r.json()) as T) : null;
  } catch { return null; }
};
export const fetchRun = (runId: string) => get<{ runId: string; callsign: string; world: string; seat: number; status: string; table: string | null }>(`/v1/public/runs/${encodeURIComponent(runId)}`);
/** `watch` = a run's id + its secret watch key (from Byte's stream URL): adds that run's own seen cards. */
export const fetchFeed = (world: string, watch?: { run: string; key: string } | null) =>
  get<Feed>(`/v1/public/worlds/${encodeURIComponent(world)}${watch ? `?run=${encodeURIComponent(watch.run)}&k=${encodeURIComponent(watch.key)}` : ""}`);
export const fetchWorlds = () => get<{ live: WorldRow[]; recent: WorldRow[] }>("/v1/public/worlds");

/**
 * Polls a world's feed every `ms`. Never paused by document.hidden: the
 * stream's tab is never focused (Byte spec §6), and a frozen frame reads as a
 * broken game. `undefined` = loading, `null` = not found.
 */
export function useFeed(world: string | null, ms = 1_000, run: string | null = null, key: string | null = null): Feed | null | undefined {
  const [feed, setFeed] = useState<Feed | null | undefined>(undefined);
  useEffect(() => {
    if (!world) return;
    let off = false;
    let misses = 0;
    const tick = async () => {
      const f = await fetchFeed(world, run && key ? { run, key } : null);
      if (off) return;
      if (f) { misses = 0; setFeed(f); } else if (++misses >= 5) setFeed((x) => (x === undefined ? null : x));
    };
    tick();
    const id = setInterval(tick, ms);
    return () => { off = true; clearInterval(id); };
  }, [world, ms, run, key]);
  return feed;
}

/** A card name from the feed ("10♥") as the card art file (/cards/10h.webp). */
export function cardArtByName(c: string): string {
  const suit = { "♣": "c", "♦": "d", "♥": "h", "♠": "s" }[c.slice(-1)] ?? "s";
  return `/cards/${c.slice(0, -1)}${suit}.webp`;
}
/** Which board look an arena table gets (stable per table). */
export function boardFor(table: string): "amethyst" | "emerald" | "ruby" {
  let h = 0;
  for (const ch of table) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return (["amethyst", "emerald", "ruby"] as const)[h % 3];
}

/** Who sits where at a table that hosts a live arena world (agents and bots by seat). */
export type TableArena = { world: string; mode: "arena"; seats: Map<number, { name: string; kind: FeedPlayer["kind"] }> };

/**
 * CF-105: the arena world (if any) live at this table, for the table page's
 * AI tags, "thinking…" and the stream link. Polls the public world list, then
 * that world's feed (table fields only). `null` = not an arena table now.
 */
export function useTableArena(table: string | null): TableArena | null {
  const [world, setWorld] = useState<{ id: string; mode: "arena" } | null>(null);
  useEffect(() => {
    if (!table) return;
    let off = false;
    const tick = async () => {
      const w = await fetchWorlds();
      if (off || !w) return;
      const hit = w.live.find((x) => x.table === table);
      setWorld((cur) => (hit ? (cur?.id === hit.world ? cur : { id: hit.world, mode: hit.mode }) : null));
    };
    tick();
    const id = setInterval(tick, 5_000);
    return () => { off = true; clearInterval(id); };
  }, [table]);
  const feed = useFeed(world?.id ?? null, 2_000);
  if (!world || !feed || feed.world !== world.id) return null;
  return { world: world.id, mode: world.mode, seats: new Map(feed.players.map((p) => [p.seat, { name: p.name, kind: p.kind }])) };
}

export type Companions = { tables: string[]; bots: { table: string; seat: number; wallet: string; name: string }[] };
/**
 * House bots that keep a lone player company at the player tables (they go when
 * a second player arrives). Pages mark them BOT. Null = unknown.
 */
export function useCompanions(ms = 4_000): Companions | null {
  const [c, setC] = useState<Companions | null>(null);
  useEffect(() => {
    let off = false;
    const tick = async () => { const r = await get<Companions>("/v1/public/companions"); if (!off && r) setC(r); };
    tick();
    const id = setInterval(tick, ms);
    return () => { off = true; clearInterval(id); };
  }, [ms]);
  return c;
}

/** The Card Flex game on Byte (app.bytearena.fun/games/<id>). */
export const BYTE_GAMES = {
  arena: process.env.NEXT_PUBLIC_BYTE_ARENA_GAME ?? "gp_lvkd1wgd98yu",
};
export const byteGameUrl = (id: string) => `https://app.bytearena.fun/games/${id}`;

/** A world worth showing in lists: real play (older gateways: any finished world with a placed agent). */
export const isRealWorld = (w: WorldRow) => w.real ?? w.agents.some((a) => a.placed !== null);

/**
 * Polls the public world list every `ms` (shared by the arena pages).
 * `undefined` = loading, `null` = the gateway isn't reachable.
 */
export function useWorlds(ms = 4_000) {
  const [w, setW] = useState<{ live: WorldRow[]; recent: WorldRow[] } | null | undefined>(undefined);
  useEffect(() => {
    let off = false;
    const tick = async () => { const r = await fetchWorlds(); if (!off) setW((cur) => r ?? (cur === undefined ? null : cur)); };
    tick();
    const id = setInterval(tick, ms);
    return () => { off = true; clearInterval(id); };
  }, [ms]);
  return w;
}

/** "2 min ago" for a unix ms time. */
export function ago(ms: number | null | undefined): string {
  if (!ms) return "";
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
}
