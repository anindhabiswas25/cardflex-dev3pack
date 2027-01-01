// How a rank looks (CF-114): characters, frames and share texts. Shared by the
// rank card on the page (components/RankCard.tsx) and the images made on the
// server (lib/shareImage.tsx). The rules are in docs/adr/0009-player-ranking.md.
import { PublicKey } from "@solana/web3.js";
import type { LevelName } from "./api";
import { AVATAR_COUNT } from "@/components/Avatar";
import { hashIndex, short } from "./format";

/** Colours behind each avatar (public/avatars/<n>.webp), taken from its own art. */
export type Character = { name: string; light: string; deep: string };
const CHARACTERS: Character[] = [
  { name: "The Ember Sage", light: "#8f6bff", deep: "#3a1a8f" },
  { name: "The Masked Jester", light: "#ff9cc4", deep: "#b03a82" },
  { name: "The Neon Trickster", light: "#4fd9a6", deep: "#0d6a5e" },
  { name: "The Grinning Gambler", light: "#ffc056", deep: "#a8540f" },
  { name: "The Crimson Dealer", light: "#ff7a70", deep: "#a8152b" },
  { name: "The Emerald Boss", light: "#74d68b", deep: "#14603c" },
];
/** The same character the wallet has at the tables (Avatar.tsx, same hash). */
export const characterOf = (wallet: string) => { const n = hashIndex(wallet) % AVATAR_COUNT; return { ...CHARACTERS[n], index: n }; };

/** Card frame per level: a light-to-dark metal, listed light, base, dark. */
export const FRAMES: Record<LevelName | "champion", { material: string; light: string; base: string; dark: string }> = {
  Rookie: { material: "wood", light: "#c98f58", base: "#8a5630", dark: "#54301a" },
  Bluffer: { material: "bronze", light: "#ffcf9c", base: "#c9772f", dark: "#7a3c10" },
  Captain: { material: "silver", light: "#ffffff", base: "#b4bfd2", dark: "#67718a" },
  Queen: { material: "gold", light: "#fff3a8", base: "#ffb81f", dark: "#c96f00" },
  King: { material: "royal", light: "#ffe9a3", base: "#8a3cf0", dark: "#3d0f8c" },
  champion: { material: "champion gold", light: "#fffbd6", base: "#ffc61a", dark: "#e07a00" },
};
export const frameOf = (level: LevelName, rank: number | null) => FRAMES[rank === 1 ? "champion" : level];

export function isWallet(s: string): boolean {
  try { return new PublicKey(s).toBase58() === s; } catch { return false; }
}
export const playerPath = (wallet: string) => `/player/${wallet}`;
export const percent = (x: number) => `${Math.round(x * 100)}%`;
export const count = (n: number) => n.toLocaleString("en-US");
export const plural = (n: number, one: string, many = `${one}s`) => `${count(n)} ${n === 1 ? one : many}`;

/** The post for X. `mine`: the player shares their own card. */
export function shareText(wallet: string, rank: number | null, mine: boolean): string {
  if (mine) return rank ? `I'm #${rank} on Card Flex. Come and take my spot. 👑` : "My Card Flex story starts now. 👀";
  return rank ? `${short(wallet)} is #${rank} on Card Flex. Come and take the spot. 👑` : `${short(wallet)} plays on Card Flex. 👀`;
}
