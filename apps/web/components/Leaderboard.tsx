"use client";

// The full board (CF-114): top three on a podium, then rows, with the
// player's own row always in view. Rules: docs/adr/0009-player-ranking.md.
import Link from "next/link";
import { useEffect, useState } from "react";
import { api, type ApiCard, type ApiLeaderboard } from "@/lib/api";
import { count, playerPath, plural } from "@/lib/rank";
import { useWallet } from "@/lib/wallet";
import { Gloss } from "./Gloss";
import { PANEL_CSS, Pager, cardData } from "./PlayerPanels";
import { RankCard, RankHead, RankRow } from "./RankCard";

const PER_PAGE = 25;

export function Leaderboard() {
  const { wallet } = useWallet();
  const me = wallet?.publicKey.toBase58();
  const [page, setPage] = useState(0);
  const [board, setBoard] = useState<ApiLeaderboard | null | undefined>(undefined);
  const [top, setTop] = useState<ApiCard[]>([]);
  const [mine, setMine] = useState<ApiCard | null>(null);

  useEffect(() => {
    let off = false;
    const load = async () => {
      const [b, first, c] = await Promise.all([api.leaderboard(PER_PAGE, 3 + page * PER_PAGE), api.leaderboard(3), me ? api.card(me) : null]);
      const cards = await Promise.all((first?.rows ?? []).map((r) => api.card(r.wallet)));
      if (off) return;
      setBoard(b);
      setTop(cards.filter((x) => x !== null));
      setMine(c);
    };
    load();
    const id = setInterval(load, 15_000);
    return () => { off = true; clearInterval(id); };
  }, [page, me]);

  const pages = Math.max(1, Math.ceil(((board?.total ?? 0) - 3) / PER_PAGE));
  return (
    <div className="lb">
      <style>{PANEL_CSS + CSS}</style>
      <header className="lb-head">
        <h1><Gloss>Leader</Gloss><Gloss tone="blue">board</Gloss></h1>
        <p>Every rank comes from hands anyone can verify. It&apos;s just for fun, on Devnet.</p>
      </header>

      {board === undefined && <p className="pp-note" role="status">Loading the leaderboard…</p>}
      {board === null && <section className="pp-panel" data-testid="lb-offline"><h2>The leaderboard can&apos;t be reached</h2><p className="pp-note">The hand history server is offline. Your money and seats don&apos;t depend on it: they&apos;re on your <Link href="/dashboard">dashboard</Link>.</p></section>}
      {board?.total === 0 && <section className="pp-panel"><h2>Nobody is ranked yet</h2><p className="pp-note">Play one hand against a person and the first spot is yours. <Link href="/tables">Find a table</Link></p></section>}

      {!!top.length && (
        <ol className="lb-podium" aria-label="Top three">
          {top.map((c) => (
            <li key={c.wallet} className={`is-${c.rank}`}>
              <Link href={playerPath(c.wallet)}><RankCard card={cardData(c)} size={c.rank === 1 ? "large" : "small"} you={c.wallet === me} /></Link>
            </li>
          ))}
        </ol>
      )}

      {!!board?.total && (
        <section className="lb-rows rank-box" aria-label="All ranked players">
          <table className="rank-table">
            <caption className="sr-only">Ranked players, {3 + page * PER_PAGE + 1} and below</caption>
            <RankHead />
            <tbody>{board.rows.map((r) => <RankRow key={r.wallet} card={r} you={r.wallet === me} />)}</tbody>
          </table>
          {!board.rows.length && page === 0 && <p className="pp-note">No more ranked players yet.</p>}
          {pages > 1 && <Pager page={page} pages={pages} setPage={setPage} what="players" />}
          <p className="lb-total">{plural(board.total, "ranked player")}</p>
        </section>
      )}

      <section className="pp-panel lb-how" id="how">
        <h2>How ranking works</h2>
        <ul>
          <li>Each hand that counts gives you <b>1 point</b>. Win it and you get <b>10 more for each opponent you beat</b>. Opponents who split the pot with you don&apos;t add points.</li>
          <li>Only verified hands against people count. Hands with only bots or AI agents don&apos;t.</li>
          <li>You and the same opponent count for each other in your <b>first 20 hands per day</b> (UTC). A hand counts for you while at least one opponent still does.</li>
          <li>You get a rank from your <b>first counted hand</b>, and it moves as you and others play.</li>
          <li>On equal points, the higher win rate goes first, then fewer hands, then the wallet address.</li>
          <li>Tokens won or lost never change your rank.</li>
        </ul>
        <p>Levels: Rookie from 0 points, Bluffer 100, Captain 500, Queen 1,500, King 4,000. A day is based on when our indexer saw the hand.</p>
      </section>

      {mine && mine.verifiedHands > 0 && (
        <div className="lb-me rank-box" data-testid="lb-me">
          <table className="rank-table" aria-label="Your place: rank, player, level, points, hands and win rate"><tbody><RankRow card={cardData(mine)} you /></tbody></table>
          {mine.rank === null && mine.person && <p>Play one hand against a person to get a rank</p>}
        </div>
      )}
    </div>
  );
}

