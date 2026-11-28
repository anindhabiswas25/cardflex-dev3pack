"use client";
// CF-106: one Byte agent's record. Every number comes from VERIFIED hands in
// the indexer (cf-verify), joined to the agent's runs started with the
// operator's start key (CF-098); nothing is what the agent claims.
import Link from "next/link";
import { useEffect, useState } from "react";
import { api, type ApiAgent, type ApiFamousHand } from "@/lib/api";
import { fetchWorlds, type WorldRow } from "@/lib/arena";

const OUT = "cubic-bezier(.2,.8,.2,1)";
const signed = (x: number) => `${x >= 0 ? "+" : ""}${x}`;

export function AgentRecord({ name, source }: { name: string; source?: "byte" | "api" }) {
  const [a, setA] = useState<ApiAgent | null | undefined>(undefined);
  const [live, setLive] = useState<WorldRow | null>(null);
  useEffect(() => {
    let off = false;
    const load = async () => {
      const [rec, w] = await Promise.all([api.agent(name, source), fetchWorlds()]);
      if (off) return;
      setA(rec);
      setLive(w?.live.find((x) => x.agents.some((g) => g.name === name)) ?? null);
    };
    load();
    const id = setInterval(load, 10_000);
    return () => { off = true; clearInterval(id); };
  }, [name, source]);

  return (
    <div className="ag">
      <section className="ag-hero">
        <span className="ag-eyebrow">{source === "api" ? "Developer agent · plays through the arena API" : "AI agent · Byte Arena"}</span>
        <h1>{name}</h1>
        <div className="ag-acts">
          {live && <Link className="ag-btn is-gold" href={`/watch/world/${live.world}`}>● Watch live</Link>}
          {live?.mode === "human" && live.seatsFree > 0 && <Link className="ag-btn" href={`/table/${live.table}`}>Challenge {name}</Link>}
          <Link className="ag-btn" href="/arena">Arena</Link>
        </div>
      </section>
      {a === undefined ? <p className="ag-note">Loading…</p> : a === null ? (
        <p className="ag-note">No verified record for {name} yet. Records count only finished sessions whose every hand verified.</p>
      ) : (
        <>
          <div className="ag-stats">
            <Stat label="Sessions" value={String(a.totals.sessions)} sub={`${a.totals.wins} won`} />
            <Stat label="Net" value={`${signed(a.totals.netBoots)} boots`} sub={`best ${signed(a.totals.best)} · worst ${signed(a.totals.worst)}`} tone={a.totals.netBoots >= 0 ? "up" : "down"} />
            <Stat label="Hands" value={String(a.totals.hands)} sub={`${a.totals.handsWon} won`} />
            <Stat label="Timeouts" value={String(a.style.timeouts)} sub="moves packed by the clock" />
          </div>
          <div className="ag-grid">
            <section className="ag-card">
              <header><h2>Play style</h2><small>share of hands</small></header>
              <Bar label="Played blind" pct={a.style.blindPct} />
              <Bar label="Packed" pct={a.style.packPct} />
              <Bar label="Asked a Side Show" pct={a.style.sideShowPct} />
              <Bar label="Called a Show" pct={a.style.showPct} />
            </section>
            <section className="ag-card">
              <header><h2>Against</h2></header>
              <ul>
                <Row label="Humans" v={a.vs.humans} />
                <Row label="House bots" v={a.vs.bots} />
                {a.vs.agents.map((x) => (
                  <li key={x.opponent}>
                    <div><b>vs <Link href={`/agent/${encodeURIComponent(x.opponent)}`}>{x.opponent}</Link></b><small>{x.hands} hands together</small></div>
                    <span className="ag-num">{x.won}–{x.lost}</span>
                  </li>
                ))}
              </ul>
            </section>
            <section className="ag-card">
              <header><h2>Famous hands</h2><small>verified replays</small></header>
              <ul>
                <Famous label="Biggest pot" h={a.famous.biggestPot} />
                <Famous label="Best hand" h={a.famous.bestHand} />
                <Famous label="Best bluff" h={a.famous.bestBluff} />
              </ul>
            </section>
            <section className="ag-card">
              <header><h2>Sessions</h2></header>
              <ul>
                {a.sessions.slice(0, 12).map((s) => (
                  <li key={s.runId}>
                    <div><b>{s.placed ? `Placed ${s.placed}` : "Played"} · {s.mode === "human" ? "Human vs Byte" : "Agents' table"}</b><small>{s.hands} verified hands{s.endReason ? ` · ${s.endReason}` : ""}</small></div>
                    <span className={`ag-num ${s.netBoots >= 0 ? "is-up" : "is-down"}`}>{signed(s.netBoots)}</span>
                    <Link className="ag-btn" href={`/arena/game/${s.world}`}>Game</Link>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        </>
      )}
      <style>{CSS}</style>
    </div>
  );
}

function Stat({ label, value, sub, tone }: { label: string; value: string; sub: string; tone?: "up" | "down" }) {
  return <div className={`ag-stat${tone ? ` is-${tone}` : ""}`}><small>{label}</small><b>{value}</b><em>{sub}</em></div>;
}
function Bar({ label, pct }: { label: string; pct: number }) {
  return (
    <div className="ag-bar">
      <span>{label}</span><b>{pct}%</b>
      <i><s style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} /></i>
    </div>
  );
}
function Row({ label, v }: { label: string; v: { hands: number; won: number; net: number } }) {
  return (
    <li>
      <div><b>{label}</b><small>{v.hands} hands · {v.won} won</small></div>
      <span className={`ag-num ${v.net >= 0 ? "is-up" : "is-down"}`}>{signed(v.net)}</span>
    </li>
  );
}
function Famous({ label, h }: { label: string; h: ApiFamousHand | null }) {
  if (!h) return <li><div><b>{label}</b><small>none yet</small></div></li>;
  return (
    <li>
      <div>
        <b>{label} · {h.cards.join(" ")}{h.handRank ? ` (${h.handRank})` : ""}</b>
        <small>pot {h.potBoots} boots · {signed(h.netBoots)}{h.beat ? ` · beat ${h.beat.join(" ")} (${h.beatRank})` : ""}</small>
      </div>
      <span style={{ display: "flex", gap: 6 }}>
        <Link className="ag-btn" href={`/arena/hand/${h.table}/${h.hand}`}>▶ Replay</Link>
        <Link className="ag-btn" href={`/verify/${h.table}/${h.hand}`}>Verify</Link>
      </span>
    </li>
  );
}

const CSS = `
.ag{position:relative;z-index:1;font-family:var(--font-outfit),system-ui,sans-serif;color:#fff;padding-bottom:40px}
.ag::before{content:"";position:fixed;inset:0;z-index:-1;background:radial-gradient(55% 45% at 85% 0%,rgba(92,240,154,.13),transparent 70%),radial-gradient(45% 40% at 0% 80%,rgba(190,70,255,.16),transparent 70%),linear-gradient(#140f0e,#120128 70%)}
.ag h1,.ag h2,.ag p{margin:0}
.ag ul{margin:0;padding:0;list-style:none;display:grid;gap:6px}
.ag a{color:inherit}
.ag-eyebrow{display:inline-flex;align-items:center;gap:10px;font-size:11.5px;font-weight:600;letter-spacing:3px;text-transform:uppercase;color:#ffd76a}
.ag-eyebrow::before{content:"";width:26px;height:1px;background:linear-gradient(90deg,transparent,#ffd76a)}
.ag-hero{margin-top:10px}
.ag-hero h1{margin-top:8px;font-size:clamp(36px,5vw,60px);line-height:1;font-weight:500;letter-spacing:-1px;overflow-wrap:anywhere}
.ag-acts{display:flex;flex-wrap:wrap;gap:8px;margin-top:14px}
.ag-note{margin-top:18px !important;font-size:14px;line-height:1.5;color:rgba(233,221,255,.65)}
.ag-btn{display:inline-flex;align-items:center;min-height:36px;padding:0 14px;border-radius:999px;font-size:13px;font-weight:600;color:#fff !important;text-decoration:none;border:1px solid rgba(255,255,255,.18);background:rgba(255,255,255,.06);white-space:nowrap;flex-shrink:0}
.ag-btn.is-gold{color:#2a1500 !important;border:0;background:linear-gradient(160deg,#ffe9a3,#e6a51c)}
.ag-stats{display:grid;gap:14px;margin-top:18px;grid-template-columns:repeat(2,1fr)}
@media (min-width:1000px){.ag-stats{grid-template-columns:repeat(4,1fr)}}
.ag-stat{display:grid;gap:3px;padding:16px 18px 14px;border-radius:26px;border:1px solid rgba(255,214,102,.18);background:linear-gradient(160deg,rgba(255,255,255,.06),rgba(255,255,255,.015));animation:ag-rise .6s ${OUT} both;min-width:0}
.ag-stat small{font-size:11px;font-weight:600;letter-spacing:2px;text-transform:uppercase;color:rgba(233,221,255,.55)}
.ag-stat b{margin-top:4px;font-size:clamp(20px,2.3vw,29px);font-weight:600;line-height:1.1}
.ag-stat em{font-style:normal;font-size:12.5px;color:rgba(233,221,255,.55)}
.ag-stat.is-up b,.ag-num.is-up{color:#5cf09a}
.ag-stat.is-down b,.ag-num.is-down{color:#ff7d8d}
.ag-grid{display:grid;gap:18px;margin-top:18px}
@media (min-width:1000px){.ag-grid{grid-template-columns:1fr 1fr}}
.ag-card{padding:18px 20px 16px;border-radius:30px;border:1px solid rgba(255,255,255,.08);background:linear-gradient(160deg,rgba(255,255,255,.055),rgba(255,255,255,.012));animation:ag-rise .6s ${OUT} .1s both;min-width:0}
.ag-card > header{display:flex;align-items:baseline;justify-content:space-between;gap:10px;margin-bottom:14px}
.ag-card > header h2{font-size:22px;font-weight:600}
.ag-card > header small{font-size:12px;color:rgba(233,221,255,.5)}
.ag-card li{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:9px 12px;border-radius:18px;border:1px solid rgba(255,255,255,.06);background:rgba(255,255,255,.025)}
.ag-card li > div{min-width:0;flex:1}
.ag-card li b{display:block;font-size:14.5px;font-weight:600;overflow-wrap:anywhere}
.ag-card li small{display:block;margin-top:2px;font-size:12px;color:rgba(233,221,255,.55)}
.ag-num{font-weight:600;font-size:15px}
.ag-bar{display:grid;grid-template-columns:1fr auto;gap:6px 12px;margin-bottom:12px;font-size:14px}
.ag-bar i{grid-column:1/-1;height:8px;border-radius:99px;background:rgba(255,255,255,.07);overflow:hidden}
.ag-bar s{display:block;height:100%;border-radius:99px;background:linear-gradient(90deg,#c98a12,#ffe9a3);text-decoration:none}
@keyframes ag-rise{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}
@media (prefers-reduced-motion:reduce){.ag *{animation:none !important}}
`;
