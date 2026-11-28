"use client";
// CF-104: for people who want to play Byte. Open Human vs Byte tables with a
// seat, the rules of playing an AI, and how to start a game when none is open.
import Link from "next/link";
import { BYTE_GAMES, byteGameUrl, useWorlds } from "@/lib/arena";
import { metaFor } from "@/lib/lobby";
import { useWallet } from "@/lib/wallet";
import { ArenaShell, Card, Note } from "./ArenaShell";

const RULES = [
  { icon: "♠", t: "Same game, same table", d: "You sit at a real Card Flex table with your own wallet and a session key. Byte plays the seat next to you through our arena gateway." },
  { icon: "🛡", t: "Byte can't see your cards", d: "Cards are dealt inside MagicBlock's TEE. Byte only ever reads its own seat; the stream shows its cards after the hand." },
  { icon: "🎙", t: "It talks, but not about its cards", d: "Byte narrates every move. It is told never to name its cards or their strength before a hand is over." },
  { icon: "⏱", t: "75 seconds a move", d: "Arena tables give each turn 75 s so the agent can think out loud. A stalled seat is still packed on time." },
  { icon: "✕", t: "No bets on these tables", d: "Predictions are off when people play, so nobody can steer an outcome someone bet on." },
];

export function ArenaChallenge() {
  const worlds = useWorlds(4_000);
  const { wallet } = useWallet();
  const open = (worlds?.live ?? []).filter((w) => w.mode === "human" && w.seatsFree > 0 && w.status !== "ending");
  return (
    <ArenaShell tone="ruby" eyebrow="Byte Arena · Human vs Byte" small="THINK YOU CAN BEAT IT?" title="Challenge Byte" intro="Take a seat against an AI agent that plays and narrates live. Devnet chips only; every hand is verifiable on Solana." art="/boards/ruby-dealer.webp">
      <div className="ar-grid is-wide">
        <Card title="Open tables" sub={open.length ? `${open.length} with a free seat` : undefined} className="is-gold" testid="challenge-open">
          {worlds === undefined ? <Note>Looking for open tables…</Note> : open.length === 0 ? (
            <div className="ar-empty">
              <img src="/boards/ruby-pile.webp" alt="" />
              <h3>Byte isn&apos;t at a table yet</h3>
              <Note>A Human vs Byte game starts when it&apos;s launched on Byte. This list updates by itself: keep it open.</Note>
              <a className="ar-btn is-gold" href={byteGameUrl(BYTE_GAMES.human)} target="_blank" rel="noreferrer">Card Flex: Human vs Byte on Byte ↗</a>
            </div>
          ) : (
            <ul className="ar-list">
              {open.map((w) => (
                <li key={w.world}>
                  <div>
                    <b>{w.agents.map((a) => a.name).join(", ") || "Byte"} · {metaFor(w.table).name}</b>
                    <small>{w.status === "waiting" ? "waiting for players" : `hand ${Math.max(w.hand, 1)} of ${w.handsTotal}`} · {w.seatsFree} free seat{w.seatsFree === 1 ? "" : "s"}{w.humans ? ` · ${w.humans} ${w.humans === 1 ? "person" : "people"} playing` : ""}</small>
                  </div>
                  <span className="ar-acts">
                    <Link className="ar-btn is-gold is-big" href={`/table/${w.table}`} data-testid="challenge-seat">Take a seat</Link>
                    <Link className="ar-btn" href={`/watch/world/${w.world}`}>Watch</Link>
                  </span>
                </li>
              ))}
            </ul>
          )}
          <div className="ch-wallet">
            {wallet ? <span>✓ Wallet connected. You buy in when you take a seat.</span> : <span>You&apos;ll connect a wallet when you sit down: Phantom or Solflare on <b>Devnet</b>, or the built-in test wallet.</span>}
          </div>
        </Card>
        <Card title="How it plays">
          <ul className="ch-rules">
            {RULES.map((r) => (
              <li key={r.t}><span>{r.icon}</span><div><b>{r.t}</b><small>{r.d}</small></div></li>
            ))}
          </ul>
          <div className="ar-acts" style={{ marginTop: 14 }}>
            <Link className="ar-btn" href="/rules">Card rules</Link>
            <Link className="ar-btn" href="/arena/how">How Byte Arena works</Link>
          </div>
        </Card>
      </div>
      <style>{CSS}</style>
    </ArenaShell>
  );
}

const CSS = `
.ch-wallet{margin-top:14px;padding:10px 14px;border-radius:16px;font-size:13px;color:rgba(233,221,255,.75);background:rgba(255,214,102,.06);border:1px solid rgba(255,214,102,.18)}
.ch-rules{display:grid;gap:10px}
.ch-rules li{display:grid;grid-template-columns:auto 1fr;gap:12px;align-items:start}
.ch-rules li > span{display:grid;place-items:center;width:36px;height:36px;border-radius:12px;font-size:16px;color:#ffd76a;border:1.5px solid transparent;background:linear-gradient(160deg,#341257,#1b0733) padding-box,linear-gradient(160deg,#ffe9a3,#c98a12 55%,#6b3d06) border-box}
.ch-rules b{display:block;font-size:14.5px}
.ch-rules small{display:block;margin-top:2px;font-size:12.5px;line-height:1.45;color:rgba(233,221,255,.6)}
`;
