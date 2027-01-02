"use client";

// The leaderboard, a panel of the dashboard (CF-115): three players at a
// time and always the same height, with the player's own row below. Rules: docs/adr/0009-player-ranking.md.
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { api, type ApiCard, type ApiLeaderboard } from "@/lib/api";
import type { Period } from "@/lib/rank";
import { cardData } from "@/lib/cardData";
import { Pager, ROWS } from "./PlayerPanels";
import { RankHead, RankRow } from "./RankCard";

export function Leaderboard({ me, card }: { me?: string; card?: ApiCard | null }) {
  const [page, setPage] = useState(0);
  const [period, setPeriod] = useState<Period>("month");
  const [board, setBoard] = useState<ApiLeaderboard | null | undefined>(undefined);
  const box = useRef<HTMLElement>(null);

  useEffect(() => {
    let off = false;
    const load = async () => { const b = await api.leaderboard(ROWS, page * ROWS, period); if (!off) setBoard(b); };
    load();
    const id = setInterval(load, 15_000);
    return () => { off = true; clearInterval(id); };
  }, [page, period]);
  // Links to "/dashboard#leaderboard": the panel appears after the page did.
  useEffect(() => { if (board !== undefined && location.hash === "#leaderboard") { box.current?.scrollIntoView({ block: "start" }); history.replaceState(null, "", location.pathname); } }, [board]);

  const pages = Math.max(1, Math.ceil((board?.total ?? 0) / ROWS));
  const mine = card && card.verifiedHands > 0 ? cardData(card, period) : null;
  return (
    <section ref={box} className="pp-panel rank-box lb" id="leaderboard" data-testid="leaderboard">
      <style>{CSS}</style>
      <header><h2>Leaderboard</h2><div className="pp-filter" role="group" aria-label="Which ranking">
        {(["month", "all"] as const).map((p) => <button key={p} type="button" aria-pressed={period === p} onClick={() => { setPeriod(p); setPage(0); }}>{p === "month" ? "This month" : "All time"}</button>)}
      </div></header>

      {board === undefined && <p className="pp-note" role="status">Loading the leaderboard…</p>}
      {board === null && <p className="pp-note" data-testid="lb-offline">The leaderboard can&apos;t be reached right now. Your money and seats don&apos;t depend on it.</p>}
      {board?.total === 0 && <p className="pp-note">{period === "month" ? "Nobody is ranked this month yet." : "Nobody is ranked yet."} Play one hand against a person and the first spot is yours. <Link href="/tables">Find a table</Link></p>}

      {!!board?.total && (
        <>
          <div className="lb-rows">
            <table className="rank-table" aria-label="Ranked players">
              <RankHead />
              <tbody>{board.rows.map((r) => <RankRow key={r.wallet} card={r} you={r.wallet === me} />)}</tbody>
            </table>
          </div>
          {mine && (
            <div className="lb-me" data-testid="lb-me">
              <table className="rank-table" aria-label="Your place: rank, player, level, points, hands and win rate"><tbody><RankRow card={mine} you /></tbody></table>
            </div>
          )}
          <Pager page={page} pages={pages} setPage={setPage} what="players" />
        </>
      )}

      <details className="lb-how" id="how">
        <summary>How ranking works</summary>
        <ul>
          <li>It&apos;s just for fun, on Devnet.</li>
          <li>Each hand that counts gives you <b>1 point</b>. Win it and you get <b>10 more for each opponent you beat</b>. Opponents who split the pot with you don&apos;t add points.</li>
          <li>Only verified hands against people count. Hands with only bots or AI agents don&apos;t.</li>
          <li>You and the same opponent count for each other in your <b>first 20 hands per day</b> (UTC). A hand counts for you while at least one opponent still does.</li>
          <li>You get a rank from your <b>first counted hand</b>, and it moves as you and others play.</li>
          <li><b>This month</b> counts only this calendar month (UTC), so everyone starts again on the 1st. <b>All time</b> never resets, and your level comes from it.</li>
          <li>On equal points, the higher win rate goes first, then fewer hands, then the wallet address.</li>
          <li>Tokens won or lost never change your rank.</li>
        </ul>
        <p>Levels: Rookie from 0 points, Bluffer 100, Captain 500, Queen 1,500, King 4,000. A day is based on when our indexer saw the hand.</p>
      </details>
    </section>
  );
}

const CSS = `
.pp-panel.lb{padding-bottom:8px}
.lb{scroll-margin-top:14px;color:#fff}
.lb-rows{min-height:201px}
/* fewer columns than the row can show: level is the ring around the picture */
.lb .rank-table :is(.rr-level,.rr-hands,th:nth-child(3)){display:none}
@container (min-width:401px){.lb .rank-table :is(th,td):nth-child(1){width:64px}.lb .rank-table :is(th,td):nth-child(4){width:84px}.lb .rank-table :is(th,td):nth-child(6){width:96px}}
.lb .rr td{height:50px}
.lb-me{margin-top:10px;border-radius:18px;background:rgba(255,214,102,.08);box-shadow:inset 0 0 0 1px rgba(255,214,102,.6)}
.lb-me .rank-table{border-spacing:0}
.lb-me .rr td{background:none}
.lb-how{margin-top:14px;border-top:1px solid rgba(255,255,255,.14)}
.lb-how summary{display:flex;align-items:center;justify-content:space-between;min-height:48px;cursor:pointer;font-size:15.5px;font-weight:600;list-style:none}
.lb-how summary::-webkit-details-marker{display:none}
.lb-how summary::after{content:"+";font-size:22px;color:#ffd76a}
.lb-how[open] summary::after{content:"–"}
.lb-how summary:focus-visible{outline:3px solid #fff;outline-offset:2px;border-radius:8px}
.lb .lb-how ul{display:grid;gap:9px;max-width:72ch;margin:4px 0 0;padding:0;list-style:none}
.lb-how li{position:relative;padding-left:22px;font-size:15px;line-height:1.5;color:#e6daf3}
.lb-how li::before{content:"";position:absolute;left:2px;top:.5em;width:9px;height:9px;border-radius:3px;background:#ffd76a;transform:rotate(45deg)}
.lb-how b{font-weight:600;color:#fff}
.lb .lb-how p{max-width:72ch;margin:14px 0 0;font-size:14px;line-height:1.5;color:#cdbce4}
`;
