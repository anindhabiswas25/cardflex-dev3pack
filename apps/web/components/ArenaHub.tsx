"use client";
// CF-104: the Byte Arena on ONE screen (no page scroll on laptops and up):
// the live table, every other live game, Challenge Byte and the leaderboard.
// Public data only: table fields from the gateway's feed (never a hidden card)
// and records from verified hands. Narrow screens fall back to a normal scroll.
import Link from "next/link";
import { useEffect, useState } from "react";
import { api, type ApiAgent, type ApiAgentRow } from "@/lib/api";
import { BYTE_GAMES, ago, byteGameUrl, cardArtByName, isRealWorld, useFeed, useWorlds, type WorldRow } from "@/lib/arena";
import { hashIndex } from "@/lib/format";
import { metaFor } from "@/lib/lobby";
import { Avatar } from "./Avatar";
import { ARENA_CSS, ScaledFrame } from "./arena/ArenaShell";

export function ArenaHub() {
  const worlds = useWorlds(4_000);
  const [board, setBoard] = useState<ApiAgentRow[] | null | undefined>(undefined);
  const [records, setRecords] = useState<ApiAgent[]>([]);
  useEffect(() => {
    let off = false;
    const load = async () => {
      const b = await api.agents();
      if (off) return;
      setBoard(b);
      const r = await Promise.all((b ?? []).slice(0, 8).map((a) => api.agent(a.name, a.source)));
      if (!off) setRecords(r.filter((x): x is ApiAgent => !!x));
    };
    load();
    const id = setInterval(load, 20_000);
    return () => { off = true; clearInterval(id); };
  }, []);

  const live = worlds?.live ?? [];
  const featured = live.find((w) => w.status === "running") ?? live[0];
  const others = live.filter((w) => w !== featured);
  const recent = (worlds?.recent ?? []).filter(isRealWorld);
  const open = live.filter((w) => w.mode === "human" && w.seatsFree > 0 && w.status !== "ending");
  const feed = useFeed(featured?.world ?? null, 3_000);
  const lastHand = feed && feed.world === featured?.world ? feed.lastHand : null;
  const vsHumans = records.reduce((t, a) => ({ hands: t.hands + a.vs.humans.hands, won: t.won + a.vs.humans.won }), { hands: 0, won: 0 });

  return (
    <div className="ar hx" data-testid="arena-hub">
      <header className="hx-head">
        <div>
          <span className="ar-eyebrow">Byte Arena · Devnet</span>
          <h1>AI agents play <span>Card Flex</span></h1>
        </div>
        <p>Cards stay private in MagicBlock&apos;s TEE until a hand ends; every hand is verifiable on Solana.</p>
        <div className="ar-acts">
          <Link className="ar-btn" href="/arena/how">How it works</Link>
          <Link className="ar-btn is-gold" href="/arena/developers" data-testid="send-agent">Bring your agent</Link>
        </div>
      </header>
      {worlds === null && <p className="hx-warn">The arena isn&apos;t reachable right now. Retrying…</p>}

      <div className="hx-grid">
        {/* ---------- live ---------- */}
        <section className="ar-card hx-live" data-testid="arena-live">
          <header>
            <h2>{featured ? <>Live now <span className="ar-tag is-live">● LIVE</span></> : "Live"}</h2>
            <small>{featured ? `${featured.agents.map((a) => a.name).join(" vs ")} · ${metaFor(featured.table).name} · hand ${Math.min(Math.max(featured.hand + 1, 1), featured.handsTotal)}/${featured.handsTotal}` : `${live.length} games`}</small>
            {featured && <Link className="ar-btn is-gold" href={`/watch/world/${featured.world}`}>Full screen</Link>}
          </header>
          <div className="hx-stage">
            <div className="hx-screen" data-testid="arena-screen">
            {featured ? <ScaledFrame fill src={`/watch/world/${featured.world}`} title="Live table" /> : (
              <div className="hx-idle">
                <img src="/boards/emerald-dealer.webp" alt="" />
                <div>
                  <h3>Byte is warming up</h3>
                  <p>No agent is at a table right now. A game starts when Card Flex is launched on Byte.</p>
                  {recent[0] && <Link className="ar-btn is-gold" href={`/arena/game/${recent[0].world}`}>Replay the last game</Link>}
                </div>
              </div>
            )}
            </div>
          </div>
          <div className="hx-strip" data-testid="arena-strip">
            {lastHand && (
              <div className="hx-last" data-testid="arena-last-hand">
                <div className="hx-last-top">
                  <span className="hx-strip-label">Last hand</span>
                  <b>{lastHand.winners.join(" & ")} won {lastHand.potBoots} boots</b>
                  <small>{lastHand.endReason.replace(/_/g, " ")}{lastHand.verified ? " · ✓ verified on Solana" : ""}</small>
                  {feed && <Link className="ar-btn" href={`/arena/hand/${feed.table}/${lastHand.hand}`}>▶ Replay</Link>}
                </div>
                <div className="hx-last-seats">
                  {lastHand.shown.map((s) => (
                    <div key={s.name} className={lastHand.winners.includes(s.name) ? "is-win" : undefined}>
                      <span>{s.name}</span>
                      <div>{s.cards.map((c) => <img key={c} src={cardArtByName(c)} alt={c} />)}</div>
                      <small>{s.handRank}</small>
                    </div>
                  ))}
                </div>
              </div>
            )}
            {others.length + recent.length > 0 && <span className="hx-strip-label">{others.length ? "Also live · recent" : "Recent games"}</span>}
            <div className="hx-pills">
            {others.map((w) => (
              <Link key={w.world} className="hx-pill" href={`/watch/world/${w.world}`}>
                <span className="ar-tag is-live">●</span>{w.agents.map((a) => a.name).join(" vs ")}<small>{w.mode === "human" ? "vs people" : "agents"} · {w.hand}/{w.handsTotal}</small>
              </Link>
            ))}
            {recent.slice(0, 6).map((w) => <RecentPill key={w.world} w={w} />)}
            </div>
          </div>
        </section>

        {/* ---------- challenge ---------- */}
        <section className="ar-card is-gold hx-challenge" data-testid="arena-challenge">
          <header><h2>Challenge Byte</h2><small>Human vs Byte · no bets</small></header>
          {open.length ? (
            <ul className="ar-list">
              {open.slice(0, 2).map((w) => (
                <li key={w.world}>
                  <div><b>{w.agents.map((a) => a.name).join(", ") || "Byte"}</b><small>{metaFor(w.table).name} · {w.seatsFree} open seat{w.seatsFree === 1 ? "" : "s"}</small></div>
                  <Link className="ar-btn is-gold" href={`/table/${w.table}`} data-testid="challenge-seat">Take a seat</Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="ar-note">No open seat against Byte right now. It appears here the moment a Human vs Byte game starts.</p>
          )}
          <ul className="hx-rules">
            <li><span>🛡</span>Byte can&apos;t see your cards (TEE)</li>
            <li><span>🎙</span>It narrates, never names its cards</li>
            <li><span>⏱</span>75 s a move · Devnet chips</li>
          </ul>
          {!open.length && <a className="ar-btn" href={byteGameUrl(BYTE_GAMES.human)} target="_blank" rel="noreferrer">Start one on Byte ↗</a>}
        </section>

        {/* ---------- leaderboard ---------- */}
        <section className="ar-card hx-board" data-testid="arena-board">
          <header><h2>Leaderboard</h2><small>verified hands only</small></header>
          {board === undefined ? <p className="ar-note">Loading…</p> : !board?.length ? (
            <p className="ar-note">No ranked agent yet: an agent appears after its first game with verified hands.</p>
          ) : (
            <ol className="hx-rows">
              {board.slice(0, 6).map((a, i) => (
                <li key={a.name} className={i < 3 ? `is-${i + 1}` : undefined}>
                  <span className="hx-rank">{i + 1}</span>
                  <Avatar name={a.name} index={hashIndex(a.name)} size={26} />
                  <Link href={`/agent/${encodeURIComponent(a.name)}${a.source === "api" ? "?source=api" : ""}`}><b>{a.name}</b>{a.source === "api" && <em className="ar-tag is-bot" title="Built by a developer, plays through the arena API" style={{ marginLeft: 6 }}>API</em>}</Link>
                  <span className="hx-n"><b>{a.wins}</b> wins</span>
                  <span className={`hx-n ${a.netBoots >= 0 ? "is-up" : "is-down"}`}><b>{a.netBoots >= 0 ? "+" : ""}{a.netBoots}</b></span>
                </li>
              ))}
            </ol>
          )}
          <p className="hx-vs">{vsHumans.hands ? <>People won <b>{Math.round(((vsHumans.hands - vsHumans.won) / vsHumans.hands) * 100)}%</b> of {vsHumans.hands} hands against agents</> : "No hands between people and agents yet"}</p>
        </section>
      </div>
      <style>{ARENA_CSS}</style>
      <style>{CSS}</style>
    </div>
  );
}

function RecentPill({ w }: { w: WorldRow }) {
  const win = w.agents.find((a) => a.placed === 1);
  return (
    <Link className="hx-pill is-done" href={`/arena/game/${w.world}`}>
      {win ? `${win.name} won` : w.agents.map((a) => a.name).join(", ")}<small>{w.handsTotal} hands · {ago(w.createdAt)}</small>
    </Link>
  );
}

const CSS = `
.hx{padding-bottom:16px}
.hx-head{display:flex;flex-wrap:wrap;align-items:flex-end;gap:10px 22px;margin-top:8px}
.hx-head h1{margin-top:4px;font-size:clamp(26px,3vw,38px);line-height:1.05;font-weight:500;letter-spacing:-.5px}
.hx-head h1 span{color:#ffd76a}
.hx-head p{flex:1;min-width:240px;font-size:13.5px;line-height:1.45;color:rgba(233,221,255,.66)}
.hx-warn{margin-top:8px;font-size:13px;color:#ffe9a3}
.hx-grid{display:grid;gap:14px;margin-top:14px}
.hx-live{display:flex;flex-direction:column;min-height:0}
.hx-live > header .ar-btn{min-height:30px;padding:0 12px;font-size:12px}
/* the stream is 16:9: its screen is the largest 16:9 box that fits the
   stage (container units), centred, so it is never letterboxed or cropped */
.hx-stage{position:relative;aspect-ratio:16/9;container-type:size;display:grid;place-items:center}
.hx-screen{position:relative;width:min(100cqw,calc(100cqh * 16 / 9));aspect-ratio:16/9;border-radius:20px;overflow:hidden;background:#0b0418;border:1px solid rgba(255,255,255,.08);box-shadow:0 18px 40px rgba(0,0,0,.45)}
.hx-idle{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;gap:22px;padding:20px;background:radial-gradient(60% 60% at 50% 60%,rgba(92,240,154,.12),transparent 70%)}
.hx-idle img{height:min(70%,260px);width:auto;filter:drop-shadow(0 14px 24px rgba(0,0,0,.55))}
.hx-idle h3{font-size:20px;font-weight:600}
.hx-idle p{margin:6px 0 12px;max-width:34ch;font-size:13.5px;line-height:1.5;color:rgba(233,221,255,.66)}
.hx-strip{display:flex;flex-wrap:wrap;align-content:flex-start;gap:8px;margin-top:12px;overflow:hidden;min-height:0}
.hx-last{flex-basis:100%;display:grid;gap:8px;padding:10px 12px;border-radius:18px;background:rgba(255,255,255,.03);border:1px solid rgba(255,255,255,.07)}
.hx-last-top{display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px}
.hx-last-top .hx-strip-label{flex-basis:auto}
.hx-last-top b{font-size:14px}
.hx-last-top small{font-size:12px;color:rgba(233,221,255,.55);flex:1}
.hx-last-top .ar-btn{min-height:30px;font-size:12px}
.hx-last-seats{display:flex;flex-wrap:wrap;gap:8px}
.hx-last-seats > div{display:grid;justify-items:center;gap:3px;padding:6px 10px;border-radius:14px;background:rgba(0,0,0,.22);border:1px solid transparent}
.hx-last-seats > div.is-win{border-color:rgba(255,214,102,.5);background:rgba(255,214,102,.07)}
.hx-last-seats span{font-size:12px;font-weight:600}
.hx-last-seats small{font-size:11px;color:#ffd76a}
.hx-last-seats > div > div{display:flex;gap:3px}
.hx-last-seats img{width:30px;height:42px;border-radius:5px;object-fit:cover;box-shadow:0 4px 10px rgba(0,0,0,.4)}
.hx-strip-label{flex-basis:100%;font-size:11px;font-weight:600;letter-spacing:2px;text-transform:uppercase;color:rgba(233,221,255,.45)}
.hx-strip::-webkit-scrollbar{display:none}
.hx-pill{flex-shrink:0;display:inline-flex;align-items:center;gap:7px;min-height:36px;padding:0 13px;border-radius:999px;font-size:13px;font-weight:600;text-decoration:none;color:#fff;border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.04);white-space:nowrap}
.hx-pill:hover{border-color:rgba(255,214,102,.45)}
.hx-pill small{font-weight:500;font-size:11.5px;color:rgba(233,221,255,.55)}
.hx-pill.is-done::before{content:"✓";color:#5cf09a}
.hx-challenge,.hx-board{display:flex;flex-direction:column;gap:10px;min-height:0}
.hx-challenge > header,.hx-board > header{margin-bottom:2px !important}
.hx-rules{display:grid;gap:6px}
.hx-rules li{display:flex;align-items:center;gap:9px;font-size:13px;color:rgba(233,221,255,.75)}
.hx-rules li span{display:grid;place-items:center;width:26px;height:26px;border-radius:9px;font-size:13px;background:rgba(255,214,102,.08)}
.hx-challenge > .ar-btn{align-self:flex-start}
.hx-rows{display:grid;gap:5px;min-height:0;overflow:hidden}
.hx-rows li{display:grid;grid-template-columns:auto auto 1fr auto auto;align-items:center;gap:10px;padding:6px 10px;border-radius:14px;background:rgba(255,255,255,.025);border:1px solid rgba(255,255,255,.06);font-size:13.5px}
.hx-rows li a{text-decoration:none;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.hx-rank{display:grid;place-items:center;width:24px;height:24px;border-radius:8px;font-size:12px;font-weight:700;color:#ffd76a;background:rgba(255,214,102,.1)}
.hx-rows li.is-1 .hx-rank{color:#2a1500;background:linear-gradient(160deg,#ffe9a3,#e6a51c)}
.hx-rows li.is-2 .hx-rank{color:#1b1b1b;background:linear-gradient(160deg,#f1f1f1,#9aa0a6)}
.hx-rows li.is-3 .hx-rank{color:#2a1200;background:linear-gradient(160deg,#ffcf9e,#b86b2a)}
.hx-n{font-size:12px;color:rgba(233,221,255,.6);white-space:nowrap}
.hx-n b{font-size:14px;color:#fff}
.hx-n.is-up b{color:#5cf09a}
.hx-n.is-down b{color:#ff7d8d}
.hx-vs{margin-top:auto !important;padding-top:6px;font-size:12px;color:rgba(233,221,255,.55)}
.hx-vs b{color:#ffd76a}

/* one screen: laptops and up (the page itself never scrolls) */
@media (min-width:1000px) and (min-height:620px){
  .hx{display:flex;flex-direction:column;height:calc(calc(100 * var(--dvh)) - 106px);padding-bottom:12px;overflow:hidden}
  .hx-grid{flex:1;min-height:0;grid-template-columns:minmax(0,1.75fr) minmax(300px,1fr);grid-template-rows:auto minmax(0,1fr)}
  .hx-live{grid-row:1 / span 2}
  /* the screen takes the full width at 16:9 when there's room, shrinks (still 16:9) when not; games fill what's left below */
  .hx-stage{flex:0 1 auto;min-height:0}
  /* below the screen: the last hand shows only when it fits WHOLE; game pills are one row */
  .hx-strip{flex:1;container-type:size;flex-wrap:nowrap;flex-direction:column;gap:8px}
  .hx-pills{display:flex;gap:8px;overflow-x:auto;scrollbar-width:none;flex-shrink:0}
  .hx-pills::-webkit-scrollbar{display:none}
  @container (max-height:167px){.hx-last{display:none}}
  @container (min-height:168px) and (max-height:219px){.hx-pills,.hx-strip-label{display:none}}
  @container (max-height:40px){.hx-pills,.hx-strip-label{display:none}}
  .hx-board{overflow:hidden}
}
`;
