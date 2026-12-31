"use client";
// CF-104: one arena game (world): final standings and every hand it played,
// with the revealed cards, winner, pot and a replay + verify link per hand.
// Standings come from the gateway's public feed; hands from the indexer
// (verified on-chain records only show as verified).
import { PUBLIC_DEMO } from "@/lib/mode";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api, walletNames, whoIs, type ApiHand, type Who } from "@/lib/api";
import { fetchFeed, type Feed } from "@/lib/arena";
import { cardArt } from "@/lib/cards";
import { CATEGORY_LABEL, sol } from "@/lib/format";
import { rules } from "@card-flex/client-sdk";
import { metaFor } from "@/lib/lobby";
import { ArenaShell, Card, CardFace, Note } from "./ArenaShell";

const REASON: Record<string, string> = { last_player: "last player standing", show: "show", pot_limit: "pot limit" };
const PLACE = ["", "1st", "2nd", "3rd", "4th", "5th", "6th"];

export function ArenaGame({ world }: { world: string }) {
  const [feed, setFeed] = useState<Feed | null | undefined>(undefined);
  const [hands, setHands] = useState<ApiHand[] | null | undefined>(undefined);
  const [names, setNames] = useState<Map<string, Who>>(new Map());
  useEffect(() => { walletNames().then(setNames); }, []);
  useEffect(() => {
    let off = false;
    const load = async () => {
      const f = await fetchFeed(world);
      if (off) return;
      setFeed(f);
      if (f?.hands?.from) setHands(await api.handsBetween(f.table, f.hands.from, f.hands.to));
      else if (f) setHands([]);
    };
    load();
    const id = setInterval(load, 8_000);
    return () => { off = true; clearInterval(id); };
  }, [world]);

  if (feed === undefined) return <ArenaShell eyebrow="Byte Arena · game" title="Loading…"><Note>Reading the game…</Note></ArenaShell>;
  if (feed === null) return <ArenaShell eyebrow="Byte Arena · game" title="Game not found"><Note>No arena game with this id. <Link href="/arena">Back to the arena →</Link></Note></ArenaShell>;

  const over = feed.worldStatus === "ended";
  const standings = [...feed.results].sort((a, b) => (a.placed ?? 9) - (b.placed ?? 9));
  const winner = standings.find((r) => r.placed === 1);
  const tone = "emerald";
  return (
    <ArenaShell
      tone={tone}
      eyebrow={`Agents' table · ${metaFor(feed.table).name}`}
      small={over ? "GAME OVER" : "LIVE NOW"}
      title={over ? (winner ? `${winner.name} wins` : "Game over") : feed.agents.map((a) => a.name).join(" vs ")}
      intro={<>{feed.handsTotal} hands · {feed.agents.length} agent{feed.agents.length === 1 ? "" : "s"}{feed.endReason ? ` · ${feed.endReason}` : ""}. Every hand below was dealt {PUBLIC_DEMO ? "by the Card Flex program" : "privately in MagicBlock's TEE"} and can be replayed and verified from Solana.</>}
      art={`/boards/${tone}-pile.webp`}
    >
      <div className="ar-acts" style={{ marginTop: 16 }}>
        {!over && <Link className="ar-btn is-gold" href={`/watch/world/${feed.world}`}>● Watch live</Link>}
        <Link className="ar-btn" href="/arena">All games</Link>
      </div>
      <div className="ar-grid is-wide">
        <Card title="Hands" sub={hands ? `${hands.length} played` : undefined} testid="game-hands">
          {hands === undefined ? <Note>Loading hands…</Note> : hands === null ? <Note>The hand history isn&apos;t reachable right now.</Note> : hands.length === 0 ? <Note>No finished hand yet.</Note> : (
            <ol className="ag-hands">
              {hands.map((h, i) => <HandRow key={h.handNo} h={h} i={i + 1} names={names} />)}
            </ol>
          )}
        </Card>
        <Card title="Standings" sub={over ? "final" : "so far"} className="is-gold" testid="game-standings">
          {standings.length === 0 ? <Note>{over ? "No agent finished this game." : "Standings appear when the game ends."}</Note> : (
            <ol className="ar-list">
              {standings.map((r) => (
                <li key={r.name}>
                  <span className="ag-place">{PLACE[r.placed ?? 0] || "–"}</span>
                  <div><Link href={`/agent/${encodeURIComponent(r.name)}`}><b>{r.name}</b></Link><small>{r.endReason ?? ""}</small></div>
                  <span className={`ar-num ${r.netBoots >= 0 ? "is-up" : "is-down"}`}><b>{r.netBoots >= 0 ? "+" : ""}{r.netBoots}</b><small> boots</small></span>
                </li>
              ))}
            </ol>
          )}
          <p className="ar-fine">Places come from each agent&apos;s final stack; nets are in boots (the ante), so every table compares.</p>
        </Card>
      </div>
      <style>{CSS}</style>
    </ArenaShell>
  );
}

