"use client";

// Public page of one wallet (CF-114): card, stats and recent verified hands,
// all on one screen (CF-115). Small screens show stats or hands, picked by tab.
import Link from "next/link";
import { useEffect, useState } from "react";
import { api, type ApiCard, type ApiPlayer } from "@/lib/api";
import { short } from "@/lib/format";
import { cardData } from "@/lib/cardData";
import { useWallet } from "@/lib/wallet";
import { HandList, LevelProgress, PANEL_CSS, PlayerStats } from "./PlayerPanels";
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
  const [tab, setTab] = useState<"stats" | "hands">("stats");
  // As many hands per page as the window is tall enough for.
  const [rows, setRows] = useState(3);
  useEffect(() => {
    const fit = () => setRows(document.documentElement.hasAttribute("data-land") ? 3 : Math.min(7, Math.max(3, Math.floor((innerHeight - (innerWidth >= 732 ? 500 : 470)) / 64))));
    fit();
    addEventListener("resize", fit);
    return () => removeEventListener("resize", fit);
  }, []);
  const hands = player?.recent.filter((h) => h.verified) ?? [];

  return (
    <div className="pl">
      <style>{PANEL_CSS + CSS}</style>
      <section className="pl-card" aria-label="Rank card">
        {card?.verifiedHands || card?.profile ? <RankCard card={cardData(card)} size="small" you={mine} /> : <EmptyRankCard wallet={wallet} of={!card ? "offline" : mine ? "you" : "player"} />}
        <div className="pl-side">
          <h1>{card?.profile?.name ?? (mine ? "Your player page" : short(wallet))}</h1>
          {card ? <LevelProgress card={card} /> : <p className="pp-note" role="status" data-testid="player-offline">This player&apos;s rank can&apos;t be reached right now. The hand history server is offline.</p>}
          {/* Only the player can flex their own rank. */}
          {mine && card && <ShareCard card={card} />}
          {mine && <Link href="/dashboard?edit" className="pl-edit">Edit profile</Link>}
        </div>
        <p className="pl-addr"><code>{wallet}</code></p>
      </section>
      <div className="pl-main" data-tab={tab}>
        <div className="pl-tabs pp-filter" role="group" aria-label="Show">
          {(["stats", "hands"] as const).map((t) => <button key={t} type="button" aria-pressed={tab === t} onClick={() => setTab(t)}>{t === "stats" ? "Stats" : "Hands"}</button>)}
        </div>
        <section className="pp-panel pl-stats">
          <header><h2>Stats</h2>{card?.firstPlayedAt && <small>Playing since {day(card.firstPlayedAt)}</small>}</header>
          <PlayerStats card={card} />
        </section>
        <section className="pp-panel pl-hands">
          {!player && <header><h2>Verified hands</h2></header>}
          {player === undefined ? <p className="pp-note">Loading…</p>
            : player === null ? <p className="pp-note">The hand history can&apos;t be reached right now.</p>
            : <HandList hands={hands} self={wallet} title="Verified hands" rows={rows} slots />}
        </section>
      </div>
    </div>
  );
}

// Small screens (and phones in landscape): one panel at a time, tighter rows, pager next to the title.
const small = (at: string) => `
${at} .pl-tabs{display:inline-flex;justify-self:start}
${at} .pl-main[data-tab=stats] .pl-hands,${at} .pl-main[data-tab=hands] .pl-stats{display:none}
${at} .pl-main{gap:8px}
${at} .pl .pp-panel{padding:12px;border-radius:22px}
${at} .pl .pp-panel > header{display:none}
${at} .pl .pp-hands{--row:54px}
${at} .pl .pp-pager{margin-top:8px}
`;
const CSS = `
.pl{container-type:inline-size;display:grid;gap:14px;padding:12px 0 16px;font-family:var(--font-outfit),system-ui,sans-serif;color:#fff}
.pl ul{margin:0;padding:0;list-style:none}
.pl h1{margin:0;font-size:clamp(21px,3.4cqw,32px);font-weight:600;line-height:1.1;letter-spacing:-.4px;overflow-wrap:anywhere}
.pl-tabs{display:none}
.pl-card{display:grid;grid-template-columns:auto minmax(0,1fr);align-items:center;gap:16px;padding-top:10px}
.pl-card .rc{--rc-w:140px}
.pl-side{display:grid;gap:12px;min-width:0}
.pl-addr{grid-column:1/-1;margin:0;font-size:11px;line-height:1.4;text-align:center;color:#cdbce4;overflow-wrap:anywhere}
.pl-edit{justify-self:center;color:#ffd76a;font-weight:600}
.pl-main{display:grid;align-content:start;gap:14px;min-width:0}
.pl .pp-stats{grid-template-columns:repeat(3,1fr)}
.pl .pp-stats > div{padding:0 10px}
.pl .pp-stats > div:first-child{padding-left:0}
.pl .pp-stats > div + div{border-left:1px solid rgba(255,255,255,.13)}
.pl .pp-panel{padding:16px 18px}
.pl .pp-blank{height:46px;width:32px}
.pl .pp-panel > header{margin-bottom:10px}
.pl .pp-hands{--row:58px}
.pl .pp-pager{margin-top:10px}
/* computers: two columns of the same height that fill the window (91px: the top bar) */
@media (min-width:732px){
  html:not([data-land]) .pl{grid-template-columns:332px minmax(0,1fr);gap:16px;min-height:min(calc(100vh - 91px),900px)}
  html:not([data-land]) .pl-card{grid-template-columns:minmax(0,1fr);justify-items:center;align-content:space-evenly;gap:10px;padding:18px 20px 12px;border-radius:30px;border:1px solid rgba(255,255,255,.08);background:linear-gradient(160deg,rgba(255,255,255,.055),rgba(255,255,255,.012))}
  html:not([data-land]) .pl-card .rc{--rc-w:clamp(190px,calc(50vh - 158px),290px)}
  html:not([data-land]) .pl-side{width:100%}
  html:not([data-land]) .pl h1{text-align:center}
  html:not([data-land]) .pl-main{grid-template-rows:auto minmax(0,1fr);align-content:stretch}
  html:not([data-land]) .pl-hands{display:flex;flex-direction:column}
  html:not([data-land]) .pl-hands .pp-hands{flex:1;grid-auto-rows:minmax(var(--row),1fr);align-content:stretch}
}
@media (max-width:731px){${small("html:not([data-land])")}}
${small("html[data-land]")}
html[data-land] .pl{grid-template-columns:minmax(0,1fr) minmax(0,1.15fr);align-items:start;gap:8px 20px;padding:4px 0 8px}
html[data-land] .pl > .pl-card{grid-template-columns:auto minmax(0,1fr);gap:16px}
html[data-land] .pl-card .rc{--rc-w:138px}
html[data-land] .pl h1{font-size:20px;text-align:left}
html[data-land] .pl-side{gap:9px}
html:not([data-land]) .pl-addr{font-size:10.8px}
html[data-land] .pl-addr{font-size:10.5px}
html[data-land] .pl .pp-hands{--row:48px}
`;
