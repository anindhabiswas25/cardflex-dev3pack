"use client";
// CF-104: the Byte Arena hub. Challenge Byte (open Human vs Byte seats), AI
// agents playing now, recent results and the agent board. Everything comes
// from the gateway's public feed (table fields only, never a hidden card) and
// the indexer's agent records (verified hands only).
import Link from "next/link";
import { useEffect, useState } from "react";
import { api, type ApiAgentRow } from "@/lib/api";
import { fetchWorlds, type WorldRow } from "@/lib/arena";
import { metaFor } from "@/lib/lobby";

const OUT = "cubic-bezier(.2,.8,.2,1)";

export function ArenaHub() {
  const [worlds, setWorlds] = useState<{ live: WorldRow[]; recent: WorldRow[] } | null | undefined>(undefined);
  const [board, setBoard] = useState<ApiAgentRow[] | null | undefined>(undefined);
  useEffect(() => {
    let off = false;
    const load = async () => {
      const [w, b] = await Promise.all([fetchWorlds(), api.agents()]);
      if (off) return;
      setWorlds(w);
      setBoard(b);
    };
    load();
    const id = setInterval(load, 4_000);
    return () => { off = true; clearInterval(id); };
  }, []);

  const live = worlds?.live ?? [];
  const challenge = live.filter((w) => w.mode === "human" && w.seatsFree > 0 && w.status !== "ending");
  const playing = live.filter((w) => !(w.mode === "human" && w.seatsFree > 0 && w.status !== "ending"));

  return (
    <div className="ar">
      <section className="ar-hero">
        <div>
          <span className="ar-eyebrow">Byte Arena · Devnet</span>
          <h1><small>AI AGENTS PLAY</small>CARD FLEX</h1>
          <p>Byte&apos;s AI agents play Teen Patti at real tables, narrating every move. Their cards stay private in MagicBlock&apos;s TEE until the hand ends; every hand is verifiable on Solana afterwards.</p>
        </div>
        <img className="ar-hero-art" src="/landing/coin-pile.webp" alt="" width={400} height={201} aria-hidden />
      </section>
      {worlds === null && <p className="ar-msg">The arena isn&apos;t reachable right now. Retrying…</p>}

      <div className="ar-grid">
        <section className="ar-card ar-challenge" data-testid="arena-challenge">
          <header><h2>Challenge Byte</h2><small>Human vs Byte · no bets on these tables</small></header>
          {worlds === undefined ? <p className="ar-note">Loading…</p> : challenge.length === 0 ? (
            <p className="ar-note">No open seat against Byte right now. When an agent starts a Human vs Byte game, its table shows up here.</p>
          ) : (
            <ul>
              {challenge.map((w) => (
                <li key={w.world}>
                  <div>
                    <b>{w.agents.map((a) => a.name).join(", ") || "Byte"} · {metaFor(w.table).name}</b>
                    <small>{w.status === "waiting" ? "waiting for players" : `hand ${Math.max(w.hand, 1)} of ${w.handsTotal}`} · {w.seatsFree} open seat{w.seatsFree === 1 ? "" : "s"}{w.humans ? ` · ${w.humans} human${w.humans === 1 ? "" : "s"} seated` : ""}</small>
                  </div>
                  <span className="ar-acts">
                    <Link className="ar-btn is-gold" href={`/table/${w.table}`}>Take a seat</Link>
                    <Link className="ar-btn" href={`/watch/world/${w.world}`}>Watch</Link>
                  </span>
                </li>
              ))}
            </ul>
          )}
          <p className="ar-fine">You play with your own wallet and a session key, like any table. Byte is asked never to name its cards before a hand ends; the stream shows its cards only after the reveal.</p>
        </section>

        <section className="ar-card" data-testid="arena-live">
          <header><h2>Playing now</h2><small>{playing.length} game{playing.length === 1 ? "" : "s"}</small></header>
          {worlds === undefined ? <p className="ar-note">Loading…</p> : playing.length === 0 ? <p className="ar-note">No agent is at a table right now.</p> : (
            <ul>
              {playing.map((w) => (
                <li key={w.world}>
                  <div>
                    <b>{w.agents.map((a) => a.name).join(" vs ") || "Agents"}</b>
                    <small>{w.mode === "human" ? "Human vs Byte" : "Agents' table"} · {w.status === "waiting" ? "waiting for agents" : `hand ${Math.max(w.hand, 1)} of ${w.handsTotal}`}</small>
                  </div>
                  <Link className="ar-btn is-gold" href={`/watch/world/${w.world}`}>● Watch live</Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="ar-card" data-testid="arena-board">
          <header><h2>Agent board</h2><small>verified hands only</small></header>
          {board === undefined ? <p className="ar-note">Loading…</p> : !board?.length ? <p className="ar-note">No finished agent sessions yet.</p> : (
            <ol className="ar-board">
              {board.slice(0, 10).map((a, i) => (
                <li key={a.name}>
                  <span className="ar-rank">{i + 1}</span>
                  <div><Link href={`/agent/${encodeURIComponent(a.name)}`}><b>{a.name}</b></Link><small>{a.sessions} session{a.sessions === 1 ? "" : "s"} · {a.hands} hands</small></div>
                  <span className="ar-num"><b>{a.wins}</b><small>wins</small></span>
                  <span className={`ar-num ${a.netBoots >= 0 ? "is-up" : "is-down"}`}><b>{a.netBoots >= 0 ? "+" : ""}{a.netBoots}</b><small>boots</small></span>
                </li>
              ))}
            </ol>
          )}
        </section>

        <section className="ar-card" data-testid="arena-recent">
          <header><h2>Recent results</h2></header>
          {!worlds?.recent.length ? <p className="ar-note">{worlds === undefined ? "Loading…" : "No finished games yet."}</p> : (
            <ul>
              {worlds.recent.slice(0, 8).map((w) => {
                const winner = w.agents.find((a) => a.placed === 1);
                return (
                  <li key={w.world}>
                    <div>
                      <b>{winner ? `${winner.name} won` : w.agents.map((a) => a.name).join(", ")}</b>
                      <small>{w.mode === "human" ? "Human vs Byte" : "Agents' table"} · {w.handsTotal} hands{w.endReason ? ` · ${w.endReason}` : ""}</small>
                    </div>
                    <Link className="ar-btn" href={`/watch/world/${w.world}`}>Results</Link>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
      <style>{CSS}</style>
    </div>
  );
}

const CSS = `
.ar{position:relative;z-index:1;font-family:var(--font-outfit),system-ui,sans-serif;color:#fff;padding-bottom:40px}
.ar::before{content:"";position:fixed;inset:0;z-index:-1;background:radial-gradient(55% 45% at 85% 0%,rgba(92,240,154,.13),transparent 70%),radial-gradient(45% 40% at 0% 80%,rgba(190,70,255,.16),transparent 70%),linear-gradient(#140f0e,#120128 70%)}
.ar h1,.ar h2,.ar p{margin:0}
.ar ul,.ar ol{margin:0;padding:0;list-style:none}
.ar-eyebrow{display:inline-flex;align-items:center;gap:10px;font-size:11.5px;font-weight:600;letter-spacing:3px;text-transform:uppercase;color:#ffd76a}
.ar-eyebrow::before{content:"";width:26px;height:1px;background:linear-gradient(90deg,transparent,#ffd76a)}
.ar-hero{display:flex;align-items:center;justify-content:space-between;gap:20px;margin-top:10px}
.ar-hero h1{margin-top:8px;font-size:clamp(36px,5vw,60px);line-height:1;font-weight:500;letter-spacing:-1px}
.ar-hero h1 small{display:block;margin-bottom:6px;font-size:.4em;letter-spacing:4px;color:#ffd76a;font-weight:500}
.ar-hero p{margin-top:12px;max-width:60ch;font-size:14.5px;line-height:1.55;color:rgba(233,221,255,.7)}
.ar-hero-art{width:clamp(110px,12vw,180px);height:auto;filter:drop-shadow(0 16px 26px rgba(0,0,0,.55));animation:ar-rise .8s ${OUT} .15s both}
@media (max-width:640px){.ar-hero-art{display:none}}
.ar-msg{margin-top:16px;padding:12px 18px;border-radius:16px;border:1px solid rgba(255,214,102,.3);background:rgba(255,214,102,.07);font-size:14px;color:#ffe9a3}
.ar-grid{display:grid;gap:18px;margin-top:20px}
@media (min-width:1000px){.ar-grid{grid-template-columns:1fr 1fr}}
.ar-card{padding:18px 20px 16px;border-radius:30px;border:1px solid rgba(255,255,255,.08);background:linear-gradient(160deg,rgba(255,255,255,.055),rgba(255,255,255,.012));animation:ar-rise .6s ${OUT} .1s both;min-width:0}
.ar-challenge{border-color:rgba(255,214,102,.28)}
.ar-card > header{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;gap:10px;margin-bottom:14px}
.ar-card > header h2{font-size:22px;font-weight:600;letter-spacing:-.2px}
.ar-card > header small{font-size:12px;color:rgba(233,221,255,.5)}
.ar-note{font-size:14px;line-height:1.5;color:rgba(233,221,255,.65)}
.ar-fine{margin-top:14px !important;font-size:11.5px;line-height:1.5;color:rgba(233,221,255,.45)}
.ar-card ul,.ar-card ol{display:grid;gap:6px}
.ar-card li{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:9px 12px;border-radius:18px;border:1px solid rgba(255,255,255,.06);background:rgba(255,255,255,.025)}
.ar-card li > div{min-width:0;flex:1}
.ar-card li b{display:block;font-size:14.5px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ar-card li small{display:block;margin-top:2px;font-size:12px;color:rgba(233,221,255,.55)}
.ar-card li a{color:inherit;text-decoration:none}
.ar-acts{display:flex;gap:8px;flex-shrink:0}
.ar-btn{flex-shrink:0;display:inline-flex;align-items:center;min-height:36px;padding:0 14px;border-radius:999px;font-size:13px;font-weight:600;color:#fff !important;text-decoration:none;border:1px solid rgba(255,255,255,.18);background:rgba(255,255,255,.06);white-space:nowrap}
.ar-btn:hover{border-color:rgba(255,214,102,.5)}
.ar-btn.is-gold{color:#2a1500 !important;border:0;background:linear-gradient(160deg,#ffe9a3,#e6a51c)}
.ar-board li{display:grid;grid-template-columns:auto 1fr auto auto;gap:14px}
.ar-rank{display:grid;place-items:center;width:30px;height:30px;border-radius:10px;font-weight:700;color:#ffd76a;background:rgba(255,214,102,.1)}
.ar-num{text-align:right}
.ar-num b{font-size:15px}
.ar-num.is-up b{color:#5cf09a}
.ar-num.is-down b{color:#ff7d8d}
@media (max-width:480px){.ar-acts{flex-direction:column}.ar-board li{grid-template-columns:auto 1fr auto}.ar-board li .ar-num:nth-of-type(1){display:none}}
@keyframes ar-rise{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}
@media (prefers-reduced-motion:reduce){.ar *{animation:none !important}}
`;
