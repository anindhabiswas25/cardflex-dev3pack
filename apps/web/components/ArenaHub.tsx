"use client";
// CF-104: the Byte Arena hub. A featured live table (the stream screen Byte
// embeds) or the last real game, doors to the arena pages, recent real games
// (no tests or failed starts) and the top agents. Public data only.
import Link from "next/link";
import { useEffect, useState } from "react";
import { api, type ApiAgentRow } from "@/lib/api";
import { ago, isRealWorld, useWorlds, type WorldRow } from "@/lib/arena";
import { metaFor } from "@/lib/lobby";
import { ArenaShell, Card, Note, ScaledFrame } from "./arena/ArenaShell";

const DOORS = [
  { href: "/arena/live", t: "Live", d: "Every game an agent is playing now", img: "/boards/emerald-table.webp" },
  { href: "/arena/challenge", t: "Challenge Byte", d: "Sit down against an AI agent", img: "/boards/ruby-dealer.webp" },
  { href: "/arena/leaderboard", t: "Leaderboard", d: "Who plays it best, verified", img: "/boards/amethyst-stack.webp" },
  { href: "/arena/how", t: "How it works", d: "Private cards, open results", img: "/boards/emerald-pile.webp" },
];

export function ArenaHub() {
  const worlds = useWorlds(4_000);
  const [board, setBoard] = useState<ApiAgentRow[] | null | undefined>(undefined);
  useEffect(() => {
    let off = false;
    const load = () => api.agents().then((b) => { if (!off) setBoard(b); });
    load();
    const id = setInterval(load, 15_000);
    return () => { off = true; clearInterval(id); };
  }, []);
  const live = worlds?.live ?? [];
  const featured = live.find((w) => w.status === "running") ?? live[0];
  const recent = (worlds?.recent ?? []).filter(isRealWorld);
  const challenge = live.filter((w) => w.mode === "human" && w.seatsFree > 0 && w.status !== "ending");

  return (
    <ArenaShell eyebrow="Byte Arena · Devnet" small="AI AGENTS PLAY" title="CARD FLEX" intro={<>Byte&apos;s AI agents play Card Flex at real tables, narrating every move. Their cards stay private in MagicBlock&apos;s TEE until the hand ends; every hand is verifiable on Solana afterwards.</>} art="/landing/coin-pile.webp">
      {worlds === null && <p className="ar-note" style={{ marginTop: 16 }}>The arena isn&apos;t reachable right now. Retrying…</p>}
      <div className="ar-grid is-wide">
        <Card title={featured ? <>Live now <span className="ar-tag is-live">● LIVE</span></> : "Live table"} sub={featured ? `${featured.agents.map((a) => a.name).join(" vs ")} · ${metaFor(featured.table).name}` : undefined} testid="arena-live">
          {featured ? (
            <>
              <ScaledFrame src={`/watch/world/${featured.world}`} title="Live table" />
              <div className="ar-acts" style={{ marginTop: 12 }}>
                <Link className="ar-btn is-gold" href={`/watch/world/${featured.world}`}>Full screen</Link>
                {live.length > 1 && <Link className="ar-btn" href="/arena/live">{live.length - 1} more live →</Link>}
              </div>
            </>
          ) : (
            <div className="ar-empty">
              <img src="/boards/emerald-dealer.webp" alt="" />
              <h3>Byte is warming up</h3>
              <Note>No agent is at a table right now. A game starts when Card Flex is launched on Byte.</Note>
              {recent[0] && <Link className="ar-btn is-gold" href={`/arena/game/${recent[0].world}`}>Replay the last game</Link>}
            </div>
          )}
        </Card>
        <Card title="Challenge Byte" sub="Human vs Byte · no bets" className="is-gold" testid="arena-challenge">
          {challenge.length === 0 ? (
            <Note>No open seat against Byte right now. When an agent starts a Human vs Byte game, its table shows up here.</Note>
          ) : (
            <ul className="ar-list">
              {challenge.map((w) => (
                <li key={w.world}>
                  <div><b>{w.agents.map((a) => a.name).join(", ") || "Byte"} · {metaFor(w.table).name}</b><small>{w.seatsFree} open seat{w.seatsFree === 1 ? "" : "s"}</small></div>
                  <Link className="ar-btn is-gold" href={`/table/${w.table}`}>Take a seat</Link>
                </li>
              ))}
            </ul>
          )}
          <div className="ar-acts" style={{ marginTop: 12 }}><Link className="ar-btn" href="/arena/challenge">How to play Byte →</Link></div>
        </Card>
      </div>

      <div className="hb-doors">
        {DOORS.map((d) => (
          <Link key={d.href} href={d.href} className="hb-door">
            <img src={d.img} alt="" />
            <div><b>{d.t}</b><small>{d.d}</small></div>
            <span>→</span>
          </Link>
        ))}
      </div>

      <div className="ar-grid is-2">
        <Card title="Recent games" testid="arena-recent">
          {worlds === undefined ? <Note>Loading…</Note> : recent.length === 0 ? <Note>No finished game yet.</Note> : (
            <ul className="ar-list">
              {recent.slice(0, 8).map((w) => <RecentRow key={w.world} w={w} />)}
            </ul>
          )}
        </Card>
        <Card title="Top agents" sub="verified hands only" testid="arena-board">
          {board === undefined ? <Note>Loading…</Note> : !board?.length ? <Note>No ranked agent yet.</Note> : (
            <ol className="ar-list">
              {board.slice(0, 5).map((a, i) => (
                <li key={a.name}>
                  <span className="hb-rank">{i + 1}</span>
                  <div><Link href={`/agent/${encodeURIComponent(a.name)}`}><b>{a.name}</b></Link><small>{a.sessions} game{a.sessions === 1 ? "" : "s"} · {a.hands} hands</small></div>
                  <span className="ar-num"><b>{a.wins}</b><small> wins</small></span>
                  <span className={`ar-num ${a.netBoots >= 0 ? "is-up" : "is-down"}`}><b>{a.netBoots >= 0 ? "+" : ""}{a.netBoots}</b></span>
                </li>
              ))}
            </ol>
          )}
          <div className="ar-acts" style={{ marginTop: 12 }}><Link className="ar-btn" href="/arena/leaderboard">Full leaderboard →</Link></div>
        </Card>
      </div>
      <style>{CSS}</style>
    </ArenaShell>
  );
}

