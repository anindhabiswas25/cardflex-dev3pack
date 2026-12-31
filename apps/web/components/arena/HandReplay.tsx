"use client";
// CF-104: an animated replay of one finished hand, rebuilt in the browser from
// the public on-chain record (cf-hand-record/2) with the rules engine: the
// same deck and moves the verifier checks. Cards are shown because the hand
// is over and revealed; nothing here is private.
import { PUBLIC_DEMO } from "@/lib/mode";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { rules } from "@card-flex/client-sdk";
import { api, walletNames, whoIs, type ApiHandFull, type Who } from "@/lib/api";
import { cardArt } from "@/lib/cards";
import { CATEGORY_LABEL, sol } from "@/lib/format";
import { metaFor } from "@/lib/lobby";
import { Avatar } from "../Avatar";
import { hashIndex } from "@/lib/format";
import { ArenaShell, Card, CardFace, Note } from "./ArenaShell";

type Rec = { seats: { seat: number; wallet: string }[]; hands: { seat: number; cards: number[] }[]; game: { boot: string; rake_bps: number; rake_cap: string; start_stacks: string[]; actions: string; winners: number[]; payouts: string[] } };
type Step = { text: string; actor: number | null; pot: bigint; stake: bigint; seats: { seat: number; seen: boolean; active: boolean; stack: bigint; bet: bigint }[] };
const REASON = ["last player standing", "show", "pot limit"];
const hexBytes = (h: string) => Uint8Array.from(h.match(/../g) ?? [], (x) => parseInt(x, 16));

/** Every state of the hand, from the deal to the settlement. */
function buildSteps(rec: Rec, cardsBySeat: Map<number, number[]>, nameOf: (seat: number) => string): Step[] | null {
  try {
    const order = rec.seats.map((s) => s.seat);
    const stacks = Array.from({ length: 6 }, (_, i) => BigInt(rec.game.start_stacks[i] ?? "0"));
    const keys = Array.from({ length: 6 }, (_, i) => { const c = cardsBySeat.get(i); return c && c.length === 3 ? rules.handKey(c) : 0; });
    const h = new rules.Hand({ boot: BigInt(rec.game.boot), rakeBps: rec.game.rake_bps, rakeCap: BigInt(rec.game.rake_cap) }, stacks, order, keys);
    const snap = (text: string, actor: number | null): Step => ({
      text, actor, pot: h.pot, stake: h.stake,
      seats: order.map((s) => ({ seat: s, seen: h.seats[s].seen, active: h.seats[s].active, stack: h.seats[s].stack, bet: h.seats[s].contributed })),
    });
    const out: Step[] = [snap(`Cards dealt to ${order.length} players · everyone pays the boot`, null)];
    for (const b of hexBytes(rec.game.actions)) {
      const [seat, a] = rules.decodeAction(b, h);
      const who = nameOf(seat);
      const blind = !h.seats[seat].seen;
      const text =
        a.kind === "see" ? `${who} looks at their cards`
          : a.kind === "chaal" ? `${who} ${blind ? "bets blind" : "bets"} ${sol(a.amount)} SOL`
            : a.kind === "pack" ? `${who} packs`
              : a.kind === "show" ? `${who} calls a Show`
                : a.kind === "sideShow" ? `${who} asks for a Side Show`
                  : a.kind === "respond" ? `${who} ${a.accept ? "accepts" : "declines"} the Side Show`
                    : `${who} ran out of time and packs`;
      h.apply(seat, a);
      out.push(snap(text, seat));
    }
    return out;
  } catch { return null; }
}