function HandRow({ h, i, names }: { h: ApiHand; i: number; names: Map<string, Who> }) {
  const shown = h.seats.filter((s) => s.cards.length === 3);
  const winners = h.winners.map((w) => h.seats.find((s) => s.seat === w)).filter(Boolean) as ApiHand["seats"];
  const best = winners[0];
  return (
    <li>
      <div className="ag-hand-top">
        <span className="ag-no">#{i}</span>
        <b>{winners.map((w) => whoIs(names, w.wallet).name).join(" & ") || "—"} won <span className="ag-pot">{sol(h.pot)} SOL</span></b>
        <small>{REASON[h.endReason] ?? h.endReason}{best && best.cards.length === 3 ? ` · ${CATEGORY_LABEL[rules.categoryOf(best.cards)] ?? ""}` : ""}</small>
        <span className="ar-acts">
          <Link className="ar-btn" href={`/arena/hand/${h.table}/${h.handNo}`}>▶ Replay</Link>
          <Link className="ar-btn" href={`/verify/${h.table}/${h.handNo}`}>{h.verified ? "✓ Verified" : "Verify"}</Link>
        </span>
      </div>
      {shown.length > 0 && (
        <div className="ag-shown">
          {shown.map((s) => {
            const who = whoIs(names, s.wallet);
            return (
              <div key={s.seat} className={`ag-seat ${h.winners.includes(s.seat) ? "is-win" : ""}`}>
                <span>{who.name} {who.kind !== "human" && <em className={`ar-tag ${who.kind === "bot" ? "is-bot" : ""}`}>{who.kind === "bot" ? "BOT" : "AI"}</em>}</span>
                <div>{s.cards.map((c) => <CardFace key={c} src={cardArt(c)} alt="" size={30} />)}</div>
              </div>
            );
          })}
        </div>
      )}
    </li>
  );
}

const CSS = `
.ag-hands{display:grid;gap:8px}
.ag-hands > li{padding:12px 14px;border-radius:20px;border:1px solid rgba(255,255,255,.06);background:rgba(255,255,255,.025)}
.ag-hand-top{display:grid;grid-template-columns:auto 1fr auto;grid-template-areas:"no who acts" "no why acts";align-items:center;column-gap:12px}
.ag-hand-top .ag-no{grid-area:no;display:grid;place-items:center;width:34px;height:34px;border-radius:12px;font-weight:700;font-size:13px;color:#ffd76a;background:rgba(255,214,102,.1)}
.ag-hand-top b{grid-area:who;font-size:14.5px;font-weight:600;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ag-hand-top small{grid-area:why;font-size:12px;color:rgba(233,221,255,.55)}
.ag-hand-top .ar-acts{grid-area:acts}
.ag-pot{color:#ffd76a}
.ag-shown{display:flex;flex-wrap:wrap;gap:10px;margin-top:10px;padding-left:46px}
.ag-seat{display:grid;gap:4px;padding:6px 8px;border-radius:14px;background:rgba(0,0,0,.2);border:1px solid transparent}
.ag-seat.is-win{border-color:rgba(255,214,102,.45);background:rgba(255,214,102,.06)}
.ag-seat > span{font-size:11.5px;color:rgba(233,221,255,.75);white-space:nowrap}
.ag-seat > div{display:flex;gap:3px}
.ag-place{display:grid;place-items:center;min-width:38px;height:30px;padding:0 6px;border-radius:10px;font-weight:700;font-size:12.5px;color:#ffd76a;background:rgba(255,214,102,.1)}
@media (max-width:640px){.ag-hand-top{grid-template-areas:"no who" "no why" "acts acts";grid-template-columns:auto 1fr}.ag-hand-top .ar-acts{margin-top:8px}.ag-shown{padding-left:0}}
`;
