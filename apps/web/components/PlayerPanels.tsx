"use client";

// Parts shared by the dashboard and the public player page (CF-114): progress
// to the next level, the stats of a card, and the list of hands.
import Link from "next/link";
import { useEffect, useState } from "react";
import { walletNames, whoIs, type ApiCard, type ApiPlayer, type Who } from "@/lib/api";
import { cardArt } from "@/lib/cards";
import { short, sol } from "@/lib/format";
import { metaFor } from "@/lib/lobby";
import { count, percent, playerPath, plural } from "@/lib/rank";
import type { RankCardData } from "./RankCard";
import { Sol } from "./Sol";

export const cardData = (c: ApiCard): RankCardData => ({ wallet: c.wallet, rank: c.rank, points: c.points, level: c.level, hands: c.countedHands, winRate: c.winRate, bestHand: c.bestHand });

/** "38 points to Captain", and how far a player is from a rank. */
export function LevelProgress({ card }: { card: ApiCard }) {
  const next = card.nextLevel;
  const share = next ? (card.points - card.levelAt) / (next.at - card.levelAt) : 1;
  return (
    <div className="pp-level">
      <p><b>{next ? `${plural(next.pointsNeeded, "point")} to ${next.name}` : "Top level reached"}</b><span>{next ? `${count(card.points)} / ${count(next.at)}` : plural(card.points, "point")}</span></p>
      <div className="pp-bar" role="progressbar" aria-label={next ? `Progress to ${next.name}` : "Level progress"} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(share * 100)}><i style={{ width: `${Math.max(share * 100, 3)}%` }} /></div>
      {!card.person ? <small>This wallet belongs to an AI agent or a house bot, so it isn&apos;t ranked.</small>
        : card.rank ? <small>Ranked #{count(card.rank)} of {plural(card.rankedPlayers, "player")}</small>
        : <small>Play one hand against a person to get a rank</small>}
    </div>
  );
}

function CardArt({ ids, names }: { ids: number[]; names?: string[] }) {
  return <span className="pp-cards">{ids.map((id, i) => <img key={id} src={cardArt(id)} alt={names?.[i] ?? ""} width={300} height={440} />)}</span>;
}

/** Everything here comes from all verified hands, also those that don't count for rank. */
export function PlayerStats({ card, net }: { card: ApiCard | null | undefined; net?: bigint | null }) {
  if (!card) return <p className="pp-note">{card === undefined ? "Loading…" : "Player stats can't be reached right now."}</p>;
  const b = card.bestHand, p = card.biggestPot, f = card.bestBluff;
  const verify = (h: { table: string; hand: string }) => `/verify/${h.table}/${h.hand}`;
  return (
    <>
      <dl className="pp-stats" style={{ "--n": net === undefined ? 3 : 4 } as React.CSSProperties}>
        <div><dt>Win rate</dt><dd>{card.verifiedHands ? percent(card.verifiedWins / card.verifiedHands) : "–"}</dd><dd className="pp-sub">{count(card.verifiedWins)} won of {plural(card.verifiedHands, "verified hand")}</dd></div>
        <div><dt>Winning streak</dt><dd>{count(card.streak)}</dd><dd className="pp-sub">{card.streak ? "in a row, right now" : "the next win starts one"}</dd></div>
        {net !== undefined && <div><dt>Net result, test tokens</dt><dd className={!net ? "" : net > 0n ? "is-up" : "is-down"}>{net === null ? "–" : <>{net > 0n ? "+" : ""}<Sol /> {sol(net)}</>}</dd><dd className="pp-sub">never affects your rank</dd></div>}
        <div><dt>Favourite style</dt><dd>{card.style ? (card.style === "blind" ? "Blind" : "Seen") : "–"}</dd><dd className="pp-sub">{card.style === "blind" ? "bets before looking" : card.style === "seen" ? "looks, then bets" : "no bets yet"}</dd></div>
      </dl>
      <ul className="pp-famous">
        {[
          { name: "Best hand", h: b, text: b?.handRank, sub: b && `Hand #${b.hand}`, ids: b?.cardIds, names: b?.cards },
          { name: "Biggest pot", h: p, text: p && `${count(p.potBoots)} boots`, sub: p && `Won with ${p.handRank?.toLowerCase()}`, ids: p?.cardIds, names: p?.cards },
          { name: "Best bluff", h: f, text: f && `Beat ${f.beatRank.toLowerCase()}`, sub: f && `Holding ${f.handRank?.toLowerCase()}`, ids: f?.cardIds, names: f?.cards },
        ].map((x) => (
          <li key={x.name}>
            {x.h ? (
              <Link href={verify(x.h)} aria-label={`${x.name}: ${x.text}. Verify this hand`}>
                <CardArt ids={x.ids!} names={x.names} /><span><small>{x.name}</small><b>{x.text}</b><em>{x.sub}</em></span>
              </Link>
            ) : <div><span className="pp-blank" aria-hidden /><span><small>{x.name}</small><b>None yet</b></span></div>}
          </li>
        ))}
      </ul>
    </>
  );
}

