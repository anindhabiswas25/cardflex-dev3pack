"use client";

// Parts shared by the dashboard and the public player page (CF-114): progress
// to the next level, the stats of a card, and the list of hands.
import Link from "next/link";
import { useEffect, useState } from "react";
import { walletNames, whoIs, type ApiCard, type ApiPlayer, type Who } from "@/lib/api";
import { cardArt } from "@/lib/cards";
import { sol } from "@/lib/format";
import { metaFor } from "@/lib/lobby";
import { count, percent, periodText, plural } from "@/lib/rank";
import { PlayerName } from "./PlayerName";
import { Moved } from "./RankCard";
import { Sol } from "./Sol";

/** "38 points to Captain", then the place this month and what it takes to climb. */
export function LevelProgress({ card }: { card: ApiCard }) {
  const next = card.nextLevel, m = card.month;
  const share = next ? (card.points - card.levelAt) / (next.at - card.levelAt) : 1;
  return (
    <div className="pp-level">
      <p><b>{next ? `${plural(next.pointsNeeded, "point")} to ${next.name}` : "Top level reached"}</b></p>
      <div className="pp-bar" role="progressbar" aria-label={next ? `Progress to ${next.name}` : "Level progress"} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(share * 100)}><i style={{ width: `${Math.max(share * 100, 3)}%` }} /></div>
      {!card.person ? <small>This wallet belongs to an AI agent or a house bot, so it isn&apos;t ranked.</small>
        : card.rank ? (
          <ul className="pp-place">
            {m.rank ? <li><b>#{count(m.rank)}</b> {periodText("month")}{!!m.moved && <span title="Places in the last 7 days"><Moved by={m.moved} /></span>}</li> : <li>Play a hand to rank this month</li>}
            {m.next ? <li><b>{plural(m.next.points, "point")}</b> to pass #{count(m.next.rank)}</li> : m.rank === 1 && <li>Top of the board</li>}
          </ul>
        )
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
        <div><dt>Win rate</dt><dd>{card.verifiedHands ? percent(card.verifiedWins / card.verifiedHands) : "–"}</dd></div>
        <div><dt>Winning streak</dt><dd>{count(card.streak)}</dd></div>
        {net !== undefined && <div><dt>Net result</dt><dd className={!net ? "" : net > 0n ? "is-up" : "is-down"}>{net === null ? "–" : <>{net > 0n ? "+" : ""}<Sol /> {sol(net)}</>}</dd></div>}
        <div><dt>Favourite style</dt><dd>{card.style ? (card.style === "blind" ? "Blind" : "Seen") : "–"}</dd></div>
      </dl>
      <ul className="pp-famous">
        {[
          { name: "Best hand", h: b, text: b?.handRank, ids: b?.cardIds, names: b?.cards },
          { name: "Biggest pot", h: p, text: p && `${count(p.potBoots)} boots`, ids: p?.cardIds, names: p?.cards },
          { name: "Best bluff", h: f, text: f && `Beat ${f.beatRank.toLowerCase()}`, ids: f?.cardIds, names: f?.cards },
        ].map((x) => (
          <li key={x.name}>
            {x.h ? (
              <Link href={verify(x.h)} aria-label={`${x.name}: ${x.text}. Verify this hand`}>
                <CardArt ids={x.ids!} names={x.names} /><span><small>{x.name}</small><b>{x.text}</b></span>
              </Link>
            ) : <div><span className="pp-blank" aria-hidden /><span><small>{x.name}</small><b>None yet</b></span></div>}
          </li>
        ))}
      </ul>
    </>
  );
}

/** Rows per page of the hand list and the leaderboard: short, and always the same height. */
export const ROWS = 3;
type Filter = "all" | "won" | "lost";
/** Finished hands with cards, result, opponents and Verify, under their own title. */
export function HandList({ hands, self, title, rows = ROWS, slots = false, empty = "No verified hands yet." }: { hands: ApiPlayer["recent"]; self: string; title: string; rows?: number; /** Always the same size: empty slots for missing hands. */ slots?: boolean; /** Shown when there are no hands at all. */ empty?: React.ReactNode }) {
  const [filter, setFilter] = useState<Filter>("all");
  const [page, setPage] = useState(0);
  const [names, setNames] = useState<Map<string, Who>>(new Map());
  useEffect(() => { walletNames().then(setNames); }, []);
  const list = hands.filter((h) => filter === "all" || h.won === (filter === "won"));
  const pages = Math.max(1, Math.ceil(list.length / rows)), at = Math.min(page, pages - 1);
  const none = !hands.length ? empty : `No ${filter} hands in the latest ${hands.length}.`;
  return (
    <>
      <header><h2>{title}</h2><div className="pp-filter" role="group" aria-label="Show hands">
        {(["all", "won", "lost"] as const).map((f) => <button key={f} type="button" aria-pressed={filter === f} onClick={() => { setFilter(f); setPage(0); }}>{f === "all" ? "All" : f === "won" ? "Won" : "Lost"}</button>)}
      </div></header>
      {!list.length && !slots && <p className="pp-note">{none}</p>}
      <ul className={`pp-hands ${hands.length > rows ? "is-fixed" : ""}`} style={{ "--rows": rows } as React.CSSProperties} data-testid="hand-list">
        {list.slice(at * rows, (at + 1) * rows).map((h) => {
          const n = BigInt(h.net);
          return (
            <li key={`${h.table}-${h.handNo}`}>
              <CardArt ids={h.cards} />
              <div className="pp-what">
                <b><i className={h.won ? "is-won" : "is-lost"}>{h.won ? "Won" : "Lost"}</i> <span className="pp-at">{metaFor(h.table).name} </span>#{h.handNo}</b>
                <small>
                  {!!h.others?.length && <Versus who={h.others} names={names} self={self} />}
                </small>
              </div>
              <div className="pp-end">
                <strong className={!n ? "" : n > 0n ? "is-up" : "is-down"}>{n > 0n ? "+" : ""}<Sol /> {sol(n)}</strong>
                {!h.verified && <small className="is-down">not verified</small>}
              </div>
              <Link href={`/verify/${h.table}/${h.handNo}`} className="pp-verify" aria-label={`Verify hand ${h.handNo}`}><span>Verify</span><i aria-hidden>✓</i></Link>
            </li>
          );
        })}
        {slots && Array.from({ length: rows - list.slice(at * rows, (at + 1) * rows).length }, (_, i) => <li key={i} className="pp-slot" aria-hidden={!!list.length || i > 0}>{!list.length && !i && <span className="pp-note">{none}</span>}</li>)}
      </ul>
      {(pages > 1 || slots) && <Pager page={at} pages={pages} setPage={setPage} what="hands" />}
    </>
  );
}

/** "vs Lucky_Ace +2": the first opponent; the hand's page has everyone. */
function Versus({ who, names, self }: { who: string[]; names: Map<string, Who>; self: string }) {
  const first = whoIs(names, who[0]);
  return <>vs {first.kind === "human" ? (who[0] === self ? "yourself" : <PlayerName wallet={who[0]} />) : first.name}{who.length > 1 && <span aria-label={`and ${who.length - 1} more`}> +{who.length - 1}</span>}</>;
}

export function Pager({ page, pages, setPage, what }: { page: number; pages: number; setPage: (p: number) => void; what: string }) {
  return (
    <div className="pp-pager">
      <button type="button" aria-label={`Previous ${what}`} disabled={page === 0} onClick={() => setPage(page - 1)}>‹</button>
      <span aria-label={`Page ${page + 1} of ${pages}`}>{page + 1} / {pages}</span>
      <button type="button" aria-label={`Next ${what}`} disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>›</button>
    </div>
  );
}

export const PANEL_CSS = `
.pp-panel{container-type:inline-size;padding:20px;border-radius:30px;border:1px solid rgba(255,255,255,.08);background:linear-gradient(160deg,rgba(255,255,255,.055),rgba(255,255,255,.012))}
.pp-panel > header{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:4px 14px;margin-bottom:14px}
.pp-panel h2{margin:0;font-size:21px;font-weight:600;line-height:1.2;letter-spacing:-.2px}
.pp-panel header small,.pp-panel header a{font-size:13.5px;color:#e0d2f0}
.pp-panel header a{color:#ffd76a;font-weight:600}
.pp-panel header a:hover{text-decoration:underline}
.pp-note{margin:0;font-size:15px;line-height:1.5;color:#d9c9ea}
.pp-note a{color:#ffd76a;font-weight:600}
.is-up{color:#5cf09a}
.is-down{color:#ff97a4}
.pp-level{width:100%;font-family:var(--font-outfit),system-ui,sans-serif}
.pp-level p{display:flex;align-items:baseline;justify-content:space-between;gap:10px;margin:0 0 8px;font-size:13px;color:#e0d2f0;font-variant-numeric:tabular-nums}
.pp-level p b{font-size:17px;font-weight:600;color:#fff}
.pp-level .pp-place{display:grid;gap:3px;margin:10px 0 0;padding:0;list-style:none;font-size:14.5px;line-height:1.4;color:#e0d2f0}
.pp-place b{font-weight:600;color:#fff}
.pp-place span{white-space:nowrap}
.pp-level small{display:block;margin-top:8px;font-size:13.5px;line-height:1.4;color:#e0d2f0}
.pp-bar{height:12px;padding:2px;border-radius:99px;background:rgba(6,2,16,.55);box-shadow:inset 0 1px 3px rgba(0,0,0,.7),0 0 0 1px rgba(255,255,255,.1)}
.pp-bar i{display:block;height:100%;min-width:10px;border-radius:99px;background:linear-gradient(180deg,#ffe98a,#ffb81f 50%,#f08a00);box-shadow:inset 0 1px 0 rgba(255,255,255,.6)}
.pp-cards{display:flex;flex:none}
.pp-cards img{width:32px;height:auto;border-radius:4px;filter:drop-shadow(0 2px 3px rgba(0,0,0,.5))}
.pp-cards img + img{margin-left:-12px}
.pp-stats{display:grid;grid-template-columns:repeat(var(--n),1fr);gap:14px 0;margin:0 0 16px}
.pp-stats > div{padding:0 14px}
.pp-stats > div + div{border-left:1px solid rgba(255,255,255,.13)}
.pp-stats > div:first-child{padding-left:0}
.pp-stats dt{font-size:13.5px;color:#e0d2f0}
.pp-stats dd{margin:2px 0 0;font-size:24px;font-weight:600;line-height:1.15;white-space:nowrap;font-variant-numeric:tabular-nums}
.pp-famous{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}
.pp-famous :is(a,div){display:flex;align-items:center;gap:12px;height:100%;min-height:66px;padding:6px 12px;border-radius:18px;border:1px solid rgba(255,255,255,.06);background:rgba(255,255,255,.025);color:#fff;transition:background .2s,border-color .2s}
.pp-famous a:hover{border-color:rgba(255,214,102,.4)}
.pp-famous a > span:last-child,.pp-famous div > span:last-child{display:grid;min-width:0}
.pp-famous small{font-size:12.5px;color:#e0d2f0}
.pp-famous b{font-size:15.5px;font-weight:600;line-height:1.25}
.pp-blank{flex:none;width:38px;height:54px;border-radius:6px;border:2px dashed rgba(255,255,255,.28)}
.pp-filter{display:inline-flex;gap:2px;padding:3px;border-radius:99px;border:1px solid rgba(255,255,255,.08);background:rgba(6,2,16,.55)}
.pp-filter button{min-height:38px;padding:0 15px;white-space:nowrap;border:0;border-radius:99px;background:none;color:#d9c9ea;font:600 14px var(--font-outfit),sans-serif;cursor:pointer}
.pp-filter button[aria-pressed=true]{background:#ffe800;color:#140f11}
.pp-hands{--row:62px;display:grid;grid-auto-rows:minmax(var(--row),auto);align-content:start;gap:6px}
.pp-hands.is-fixed{min-height:calc(var(--rows) * (var(--row) + 6px) - 6px)}
.pp-hands li{display:grid;grid-template-columns:auto minmax(0,1fr) auto auto;align-items:center;gap:14px;padding:3px 10px;border-radius:18px;border:1px solid rgba(255,255,255,.06);background:rgba(255,255,255,.025)}
.pp-hands .pp-slot{display:flex;align-items:center;justify-content:center;border:1px dashed rgba(255,255,255,.17);background:rgba(6,2,16,.18);font-size:15px;color:#d9c9ea}
.pp-what b{display:block;font-size:15px;font-weight:600}
.pp-what i{font-style:normal}
.pp-what .is-won{color:#ffd76a}
.pp-what .is-lost{color:#ff97a4}
.pp-what small{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px;line-height:1.45;color:#e0d2f0}
.pp-what small a{color:#e9ddf7;text-decoration:underline;text-decoration-color:rgba(255,255,255,.35);text-underline-offset:3px}
.pp-end{display:grid;justify-items:end;font-variant-numeric:tabular-nums}
.pp-end strong{font-size:15px;font-weight:600;white-space:nowrap}
.pp-end small{font-size:12px}
.pp-verify{display:inline-flex;align-items:center;min-height:40px;padding:0 16px;border-radius:99px;border:1px solid rgba(255,214,102,.35);color:#ffd76a;font-size:13.5px;font-weight:600}
.pp-verify i{display:none;font-style:normal;font-size:16px}
.pp-verify:hover{background:rgba(255,210,77,.14)}
.pp-pager{display:flex;align-items:center;justify-content:center;gap:16px;margin-top:14px;font-size:14px;color:#d9c9ea}
.pp-pager button{width:44px;height:44px;border-radius:50%;border:1px solid rgba(255,255,255,.18);background:rgba(255,255,255,.06);color:#fff;font:600 22px/1 var(--font-outfit),sans-serif;cursor:pointer}
.pp-pager button:hover:not(:disabled){background:rgba(255,255,255,.2)}
.pp-pager button:disabled{opacity:.35;cursor:default}
:is(.pp-panel,.pp-pager,.pp-filter) :is(a,button):focus-visible{outline:3px solid #ffc61a;outline-offset:2px}
@container (max-width:640px){
  .pp-stats{grid-template-columns:1fr 1fr}
  .pp-stats > div:nth-child(odd){padding-left:0;border-left:0}
  .pp-famous{gap:8px}
  .pp-famous :is(a,div){flex-direction:column;justify-content:center;gap:6px;padding:10px 4px;text-align:center}
  .pp-famous b{font-size:14px}
}
@container (max-width:520px){
  .pp-filter button{padding:0 11px;font-size:13px}
  .pp-hands{--row:62px}
  .pp-hands li{gap:10px;padding:3px 8px}
  .pp-hands .pp-cards img{width:26px}
  .pp-hands .pp-cards img + img{margin-left:-11px}
  .pp-what b{font-size:14px}
  .pp-what .pp-at{display:none}
  .pp-verify{justify-content:center;width:40px;padding:0}
  .pp-verify span{display:none}
  .pp-verify i{display:block}
  .pp-what b{white-space:nowrap}
  .pp-what small{font-size:12.5px}
  .pp-end strong{font-size:14px}
  .pp-stats dd{font-size:22px}
}
`;