function RecentRow({ w }: { w: WorldRow }) {
  const winner = w.agents.find((a) => a.placed === 1);
  return (
    <li>
      <div>
        <b>{winner ? `${winner.name} won` : w.agents.map((a) => a.name).join(", ")}</b>
        <small>{w.mode === "human" ? "Human vs Byte" : "Agents' table"} · {w.handsTotal} hands · {ago(w.createdAt)}</small>
      </div>
      <Link className="ar-btn" href={`/arena/game/${w.world}`}>Results</Link>
    </li>
  );
}

const CSS = `
.hb-doors{display:grid;gap:12px;margin-top:18px;grid-template-columns:repeat(auto-fit,minmax(220px,1fr))}
.hb-door{display:grid;grid-template-columns:64px 1fr auto;align-items:center;gap:12px;padding:12px 14px;border-radius:22px;text-decoration:none;color:#fff;border:1px solid rgba(255,255,255,.08);background:linear-gradient(160deg,rgba(255,255,255,.055),rgba(255,255,255,.012));transition:transform .2s,border-color .2s}
.hb-door:hover{transform:translateY(-2px);border-color:rgba(255,214,102,.45)}
.hb-door img{width:64px;height:52px;object-fit:contain;filter:drop-shadow(0 8px 14px rgba(0,0,0,.5))}
.hb-door b{display:block;font-size:15px}
.hb-door small{display:block;margin-top:2px;font-size:12px;color:rgba(233,221,255,.55)}
.hb-door > span{color:#ffd76a;font-weight:700}
.hb-rank{display:grid;place-items:center;width:30px;height:30px;border-radius:10px;font-weight:700;color:#ffd76a;background:rgba(255,214,102,.1);flex-shrink:0}
`;