export function HandReplay({ table, hand }: { table: string; hand: string }) {
  const [full, setFull] = useState<ApiHandFull | null | undefined>(undefined);
  const [names, setNames] = useState<Map<string, Who>>(new Map());
  const [i, setI] = useState(0);
  const [playing, setPlaying] = useState(true);
  useEffect(() => { walletNames().then(setNames); api.hand(table, hand).then(setFull); }, [table, hand]);
  const rec = full?.record as Rec | undefined;
  const nameOf = (seat: number) => { const w = rec?.seats.find((s) => s.seat === seat)?.wallet; return w ? whoIs(names, w).name : `Seat ${seat + 1}`; };
  // Cards: rebuilt from the revealed deck by the indexer's verifier (per seat).
  const cardsBySeat = useMemo(() => new Map((full?.seats ?? []).map((s) => [s.seat, s.cards])), [full]);
  const steps = useMemo(() => (rec ? buildSteps(rec, cardsBySeat, nameOf) : null), [rec, names, cardsBySeat]); // eslint-disable-line react-hooks/exhaustive-deps
  const last = steps ? steps.length : 0; // index `last` = the result
  useEffect(() => {
    if (!playing || !steps) return;
    if (i >= last) { setPlaying(false); return; }
    const t = setTimeout(() => setI((x) => x + 1), i === 0 ? 1600 : 1300);
    return () => clearTimeout(t);
  }, [playing, i, steps, last]);

  const shell = (title: string, body: React.ReactNode) => <ArenaShell eyebrow={`Hand replay · ${metaFor(table).name}`} title={title}>{body}</ArenaShell>;
  if (full === undefined) return shell("Loading…", <Note>Reading the hand from the indexer…</Note>);
  if (full === null || !rec) return shell("Hand not found", <Note>This hand isn&apos;t indexed (yet). <Link href={`/verify/${table}/${hand}`}>Verify it directly →</Link></Note>);
  if (!steps) return shell(`Hand #${hand}`, <Note>This record can&apos;t be replayed here; <Link href={`/verify/${table}/${hand}`}>verify it →</Link></Note>);

  const done = i >= last;
  const step = steps[Math.min(i, last - 1)];
  const winners = rec.game.winners;
  const reason = REASON[Number((full.record as { game: { end_reason: number } }).game.end_reason)] ?? full.endReason;
  const cardsOf = (seat: number) => cardsBySeat.get(seat) ?? [];
  return (
    <ArenaShell eyebrow={`Hand replay · ${metaFor(table).name}`} small={`HAND #${hand}`} title={winners.map(nameOf).join(" & ") + " won"} intro={<>Rebuilt in your browser from the public Solana record: the same deck and the same moves the verifier checks. {full.verified ? <b className="is-up">✓ Verified on Solana</b> : <b className="is-down">Not verified</b>}</>} tone="amethyst">
      <Card className="rp-stage" testid="replay">
        <div className="rp-table">
          <div className="rp-felt">
            <span className="rp-pot"><small>{done ? "POT PLAYED FOR" : "POT"}</small>{sol(done ? step.seats.reduce((t, x) => t + x.bet, 0n) : step.pot)} SOL</span>
            <span className="rp-line" key={i}>{done ? `${winners.map(nameOf).join(" & ")} won by ${reason}` : step.text}</span>
          </div>
          <div className="rp-seats">
            {step.seats.map((s) => {
              const wallet = rec.seats.find((x) => x.seat === s.seat)?.wallet ?? "";
              const who = whoIs(names, wallet);
              const win = done && winners.includes(s.seat);
              const cards = cardsOf(s.seat);
              const faceUp = s.seen || done;
              return (
                <div key={s.seat} className={`rp-seat ${step.actor === s.seat && !done ? "is-acting" : ""} ${!s.active && !done ? "is-packed" : ""} ${win ? "is-win" : ""}`} data-testid={`replay-seat-${s.seat}`}>
                  <Avatar name={who.name} index={hashIndex(wallet)} size={52} set="arena" />
                  <b>{who.name} {who.kind !== "human" && <em className={`ar-tag ${who.kind === "bot" ? "is-bot" : ""}`}>{who.kind === "bot" ? "BOT" : "AI"}</em>}</b>
                  <div className="rp-cards">
                    {cards.length === 3 ? cards.map((c) => <CardFace key={c} src={faceUp ? cardArt(c) : "/cards/back-amethyst.webp"} alt="" size={34} />) : <small>cards not shown</small>}
                  </div>
                  <small>{!s.active && !done ? "packed" : s.seen ? "seen" : "blind"} · bet {sol(s.bet)}</small>
                  {done && cards.length === 3 && <small className="rp-cat">{CATEGORY_LABEL[rules.categoryOf(cards)] ?? ""}</small>}
                </div>
              );
            })}
          </div>
        </div>
        <div className="rp-controls">
          <button className="ar-btn" onClick={() => { setPlaying(false); setI(0); }} aria-label="Back to the deal">⏮</button>
          <button className="ar-btn" onClick={() => { setPlaying(false); setI((x) => Math.max(0, x - 1)); }} aria-label="Previous move">◀</button>
          <button className="ar-btn is-gold" onClick={() => { if (done) setI(0); setPlaying((p) => !p || done); }} data-testid="replay-play">{playing && !done ? "❚❚ Pause" : done ? "↻ Replay" : "▶ Play"}</button>
          <button className="ar-btn" onClick={() => { setPlaying(false); setI((x) => Math.min(last, x + 1)); }} aria-label="Next move">▶</button>
          <button className="ar-btn" onClick={() => { setPlaying(false); setI(last); }} aria-label="Jump to the result">⏭</button>
          <span className="rp-count">{done ? "result" : `move ${i} / ${last - 1}`}</span>
        </div>
      </Card>
      <div className="ar-grid is-2">
        <Card title="Moves">
          <ol className="rp-moves">
            {steps.map((s, n) => (
              <li key={n} className={n === Math.min(i, last - 1) && !done ? "is-on" : ""}><button onClick={() => { setPlaying(false); setI(n); }}>{n === 0 ? "Deal" : `${n}.`}</button>{s.text}</li>
            ))}
            <li className={done ? "is-on" : ""}><button onClick={() => { setPlaying(false); setI(last); }}>End</button>{winners.map(nameOf).join(" & ")} won {reason} · paid {winners.map((w) => sol(rec.game.payouts[w] ?? "0")).join(" + ")} SOL</li>
          </ol>
        </Card>
        <Card title="Check it yourself" sub="cf-hand-record/2">
          <Note>The deck comes from every player&apos;s salt plus MagicBlock&apos;s VRF, shuffled {PUBLIC_DEMO ? "by the program" : "inside the TEE"}. After the hand it is revealed on Solana, so anyone can rebuild the deck, the deal and this replay, and check them against the commitments made before the deal.</Note>
          <div className="ar-acts" style={{ marginTop: 14 }}>
            <Link className="ar-btn is-gold" href={`/verify/${table}/${hand}`}>Open the full verification</Link>
          </div>
        </Card>
      </div>
      <style>{CSS}</style>
    </ArenaShell>
  );
}

