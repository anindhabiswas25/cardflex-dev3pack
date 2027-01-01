import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PlayerPage } from "@/components/PlayerPage";
import { TopBar } from "@/components/TopBar";
import { SITE_URL } from "@/lib/env";
import { short } from "@/lib/format";
import { isWallet, playerPath, plural } from "@/lib/rank";
import { serverCard } from "@/lib/serverCard";

type Props = { params: Promise<{ wallet: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { wallet } = await params;
  if (!isWallet(wallet)) return { title: "Player not found · Card Flex" };
  const card = await serverCard(wallet);
  const title = card?.rank ? `#${card.rank} on Card Flex · ${short(wallet)}` : `${short(wallet)} on Card Flex`;
  const description = card?.verifiedHands ? `${card.level} with ${plural(card.points, "point")}. Every hand verified.` : "A rank card on Card Flex. Every hand verified.";
  // Apps keep a preview per address: a new score gets a new one.
  const image = { url: `${playerPath(wallet)}/share.png?v=${card ? `${card.rank ?? 0}-${card.points}` : "0"}`, width: 1200, height: 630, alt: title };
  return {
    metadataBase: new URL(SITE_URL), title, description, alternates: { canonical: playerPath(wallet) },
    openGraph: { title, description, url: playerPath(wallet), siteName: "Card Flex", images: [image] },
    twitter: { card: "summary_large_image", title, description, images: [image] },
  };
}

export default async function Player({ params }: Props) {
  const { wallet } = await params;
  if (!isWallet(wallet)) notFound();
  return (
    <>
      <TopBar />
      <div className="stage-bg" aria-hidden />
      <main className="stage"><PlayerPage key={wallet} wallet={wallet} initial={await serverCard(wallet)} /></main>
    </>
  );
}