const PER_PAGE = 8;
type Filter = "all" | "won" | "lost";
/** Finished hands with cards, result, opponents and Verify. */
export function HandList({ hands, self }: { hands: ApiPlayer["recent"]; self: string }) {
  const [filter, setFilter] = useState<Filter>("all");
  const [page, setPage] = useState(0);
  const [names, setNames] = useState<Map<string, Who>>(new Map());
  useEffect(() => { walletNames().then(setNames); }, []);
  const list = hands.filter((h) => filter === "all" || h.won === (filter === "won"));
  const pages = Math.max(1, Math.ceil(list.length / PER_PAGE)), at = Math.min(page, pages - 1);
  return (
    <>
      <div className="pp-filter" role="group" aria-label="Show hands">
        {(["all", "won", "lost"] as const).map((f) => <button key={f} type="button" aria-pressed={filter === f} onClick={() => { setFilter(f); setPage(0); }}>{f === "all" ? "All" : f === "won" ? "Won" : "Lost"}</button>)}
      </div>
      {!list.length && <p className="pp-note">No {filter} hands in the latest {hands.length}.</p>}
      <ul className="pp-hands" data-testid="hand-list">
        {list.slice(at * PER_PAGE, (at + 1) * PER_PAGE).map((h) => {
          const n = BigInt(h.net);
          return (
            <li key={`${h.table}-${h.handNo}`}>
              <CardArt ids={h.cards} />
              <div className="pp-what">
                <b><i className={h.won ? "is-won" : "is-lost"}>{h.won ? "Won" : "Lost"}</i> {metaFor(h.table).name} #{h.handNo}</b>
                <small>
                  {!!h.others?.length && <>vs {h.others.map((w, i) => { const who = whoIs(names, w); return <span key={`${w}${i}`}>{i > 0 && ", "}{who.kind === "human" ? (w === self ? "yourself" : <Link href={playerPath(w)}>{short(w)}</Link>) : who.name}</span>; })}</>}
                </small>
              </div>
              <div className="pp-end">
                <strong className={!n ? "" : n > 0n ? "is-up" : "is-down"}>{n > 0n ? "+" : ""}<Sol /> {sol(n)}</strong>
                {!h.verified && <small className="is-down">not verified</small>}
              </div>
              <Link href={`/verify/${h.table}/${h.handNo}`} className="pp-verify" aria-label={`Verify hand ${h.handNo}`}>Verify</Link>
            </li>
          );
        })}
      </ul>
      {pages > 1 && <Pager page={at} pages={pages} setPage={setPage} what="hands" />}
    </>
  );
}

export function Pager({ page, pages, setPage, what }: { page: number; pages: number; setPage: (p: number) => void; what: string }) {
  return (
    <div className="pp-pager">
      <button type="button" aria-label={`Previous ${what}`} disabled={page === 0} onClick={() => setPage(page - 1)}>‹</button>
      <span>Page {page + 1} of {pages}</span>
      <button type="button" aria-label={`Next ${what}`} disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>›</button>
    </div>
  );
}