const CSS = `
.rp-stage{margin-top:20px;padding:14px}
.rp-table{position:relative;border-radius:24px;padding:18px;background:radial-gradient(70% 60% at 50% 45%,rgba(120,40,200,.35),transparent 70%),url(/boards/amethyst-hall.webp) center/cover;overflow:hidden}
.rp-felt{display:grid;justify-items:center;gap:8px;margin:6px auto 18px;padding:16px 18px;max-width:520px;border-radius:999px;background:radial-gradient(ellipse at center,rgba(40,60,190,.7),rgba(20,20,90,.85));border:3px solid rgba(214,120,255,.55);box-shadow:0 0 40px rgba(190,70,255,.35),inset 0 0 30px rgba(0,0,0,.45)}
.rp-pot{display:grid;justify-items:center;font-size:22px;font-weight:700;color:#ffd76a}
.rp-pot small{font-size:10px;letter-spacing:3px;color:rgba(255,233,163,.7)}
.rp-line{font-size:15px;font-weight:600;text-align:center;animation:ar-rise .35s cubic-bezier(.2,.8,.2,1) both}
.rp-seats{display:flex;flex-wrap:wrap;justify-content:center;gap:12px}
.rp-seat{display:grid;justify-items:center;gap:5px;min-width:130px;padding:10px 12px;border-radius:20px;background:rgba(10,4,24,.72);border:1px solid rgba(255,255,255,.1);transition:transform .25s,border-color .25s,opacity .25s}
.rp-seat b{font-size:13px;font-weight:600;white-space:nowrap}
.rp-seat small{font-size:11px;color:rgba(233,221,255,.6)}
.rp-seat.is-acting{border-color:#ffd76a;transform:translateY(-4px);box-shadow:0 0 22px rgba(255,214,102,.35)}
.rp-seat.is-packed{opacity:.45}
.rp-seat.is-win{border-color:#5cf09a;box-shadow:0 0 26px rgba(92,240,154,.35)}
.rp-cat{color:#ffd76a !important;font-weight:600}
.rp-cards{display:flex;gap:3px;min-height:48px;align-items:center}
.rp-controls{display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:8px;margin-top:12px}
.rp-count{font-size:12px;color:rgba(233,221,255,.55);min-width:90px;text-align:center}
.rp-moves{display:grid;gap:4px;max-height:360px;overflow:auto}
.rp-moves li{display:flex;gap:10px;align-items:center;padding:6px 8px;border-radius:12px;font-size:13.5px;color:rgba(233,221,255,.8)}
.rp-moves li.is-on{background:rgba(255,214,102,.1);color:#fff}
.rp-moves button{flex-shrink:0;min-width:44px;padding:3px 8px;border-radius:9px;border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.04);color:#ffd76a;font:600 11.5px var(--font-outfit),system-ui;cursor:pointer}
`;
