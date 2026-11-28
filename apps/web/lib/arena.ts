// Byte Arena (ADR 0008) client side: the gateway's public, read-only feeds.
// These carry table fields only, and cards ONLY from revealed, verified hands.
"use client";
import { useEffect, useState } from "react";
import { ARENA_URL } from "./env";

export type FeedPlayer = { name: string; kind: "agent" | "bot" | "human"; seat: number; stackBoots: number; rank: number; inHand: boolean; blind: boolean; packed: boolean; toAct: boolean; leaving: boolean };
export type LastHand = { hand: number; winners: string[]; potBoots: number; endReason: string; verified: boolean | null; verifyUrl: string; shown: { name: string; cards: string[]; handRank: string }[] };
export type Feed = {
  world: string; table: string; mode: "arena" | "human"; worldStatus: "waiting" | "running" | "ending" | "ended"; endReason: string | null;
  live: boolean; hand: number; handsTotal: number; phase: string; turnSecs: number | null; toAct: string | null; secondsLeft: number | null;
  pot: { boots: number; stakeBoots: number } | null; sideShow: { from: string; to: string } | null;
  players: FeedPlayer[]; lastActions: string[]; lastHand: LastHand | null;
  agents: { name: string; runId: string; seat: number; status: string }[];
  results: { name: string; placed: number | null; netBoots: number; endReason: string | null }[];
};
export type WorldRow = { world: string; table: string; mode: "arena" | "human"; status: string; hand: number; handsTotal: number; agents: { name: string; runId: string; status: string; placed: number | null }[]; humans: number; seatsFree: number; createdAt: number; endReason: string | null };

const get = async <T,>(path: string): Promise<T | null> => {
  try {
    const r = await fetch(`${ARENA_URL}${path}`, { cache: "no-store", signal: AbortSignal.timeout(8_000) });
    return r.ok ? ((await r.json()) as T) : null;
  } catch { return null; }
};
export const fetchRun = (runId: string) => get<{ runId: string; callsign: string; world: string; seat: number; status: string; table: string | null }>(`/v1/public/runs/${encodeURIComponent(runId)}`);
export const fetchFeed = (world: string) => get<Feed>(`/v1/public/worlds/${encodeURIComponent(world)}`);
export const fetchWorlds = () => get<{ live: WorldRow[]; recent: WorldRow[] }>("/v1/public/worlds");

/**
 * Polls a world's feed every `ms`. Never paused by document.hidden: the
 * stream's tab is never focused (Byte spec §6), and a frozen frame reads as a
 * broken game. `undefined` = loading, `null` = not found.
 */
export function useFeed(world: string | null, ms = 1_000): Feed | null | undefined {
  const [feed, setFeed] = useState<Feed | null | undefined>(undefined);
  useEffect(() => {
    if (!world) return;
    let off = false;
    let misses = 0;
    const tick = async () => {
      const f = await fetchFeed(world);
      if (off) return;
      if (f) { misses = 0; setFeed(f); } else if (++misses >= 5) setFeed((x) => (x === undefined ? null : x));
    };
    tick();
    const id = setInterval(tick, ms);
    return () => { off = true; clearInterval(id); };
  }, [world, ms]);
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
export type TableArena = { world: string; mode: "arena" | "human"; seats: Map<number, { name: string; kind: FeedPlayer["kind"] }> };

/**
 * CF-105: the arena world (if any) live at this table, for the table page's
 * AI tags, "thinking…" and the stream link. Polls the public world list, then
 * that world's feed (table fields only). `null` = not an arena table now.
 */
export function useTableArena(table: string | null): TableArena | null {
  const [world, setWorld] = useState<{ id: string; mode: "arena" | "human" } | null>(null);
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
