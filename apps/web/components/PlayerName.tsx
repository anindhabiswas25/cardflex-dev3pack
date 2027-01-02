"use client";
import Link from "next/link";
import { useProfiles } from "@/lib/profile";
import { short } from "@/lib/format";
import { playerPath } from "@/lib/rank";

/** A player's name (or short address), linked to their page. `both`: always with the address. */
export function PlayerName({ wallet, both }: { wallet: string; both?: boolean }) {
  const name = useProfiles([wallet]).get(wallet)?.name;
  return <><Link href={playerPath(wallet)} title={wallet} style={{ textDecoration: "underline", textUnderlineOffset: 3 }}>{name ?? short(wallet)}</Link>{both && name && <> ({short(wallet)})</>}</>;
}
