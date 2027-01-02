import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PlayerPage } from "@/components/PlayerPage";
import { TopBar } from "@/components/TopBar";
import { SITE_URL } from "@/lib/env";
import { short } from "@/lib/format";
import { isWallet, periodText, playerPath, plural, shareImagePath, standing } from "@/lib/rank";
import { serverCard } from "@/lib/serverCard";

type Props = { params: Promise<{ wallet: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { wallet } = await params;
  if (!isWallet(wallet)) return { title: "Player not found · Card Flex" };
  const card = await serverCard(wallet);
  const s = card && standing(card), who = card?.profile?.name ?? short(wallet);
  const title = s?.rank ? `#${s.rank} on Card Flex ${periodText(s.period)} · ${who}` : `${who} on Card Flex`;
  const description = card?.verifiedHands ? `${card.level} with ${plural(card.points, "point")}. Every hand verified.` : "A rank card on Card Flex. Every hand verified.";
  const image = { url: card ? shareImagePath(card) : `${playerPath(wallet)}/share.png?v=0`, width: 1200, height: 630, alt: title };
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
