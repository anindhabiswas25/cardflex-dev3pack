import Link from "next/link";
import { EmptyRankCard } from "@/components/RankCard";
import { TopBar } from "@/components/TopBar";
import { Reorient } from "@/components/Reorient";

export default function PlayerNotFound() {
  return (
    <>
      <Reorient />
      <TopBar />
      <div className="stage-bg" aria-hidden />
      <main className="stage" data-testid="player-not-found">
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "center", gap: 44, padding: "36px 0 56px" }}>
          <EmptyRankCard size="small" of="player" />
          <div style={{ maxWidth: 400, display: "grid", gap: 14 }}>
            <p className="stage-eyebrow">Player</p>
            <h1 style={{ fontSize: 36, fontWeight: 500, lineHeight: 1.05, letterSpacing: "-.5px" }}>No player at this address</h1>
            <p style={{ fontSize: 16, lineHeight: 1.5, color: "#e0d2f0" }}>That isn&apos;t a Solana wallet address. Check the link: a character may be missing.</p>
            <Link href="/dashboard#leaderboard" className="stage-link">Open the leaderboard</Link>
          </div>
        </div>
      </main>
    </>
  );
}