export const PANEL_CSS = `
.pp-panel{container-type:inline-size;padding:20px;border-radius:26px;background:rgba(36,12,66,.72);box-shadow:inset 0 1px 0 rgba(255,255,255,.09),0 14px 34px rgba(5,0,18,.35)}
.pp-panel > header{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;gap:4px 14px;margin-bottom:14px}
.pp-panel h2{margin:0;font-size:22px;font-weight:600;line-height:1.2}
.pp-panel header small,.pp-panel header a{font-size:13.5px;color:#e0d2f0}
.pp-panel header a{color:#ffd24d;font-weight:600}
.pp-panel header a:hover{text-decoration:underline}
.pp-note{margin:0;font-size:15px;line-height:1.5;color:#d9c9ea}
.pp-note a{color:#ffd24d;font-weight:600}
.is-up{color:#5cf09a}
.is-down{color:#ff97a4}
.pp-level{width:100%;font-family:var(--font-outfit),system-ui,sans-serif}
.pp-level p{display:flex;align-items:baseline;justify-content:space-between;gap:10px;margin:0 0 8px;font-size:13px;color:#e0d2f0;font-variant-numeric:tabular-nums}
.pp-level p b{font-size:17px;font-weight:600;color:#fff}
.pp-level small{display:block;margin-top:8px;font-size:13.5px;line-height:1.4;color:#e0d2f0}
.pp-bar{height:16px;padding:3px;border-radius:99px;background:#14041f;box-shadow:inset 0 1px 3px rgba(0,0,0,.7),0 0 0 1px rgba(255,255,255,.1)}
.pp-bar i{display:block;height:100%;min-width:10px;border-radius:99px;background:linear-gradient(180deg,#ffe98a,#ffb81f 50%,#f08a00);box-shadow:inset 0 1px 0 rgba(255,255,255,.6)}
.pp-cards{display:flex;flex:none}
.pp-cards img{width:36px;height:auto;border-radius:4px;filter:drop-shadow(0 2px 3px rgba(0,0,0,.5))}
.pp-cards img + img{margin-left:-12px}
.pp-stats{display:grid;grid-template-columns:repeat(var(--n),1fr);gap:16px 0;margin:0 0 18px}
.pp-stats > div{padding:0 14px}
.pp-stats > div + div{border-left:1px solid rgba(255,255,255,.13)}
.pp-stats > div:first-child{padding-left:0}
.pp-stats dt{font-size:13.5px;color:#e0d2f0}
.pp-stats dd{margin:2px 0 0;font-size:27px;font-weight:600;line-height:1.15;white-space:nowrap;font-variant-numeric:tabular-nums}
.pp-stats .pp-sub{font-size:12.5px;font-weight:400;line-height:1.35;white-space:normal;color:#bda9d6}
.pp-famous{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}
.pp-famous :is(a,div){display:flex;align-items:center;gap:12px;height:100%;min-height:76px;padding:10px 12px;border-radius:16px;background:rgba(255,255,255,.06);color:#fff;transition:background .2s}
.pp-famous a:hover{background:rgba(255,255,255,.12)}
.pp-famous a > span:last-child,.pp-famous div > span:last-child{display:grid;min-width:0}
.pp-famous small{font-size:12.5px;color:#e0d2f0}
.pp-famous b{font-size:15.5px;font-weight:600;line-height:1.25}
.pp-famous em{font-size:12.5px;font-style:normal;color:#bda9d6}
.pp-blank{flex:none;width:38px;height:54px;border-radius:6px;border:2px dashed rgba(255,255,255,.28)}
.pp-filter{display:inline-flex;gap:4px;margin-bottom:12px;padding:4px;border-radius:14px;background:#14041f}
.pp-filter button{min-height:38px;padding:0 18px;border:0;border-radius:11px;background:none;color:#d9c9ea;font:600 14px var(--font-outfit),sans-serif;cursor:pointer}
.pp-filter button[aria-pressed=true]{background:#ffc61a;color:#1c0620}
.pp-hands{display:grid;gap:6px}
.pp-hands li{display:grid;grid-template-columns:auto minmax(0,1fr) auto auto;align-items:center;gap:14px;min-height:66px;padding:6px 10px;border-radius:16px;background:rgba(255,255,255,.05)}
.pp-what b{display:block;font-size:15px;font-weight:600}
.pp-what i{font-style:normal}
.pp-what .is-won{color:#ffc61a}
.pp-what .is-lost{color:#ff97a4}
.pp-what small{display:block;overflow:hidden;text-overflow:ellipsis;font-size:13px;line-height:1.45;color:#e0d2f0}
.pp-what small a{display:inline-block;color:#e9ddf7;text-decoration:underline;text-decoration-color:rgba(255,255,255,.35);text-underline-offset:3px}
.pp-end{display:grid;justify-items:end;font-variant-numeric:tabular-nums}
.pp-end strong{font-size:15px;font-weight:600;white-space:nowrap}
.pp-end small{font-size:12px}
.pp-verify{display:inline-flex;align-items:center;min-height:40px;padding:0 15px;border-radius:12px;border:1px solid rgba(255,210,77,.5);color:#ffd24d;font-size:13.5px;font-weight:600}
.pp-verify:hover{background:rgba(255,210,77,.14)}
.pp-pager{display:flex;align-items:center;justify-content:center;gap:16px;margin-top:14px;font-size:14px;color:#d9c9ea}
.pp-pager button{width:44px;height:44px;border-radius:14px;border:0;background:rgba(255,255,255,.1);color:#fff;font:600 22px/1 var(--font-outfit),sans-serif;cursor:pointer}
.pp-pager button:hover:not(:disabled){background:rgba(255,255,255,.2)}
.pp-pager button:disabled{opacity:.35;cursor:default}
:is(.pp-panel,.pp-pager,.pp-filter) :is(a,button):focus-visible{outline:3px solid #ffc61a;outline-offset:2px}
@container (max-width:640px){
  .pp-stats{grid-template-columns:1fr 1fr}
  .pp-stats > div:nth-child(odd){padding-left:0;border-left:0}
  .pp-famous{grid-template-columns:1fr}
}
@container (max-width:520px){
  .pp-hands li{grid-template-columns:auto minmax(0,1fr) auto;gap:6px 12px;padding:10px}
  .pp-hands .pp-cards{grid-row:1/3}
  .pp-what{grid-column:2/4}
  .pp-end{grid-column:2;justify-items:start}
  .pp-stats dd{font-size:23px}
}
`;