const CSS = `
.lb{container-type:inline-size;padding:14px 0 40px;font-family:var(--font-outfit),system-ui,sans-serif;color:#fff}
.lb ul,.lb ol{margin:0;padding:0;list-style:none}
.lb-head{display:flex;flex-wrap:wrap;align-items:end;justify-content:space-between;gap:10px 30px;padding:6px 4px 26px}
.lb-head h1{margin:0;font-size:clamp(34px,7cqw,64px);text-transform:uppercase}
.lb-head .gloss + .gloss{margin-left:.04em}
.lb-head p{max-width:330px;margin:0;font-size:15.5px;line-height:1.45;color:#e0d2f0}
.lb .lb-podium{display:flex;align-items:end;justify-content:center;gap:clamp(18px,5cqw,64px);padding:30px 0 50px}
.lb-podium li{position:relative}
.lb-podium .is-1{order:2}
.lb-podium .is-2{order:1}
.lb-podium .is-3{order:3}
.lb-podium a{display:block;border-radius:24px}
.lb-podium .is-1 .rc{--rc-w:clamp(190px,27cqw,290px)}
.lb-podium :is(.is-2,.is-3) .rc{--rc-w:clamp(150px,21cqw,226px)}
.lb-podium .is-2{padding-bottom:26px}
@container (max-width:600px){
  .lb .lb-podium{display:grid;grid-template-columns:1fr 1fr;justify-items:center;gap:34px 12px;padding-top:34px}
  .lb-podium .is-1{grid-column:1/-1;order:0}
  .lb-podium .is-1 .rc{--rc-w:min(280px,calc(100cqw - 40px))}
  .lb-podium :is(.is-2,.is-3) .rc{--rc-w:calc(50cqw - 20px)}
  .lb-podium .is-2{padding-bottom:0}
}
.lb > .pp-panel + .pp-panel{margin-top:18px}
.lb > .pp-panel h2 + .pp-note{margin-top:8px}
.lb-rows{margin-bottom:26px}
.lb-total{margin:12px 0 0;text-align:center;font-size:13.5px;color:#cdbce4}
.lb-how h2{margin-bottom:12px}
.lb-how ul{display:grid;gap:9px;max-width:72ch}
.lb-how li{position:relative;padding-left:22px;font-size:15.5px;line-height:1.5;color:#e6daf3}
.lb-how li::before{content:"";position:absolute;left:2px;top:.5em;width:9px;height:9px;border-radius:3px;background:#ffc61a;transform:rotate(45deg)}
.lb-how b{font-weight:600;color:#fff}
.lb-how p{max-width:72ch;margin:14px 0 0;font-size:14px;line-height:1.5;color:#cdbce4}
/* your row stays at the bottom of the screen */
.lb-me{position:sticky;bottom:10px;z-index:5;margin-top:22px;border-radius:18px;background:#1c0620;box-shadow:0 0 0 3px #ffc61a,0 14px 34px rgba(5,0,18,.6)}
.lb-me .rank-table{border-spacing:0}
.lb-me .rr td{background:none}
.lb-me p{margin:0;padding:0 14px 10px;font-size:13px;color:#ffe9a3}
html[data-land] .lb-head{padding-bottom:10px}
html[data-land] .lb-head h1{font-size:36px}
html[data-land] .lb-me .rr td{height:46px}
.lb a:focus-visible{outline:3px solid #fff;outline-offset:3px}
`;
