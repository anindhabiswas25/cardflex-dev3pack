"use client";

// Public page of one wallet (CF-114): card, stats and recent verified hands.
import Link from "next/link";
import { useEffect, useState } from "react";
import { api, type ApiCard, type ApiPlayer } from "@/lib/api";
import { short } from "@/lib/format";
import { useWallet } from "@/lib/wallet";
import { HandList, LevelProgress, PANEL_CSS, PlayerStats, cardData } from "./PlayerPanels";
import { EmptyRankCard, RankCard } from "./RankCard";
import { ShareCard } from "./ShareCard";

const day = (ms: number) => new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

export function PlayerPage({ wallet, initial }: { wallet: string; initial: ApiCard | null }) {
  const { wallet: connected } = useWallet();
  const mine = connected?.publicKey.toBase58() === wallet;
  const [card, setCard] = useState(initial);
  const [player, setPlayer] = useState<ApiPlayer | null | undefined>(undefined);
  useEffect(() => {
    let off = false;
    const load = async () => {
      const [c, p] = await Promise.all([api.card(wallet), api.player(wallet, 50)]);
      if (off) return;
      setCard(c);
      setPlayer(p);
    };
    load();
    const id = setInterval(load, 15_000);
    return () => { off = true; clearInterval(id); };
  }, [wallet]);
  const hands = player?.recent.filter((h) => h.verified) ?? [];

  return (
    <div className="pl">
      <style>{PANEL_CSS + CSS}</style>
      <section className="pl-card" aria-label="Rank card">
        {card?.verifiedHands ? <RankCard card={cardData(card)} you={mine} /> : <EmptyRankCard wallet={wallet} of={!card ? "offline" : mine ? "you" : "player"} />}
        <div className="pl-side">
          <h1>{mine ? "Your player page" : `Player ${short(wallet)}`}</h1>
          {card ? <LevelProgress card={card} /> : <p className="pp-note" role="status" data-testid="player-offline">This player&apos;s rank can&apos;t be reached right now. The hand history server is offline.</p>}
          {card && <ShareCard wallet={wallet} rank={card.rank} mine={mine} />}
          <p className="pl-addr"><code>{wallet}</code></p>
        </div>
      </section>
      <div className="pl-main">
        <section className="pp-panel">
          <header><h2>Stats</h2>{card?.firstPlayedAt && card.lastPlayedAt && <small>First hand {day(card.firstPlayedAt)}, last {day(card.lastPlayedAt)}</small>}</header>
          <PlayerStats card={card} />
        </section>
        <section className="pp-panel">
          <header><h2>Recent verified hands</h2></header>
          {player === undefined ? <p className="pp-note">Loading…</p>
            : player === null ? <p className="pp-note">The hand history can&apos;t be reached right now.</p>
            : hands.length ? <HandList hands={hands} self={wallet} />
            : <p className="pp-note">No verified hands yet. {mine && <Link href="/tables">Find a table</Link>}</p>}
        </section>
      </div>
    </div>
  );
}

const CSS = `
.pl{container-type:inline-size;display:grid;gap:22px;padding:30px 0 48px;font-family:var(--font-outfit),system-ui,sans-serif;color:#fff}
.pl ul{margin:0;padding:0;list-style:none}
.pl h1{margin:0;font-size:clamp(26px,5cqw,40px);font-weight:600;line-height:1.1}
.pl-card{display:grid;justify-items:center;gap:26px}
.pl-card .rc{--rc-w:min(300px,calc(100cqw - 32px))}
.pl-side{display:grid;gap:18px;width:min(100%,420px)}
.pl-addr{margin:0;font-size:clamp(10.5px,3.1cqw,12.5px);color:#e0d2f0;overflow-wrap:anywhere}
.pl-main{display:grid;gap:18px;min-width:0}
@container (min-width:600px){
  .pl-card{grid-template-columns:auto minmax(0,420px);justify-content:center;align-items:center;gap:clamp(30px,6cqw,80px)}
}
html[data-land] .pl{padding-top:22px}
html[data-land] .pl-card .rc{--rc-w:200px}
`;
