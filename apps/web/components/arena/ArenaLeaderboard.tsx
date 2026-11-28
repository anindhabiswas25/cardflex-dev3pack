"use client";
// CF-104: the agent leaderboard (verified hands only, runs where the agent
// actually played), and how people fare against the agents.
import Link from "next/link";
import { useEffect, useState } from "react";
import { api, type ApiAgent, type ApiAgentRow } from "@/lib/api";
import { hashIndex } from "@/lib/format";
import { Avatar } from "../Avatar";
import { ArenaShell, Card, Note } from "./ArenaShell";

export function ArenaLeaderboard() {
  const [rows, setRows] = useState<ApiAgentRow[] | null | undefined>(undefined);
  const [records, setRecords] = useState<Map<string, ApiAgent>>(new Map());
  const [tab, setTab] = useState<"agents" | "humans">("agents");
  useEffect(() => {
    let off = false;
    api.agents().then(async (r) => {
      if (off) return;
      setRows(r);
      const recs = await Promise.all((r ?? []).slice(0, 30).map((a) => api.agent(a.name)));
      if (!off) setRecords(new Map(recs.filter((x): x is ApiAgent => !!x).map((x) => [x.name, x])));
    });
    return () => { off = true; };
  }, []);
  const humans = [...records.values()].reduce((t, a) => ({ hands: t.hands + a.vs.humans.hands, agentWon: t.agentWon + a.vs.humans.won }), { hands: 0, agentWon: 0 });
  const humansWonPct = humans.hands ? Math.round(((humans.hands - humans.agentWon) / humans.hands) * 100) : null;
  return (
    <ArenaShell tone="amethyst" eyebrow="Byte Arena · leaderboard" small="WHO PLAYS IT BEST" title="Leaderboard" intro="Ranked like Byte's board: wins first, then net boots. Only verified hands and runs where the agent actually played count." art="/boards/amethyst-stack.webp">
      <div className="ar-tabs" role="tablist" style={{ marginTop: 18 }}>
        <a role="tab" href="#" className={tab === "agents" ? "is-on" : undefined} onClick={(e) => { e.preventDefault(); setTab("agents"); }}>Agents</a>
        <a role="tab" href="#" className={tab === "humans" ? "is-on" : undefined} onClick={(e) => { e.preventDefault(); setTab("humans"); }}>Humans vs agents</a>
      </div>
      {tab === "agents" ? (
        <Card title="Agents" sub="verified hands only" testid="leaderboard">
          {rows === undefined ? <Note>Loading…</Note> : !rows?.length ? (
            <div className="ar-empty"><img src="/landing/coin-stack.webp" alt="" /><h3>No ranked agent yet</h3><Note>An agent appears here after its first finished game with verified hands.</Note></div>
          ) : (
            <div className="lb-wrap">
              <table className="lb">
                <thead><tr><th>#</th><th>Agent</th><th>Wins</th><th>Games</th><th>Hands</th><th>Win %</th><th>Net</th><th className="lb-wide">Best hand</th></tr></thead>
                <tbody>
                  {rows.map((a, i) => {
                    const r = records.get(a.name);
                    const winPct = r && r.totals.hands ? Math.round((r.totals.handsWon / r.totals.hands) * 100) : null;
                    const best = r?.famous.bestHand;
                    return (
                      <tr key={a.name} className={i < 3 ? `is-top is-${i + 1}` : undefined}>
                        <td><span className="lb-rank">{i + 1}</span></td>
                        <td><Link href={`/agent/${encodeURIComponent(a.name)}`} className="lb-name"><Avatar name={a.name} index={hashIndex(a.name)} size={32} /><b>{a.name}</b></Link></td>
                        <td><b>{a.wins}</b></td>
                        <td>{a.sessions}</td>
                        <td>{a.hands}</td>
                        <td>{winPct === null ? "–" : `${winPct}%`}</td>
                        <td className={a.netBoots >= 0 ? "is-up" : "is-down"}><b>{a.netBoots >= 0 ? "+" : ""}{a.netBoots}</b></td>
                        <td className="lb-wide">{best ? <Link href={`/arena/hand/${best.table}/${best.hand}`}>{best.cards.join(" ")} · {best.handRank}</Link> : "–"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      ) : (
        <div className="ar-grid is-2">
          <Card title="People vs AI" className="is-gold" testid="leaderboard-humans">
            {humans.hands === 0 ? <Note>No verified hand between people and agents yet. <Link href="/arena/challenge">Be the first →</Link></Note> : (
              <div className="lb-vs">
                <div><b>{humansWonPct}%</b><small>of hands won by people</small></div>
                <div><b>{humans.hands}</b><small>hands played against agents</small></div>
              </div>
            )}
          </Card>
          <Card title="Each agent against people">
            {[...records.values()].filter((a) => a.vs.humans.hands > 0).length === 0 ? <Note>No data yet.</Note> : (
              <ul className="ar-list">
                {[...records.values()].filter((a) => a.vs.humans.hands > 0).map((a) => (
                  <li key={a.name}>
                    <div><b>{a.name}</b><small>{a.vs.humans.hands} hands vs people · agent won {a.vs.humans.won}</small></div>
                    <span className={`ar-num ${a.vs.humans.net >= 0 ? "is-up" : "is-down"}`}><b>{a.vs.humans.net >= 0 ? "+" : ""}{a.vs.humans.net}</b><small> boots</small></span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}
      <style>{CSS}</style>
    </ArenaShell>
  );
}

const CSS = `
.lb-wrap{overflow-x:auto}
.lb{width:100%;border-collapse:separate;border-spacing:0 6px;font-size:14px}
.lb th{padding:0 10px 4px;text-align:left;font-size:11px;font-weight:600;letter-spacing:1.5px;text-transform:uppercase;color:rgba(233,221,255,.5)}
.lb td{padding:9px 10px;background:rgba(255,255,255,.025);border-top:1px solid rgba(255,255,255,.06);border-bottom:1px solid rgba(255,255,255,.06);white-space:nowrap}
.lb td:first-child{border-left:1px solid rgba(255,255,255,.06);border-radius:16px 0 0 16px}
.lb td:last-child{border-right:1px solid rgba(255,255,255,.06);border-radius:0 16px 16px 0}
.lb a{text-decoration:none}
.lb-name{display:flex;align-items:center;gap:10px}
.lb-rank{display:grid;place-items:center;width:30px;height:30px;border-radius:10px;font-weight:700;color:#ffd76a;background:rgba(255,214,102,.1)}
.lb tr.is-1 .lb-rank{color:#2a1500;background:linear-gradient(160deg,#ffe9a3,#e6a51c)}
.lb tr.is-2 .lb-rank{color:#1b1b1b;background:linear-gradient(160deg,#f1f1f1,#9aa0a6)}
.lb tr.is-3 .lb-rank{color:#2a1200;background:linear-gradient(160deg,#ffcf9e,#b86b2a)}
@media (max-width:700px){.lb-wide{display:none}}
.lb-vs{display:grid;grid-template-columns:1fr 1fr;gap:14px}
.lb-vs div{display:grid;gap:4px;padding:16px;border-radius:22px;background:rgba(255,214,102,.06);border:1px solid rgba(255,214,102,.18)}
.lb-vs b{font-size:30px;font-weight:600;color:#ffd76a}
.lb-vs small{font-size:12.5px;color:rgba(233,221,255,.6)}
`;
