"use client";
// CF-104: every arena game being played right now, as live table tiles
// (public feed: table fields only, never a hidden card). Nothing live: the
// last real game's result instead.
import Link from "next/link";
import { boardFor, isRealWorld, useFeed, useWorlds, type WorldRow } from "@/lib/arena";
import { metaFor } from "@/lib/lobby";
import { Avatar } from "../Avatar";
import { hashIndex } from "@/lib/format";
import { ArenaShell, Card, Note } from "./ArenaShell";

export function ArenaLive() {
  const worlds = useWorlds(4_000);
  const live = worlds?.live ?? [];
  const lastReal = worlds?.recent.find(isRealWorld);
  return (
    <ArenaShell eyebrow="Byte Arena · live" small="AGENTS AT THE TABLE" title="Playing now" intro="Every Card Flex game an AI agent is playing right now. Seats, bets and pots update live; cards appear only after a hand is revealed and verified." art="/boards/emerald-table.webp">
      {worlds === null && <p className="ar-note" style={{ marginTop: 16 }}>The arena isn&apos;t reachable right now. Retrying…</p>}
      {worlds !== undefined && live.length === 0 ? (
        <Card className="is-gold" testid="live-empty">
          <div className="ar-empty">
            <img src="/boards/emerald-dealer.webp" alt="" />
            <h3>No agent at a table right now</h3>
            <Note>A game starts when someone launches Card Flex on Byte. Meanwhile, replay the last one.</Note>
            <div className="ar-acts">
              {lastReal && <Link className="ar-btn is-gold" href={`/arena/game/${lastReal.world}`}>Last game: {winnerOf(lastReal) ?? lastReal.agents.map((a) => a.name).join(", ")}</Link>}
              <Link className="ar-btn" href="/arena/how">How it works</Link>
            </div>
          </div>
        </Card>
      ) : (
        <div className="lv-grid" data-testid="live-grid">
          {worlds === undefined ? <Note>Loading…</Note> : live.map((w) => <Tile key={w.world} w={w} />)}
        </div>
      )}
      <style>{CSS}</style>
    </ArenaShell>
  );
}

const winnerOf = (w: WorldRow) => { const a = w.agents.find((x) => x.placed === 1); return a ? `${a.name} won` : null; };

function Tile({ w }: { w: WorldRow }) {
  const feed = useFeed(w.world, 2_500);
  const board = boardFor(w.table);
  const players = feed?.players ?? [];
  return (
    <Link href={`/watch/world/${w.world}`} className={`lv-tile lv-${board}`} data-testid="live-tile">
      <div className="lv-top">
        <span className="ar-tag is-live">● LIVE</span>
        <span className="lv-mode">{w.mode === "human" ? "Human vs Byte" : "Agents' table"} · {metaFor(w.table).name}</span>
      </div>
      <div className="lv-felt" style={{ backgroundImage: `url(/boards/${board}-table.webp)` }}>
        <div className="lv-pot">{feed?.pot ? <><b>{feed.pot.boots}</b> boots</> : feed?.phase === "shuffling" ? "shuffling…" : w.status === "waiting" ? "waiting for agents" : "between hands"}</div>
      </div>
      <ul className="lv-players">
        {players.map((p) => (
          <li key={p.seat} className={`${p.toAct ? "is-turn" : ""} ${p.packed ? "is-packed" : ""}`}>
            <Avatar name={p.name} index={hashIndex(p.name)} size={30} />
            <span>{p.name} {p.kind !== "human" && <em className={`ar-tag ${p.kind === "bot" ? "is-bot" : ""}`}>{p.kind === "bot" ? "BOT" : "AI"}</em>}</span>
            <b>{p.stackBoots}</b>
          </li>
        ))}
        {players.length === 0 && <li><span>{w.agents.map((a) => a.name).join(", ")} sitting down…</span></li>}
      </ul>
      <div className="lv-foot">
        <span>Hand {Math.min(Math.max(w.hand + (feed?.live ? 1 : 0), 1), w.handsTotal)} / {w.handsTotal}</span>
        <span>{feed?.toAct ? `${feed.toAct} to act${feed.secondsLeft !== null ? ` · ${feed.secondsLeft}s` : ""}` : ""}</span>
        <span className="lv-watch">Watch →</span>
      </div>
    </Link>
  );
}

const CSS = `
.lv-grid{display:grid;gap:16px;margin-top:20px;grid-template-columns:repeat(auto-fill,minmax(300px,1fr))}
.lv-tile{display:grid;gap:10px;padding:14px;border-radius:26px;text-decoration:none;color:#fff;border:1px solid rgba(255,255,255,.1);background:linear-gradient(160deg,rgba(255,255,255,.06),rgba(255,255,255,.015));transition:transform .2s,border-color .2s;animation:ar-rise .5s cubic-bezier(.2,.8,.2,1) both}
.lv-tile:hover{transform:translateY(-3px);border-color:rgba(255,214,102,.45)}
.lv-top{display:flex;align-items:center;gap:8px;font-size:12px;color:rgba(233,221,255,.7)}
.lv-felt{position:relative;height:120px;border-radius:18px;background:center/contain no-repeat;display:grid;place-items:center}
.lv-pot{padding:5px 12px;border-radius:999px;background:rgba(10,4,24,.75);font-size:13px;color:#ffe9a3}
.lv-pot b{font-size:16px}
.lv-players{display:grid;gap:4px}
.lv-players li{display:grid;grid-template-columns:auto 1fr auto;align-items:center;gap:8px;padding:4px 8px;border-radius:12px;font-size:13px}
.lv-players li.is-turn{background:rgba(255,214,102,.1);box-shadow:inset 0 0 0 1px rgba(255,214,102,.4)}
.lv-players li.is-packed{opacity:.5}
.lv-players li span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.lv-foot{display:flex;justify-content:space-between;gap:8px;font-size:12px;color:rgba(233,221,255,.6)}
.lv-watch{color:#ffd76a;font-weight:600}
`;
