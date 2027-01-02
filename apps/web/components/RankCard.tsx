"use client";

// The rank card (CF-114): a collector card for one wallet, in three sizes.
// large = the full card, small = podium and teasers, row = a leaderboard <tr>.
// Everything on it is real text; the art is decoration. The card is drawn in
// em, so `--rc-w` (its width) scales all of it.
import Link from "next/link";
import { useEffect, useRef } from "react";
import type { ApiCardHand, ApiProfile, LevelName } from "@/lib/api";
import { cardArt } from "@/lib/cards";
import { short } from "@/lib/format";
import { characterOf, count, frameOf, percent, periodText, playerPath, type Period } from "@/lib/rank";
import { Avatar } from "./Avatar";
import { Gloss } from "./Gloss";

export type RankCardData = {
  wallet: string; rank: number | null; points: number; level: LevelName;
  /** Counted hands and the win rate over them (ADR 0009). */
  hands: number; winRate: number;
  /** Large card only: whose rank it is among how many, and the best hand. */
  period?: Period; moved?: number | null;
  best?: ApiCardHand | null;
  profile?: Pick<ApiProfile, "name" | "avatar"> | null;
};
/** Long names get smaller letters, so they fit the card. */
const nameSize = (name: string) => `${Math.min(1.95, 24 / name.length)}em`;
type Props = { card: RankCardData; size?: "large" | "small"; you?: boolean };

const FRAME_CLASS: Record<LevelName, string> = { Rookie: "wood", Bluffer: "bronze", Captain: "silver", Queen: "gold", King: "royal" };

/** Tilt and light follow the mouse. Nothing on touch screens or with reduced motion. */
function useTilt() {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || !matchMedia("(hover:hover) and (pointer:fine)").matches || matchMedia("(prefers-reduced-motion:reduce)").matches) return;
    const move = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      const x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
      el.style.setProperty("--rx", `${(0.5 - y) * 14}deg`);
      el.style.setProperty("--ry", `${(x - 0.5) * 16}deg`);
      el.style.setProperty("--lx", `${x * 100}%`);
      el.style.setProperty("--ly", `${y * 100}%`);
      el.classList.add("is-lit");
    };
    const leave = () => {
      for (const p of ["--rx", "--ry"]) el.style.removeProperty(p);
      el.classList.remove("is-lit");
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerleave", leave);
    return () => { el.removeEventListener("pointermove", move); el.removeEventListener("pointerleave", leave); };
  }, []);
  return ref;
}

/** "▲ 3": places gained (or lost) in the last 7 days. */
export const Moved = ({ by }: { by: number }) => <em className={`rc-moved ${by > 0 ? "is-up" : "is-down"}`}><span aria-hidden>{by > 0 ? "▲" : "▼"} {Math.abs(by)}</span><span className="sr-only">{by > 0 ? "up" : "down"} {Math.abs(by)}</span></em>;

export function RankCard({ card, size = "large", you }: Props) {
  const tilt = useTilt();
  const c = characterOf(card.wallet, card.profile), champion = card.rank === 1, best = card.best, name = card.profile?.name;
  return (
    <article
      ref={tilt}
      className={`rc is-${size} f-${champion ? "champion" : FRAME_CLASS[card.level]}`}
      style={{ "--c1": c.light, "--c2": c.deep } as React.CSSProperties}
      aria-label={`Rank card of ${name ?? short(card.wallet)}`}
      data-testid="rank-card"
    >
      <div className="rc-tilt">
        <div className="rc-in">
          <div className="rc-art" aria-hidden>
            <span className="rc-pic"><Avatar name="" index={c.index} size={256} /></span>
          </div>
          <div className="rc-plate">
            {name ? <h3 className="is-name" style={{ fontSize: nameSize(name) }}>{name}</h3> : <h3>{card.level}</h3>}
            <p className="rc-who"><span title={card.wallet}>{name && `${card.level} · `}{short(card.wallet)}</span>{you && <b>You</b>}</p>
            {size === "large" && card.period && (
              <p className="rc-place">{card.rank ? `#${count(card.rank)} ${periodText(card.period)}` : "No rank yet"}{!!card.moved && <Moved by={card.moved} />}</p>
            )}
            <dl>
              <div><dt>Points</dt><dd>{count(card.points)}</dd></div>
              <div><dt>Hands</dt><dd>{count(card.hands)}</dd></div>
              <div><dt>Win rate</dt><dd>{card.hands ? percent(card.winRate) : "–"}</dd></div>
            </dl>
            {size === "large" && (
              <div className="rc-best">
                {best && <span className="rc-cards">{best.cardIds.map((id, i) => <img key={id} src={cardArt(id)} alt={best.cards[i]} width={300} height={440} />)}</span>}
                <span><small>Best hand</small><b>{best?.handRank ?? "None yet"}</b></span>
              </div>
            )}
          </div>
          <i className="rc-shine" aria-hidden />
        </div>
        <span className={`rc-rank ${card.rank ? "" : "is-none"}`}>
          {card.rank ? <><span className="sr-only">Rank </span><span style={{ fontSize: `${Math.min(1, 2.5 / String(card.rank).length)}em` }}><Gloss>{`#${card.rank}`}</Gloss></span></> : "Unranked"}
        </span>
        {champion && <svg className="rc-crown" viewBox="0 0 64 44" aria-hidden><path d="M6 38 2 10l16 11L32 3l14 18 16-11-4 28Z" fill="#ffc61a" stroke="#1c0620" strokeWidth="4" strokeLinejoin="round" /><circle cx="32" cy="27" r="4.5" fill="#e0245e" stroke="#1c0620" strokeWidth="2" /></svg>}
      </div>
      <style href="rank-card" precedence="default">{CSS}</style>
    </article>
  );
}

/** No hands yet, and the sample for visitors without a wallet. `of`: whose card it is. */
export function EmptyRankCard({ wallet, size = "large", of = "you" }: { wallet?: string; size?: "large" | "small"; of?: "you" | "player" | "offline" }) {
  const tilt = useTilt();
  return (
    <article ref={tilt} className={`rc is-${size} is-empty f-gold`} aria-label={of === "you" ? "Your rank card, still empty" : of === "player" ? "Rank card, still empty" : "Rank card, not loaded"} data-testid="rank-card-empty">
      <div className="rc-tilt">
        <div className="rc-in">
          <div className="rc-art" aria-hidden>
            <svg className="rc-ghost" viewBox="0 0 200 200">
              <path d="M12 200c0-52 38-84 88-84s88 32 88 84Z" fill="#1c0620" />
              <circle cx="100" cy="66" r="58" fill="#1c0620" />
              <path d="M79 52c2-15 12-22 23-22 14 0 24 8 24 20 0 17-22 18-22 33" fill="none" stroke="#ffc61a" strokeWidth="13" strokeLinecap="round" />
              <circle cx="103.500" cy="102" r="8" fill="#ffc61a" />
            </svg>
          </div>
          <div className="rc-plate">
            <h3>{of === "you" ? "You?" : "Player"}</h3>
            {wallet && <p className="rc-who"><span title={wallet}>{short(wallet)}</span></p>}
            <p className="rc-call">{of === "you" ? "Play your first hand" : of === "player" ? "No hands yet" : "Can't be reached now"}</p>
          </div>
          <i className="rc-shine" aria-hidden />
        </div>
        <span className="rc-rank"><span className="sr-only">{of === "offline" ? "Rank unknown" : "No rank yet"}</span><span aria-hidden>#?</span></span>
      </div>
      <style href="rank-card" precedence="default">{CSS}</style>
    </article>
  );
}

/** Header for a table of `RankRow`s. */
export function RankHead() {
  return (
    <thead>
      <tr><th scope="col">Rank</th><th scope="col">Player</th><th scope="col">Level</th><th scope="col">Points</th><th scope="col" className="rr-hands">Hands</th><th scope="col" className="rr-rate">Win rate</th></tr>
    </thead>
  );
}
/** The table-row size. */
export function RankRow({ card, you }: { card: RankCardData; you?: boolean }) {
  const f = frameOf(card.level, card.rank), dot = frameOf(card.level, null);
  return (
    <tr className={`rr ${you ? "is-you" : ""}`} data-testid={you ? "rank-row-you" : "rank-row"}>
      <td className="rr-rank">{card.rank ? `#${card.rank}` : "–"}</td>
      <td>
        <Link href={playerPath(card.wallet)} className="rr-who">
          <span className="rr-pic" aria-hidden style={{ background: `linear-gradient(150deg,${f.light},${f.base} 45%,${f.dark})` }}><Avatar name="" index={characterOf(card.wallet, card.profile).index} size={36} /></span>
          <span className="rr-name">{card.profile?.name ?? short(card.wallet)}{card.profile?.name && <small>{short(card.wallet)}</small>}</span>
          {you && <b>You</b>}
        </Link>
      </td>
      <td className="rr-level"><span><i style={{ background: `linear-gradient(150deg,${dot.light},${dot.base} 45%,${dot.dark})` }} aria-hidden />{card.level}</span></td>
      <td className="rr-points">{count(card.points)}</td>
      <td className="rr-hands">{count(card.hands)}</td>
      <td className="rr-rate">{card.hands ? percent(card.winRate) : "–"}</td>
    </tr>
  );
}

const CSS = `
@property --rc-a{syntax:"<angle>";inherits:true;initial-value:0deg}
.rc{--rc-w:320px;position:relative;flex:none;width:var(--rc-w);font-size:calc(var(--rc-w) / 20);font-family:var(--font-outfit),system-ui,sans-serif;color:#fff;perspective:60em}
.rc.is-small{--rc-w:200px}
.rc h3,.rc p,.rc dl,.rc dd{margin:0}
.rc-tilt{position:relative;transform:rotateX(var(--rx,0deg)) rotateY(var(--ry,0deg));transition:transform .25s ease-out;border-radius:1.5em;padding:.62em;background:var(--frame);
  box-shadow:0 0 0 .28em #1c0620,0 1.1em 2em rgba(0,0,0,.5),inset 0 .1em .1em rgba(255,255,255,.55),inset 0 -.14em .16em rgba(0,0,0,.35)}
.f-wood{--frame:repeating-linear-gradient(97deg,rgba(45,20,6,.3) 0 .08em,transparent .08em .5em,rgba(45,20,6,.16) .5em .62em,transparent .62em 1.15em),linear-gradient(150deg,#c98f58,#8a5630 45%,#54301a)}
.f-bronze{--frame:linear-gradient(150deg,#ffcf9c,#c9772f 30%,#f0a765 52%,#9c5218 75%,#7a3c10)}
.f-silver{--frame:linear-gradient(150deg,#fff,#b4bfd2 30%,#f3f6fb 52%,#8d98b0 75%,#67718a)}
.f-gold{--frame:linear-gradient(150deg,#fff3a8,#ffb81f 30%,#ffe98a 52%,#e88f00 75%,#c96f00)}
.f-royal{--frame:linear-gradient(150deg,#ffe9a3 0 6%,#8a3cf0 24%,#c79bff 48%,#5a1cc4 70%,#3d0f8c 92%,#ffc61a)}
.f-champion{--frame:conic-gradient(from var(--rc-a),#ffc61a,#fffbd6,#ffb000,#e07a00,#ffe066,#fff,#ffb000,#e07a00,#ffc61a);animation:rc-spin 6s linear infinite}
.f-champion .rc-tilt{box-shadow:0 0 0 .28em #1c0620,0 0 3em rgba(255,190,40,.55),0 1.1em 2em rgba(0,0,0,.5),inset 0 .1em .1em rgba(255,255,255,.7)}
@keyframes rc-spin{to{--rc-a:360deg}}
.rc-in{position:relative;overflow:hidden;border-radius:1em;background:#1c0620;box-shadow:0 0 0 .12em rgba(28,6,32,.55)}

/* art: the avatar is 256px, so it's framed and never drawn larger than that */
.rc-art{position:relative;display:grid;place-items:center;height:14.6em;border-bottom:.28em solid #ffb81f;
  background:radial-gradient(circle at 50% 46%,rgba(255,255,255,.5),transparent 55%),repeating-conic-gradient(from 4deg at 50% 50%,rgba(255,255,255,.13) 0 10deg,transparent 10deg 20deg),linear-gradient(165deg,var(--c1,#ffe07a),var(--c2,#f0a010))}
.rc-pic{display:block;width:min(11.9em,256px);aspect-ratio:1;padding:.38em;border-radius:1.9em;background:var(--frame);box-shadow:0 0 0 .2em #1c0620,0 .8em 1.4em rgba(0,0,0,.4)}
.rc-pic img{width:100% !important;height:100% !important;border-radius:1.55em !important;box-shadow:none !important}
.rc-ghost{align-self:end;width:12.6em;height:auto;display:block}

.rc-plate{display:grid;justify-items:center;gap:.35em;padding:.75em .8em .85em;text-align:center}
.rc h3{font-size:1.95em;font-weight:800;line-height:1;letter-spacing:.01em;text-transform:uppercase}
.rc h3.is-name{text-transform:none;line-height:1.1;white-space:nowrap}
.rc-place{font-size:max(.85em,11.5px);font-weight:600}
.rc-moved{margin-left:.5em;font-style:normal;font-weight:800}
.rc-moved.is-up{color:#6ff0a4}
.rc-moved.is-down{color:#ff97a4}
.rc-who{white-space:nowrap;display:flex;align-items:center;gap:.45em;color:#ffc61a;font-weight:600;font-size:max(.95em,12px)}
.rc-who b,.rr-who b{padding:.1em .55em;border-radius:1em;background:#ffc61a;color:#1c0620;font-size:.78em;font-weight:800}
.rc dl{display:grid;grid-template-columns:repeat(3,1fr);width:100%;margin-top:.2em}
.rc dl > div{display:flex;flex-direction:column-reverse;padding:0 .2em}
.rc dl > div + div{border-left:1px solid rgba(255,255,255,.16)}
.rc dt{font-size:max(.68em,10.5px);color:#d9c9ea;white-space:nowrap}
.rc dd{font-size:1.25em;font-weight:800;line-height:1.15;font-variant-numeric:tabular-nums}
.rc-best{display:flex;align-items:center;justify-content:center;gap:.9em;width:100%;min-height:3.9em;margin-top:.2em;padding-top:.55em;border-top:1px solid rgba(255,255,255,.16);text-align:left}
.rc-best > span:last-child{display:grid}
.rc-best small{font-size:max(.68em,10.5px);color:#d9c9ea}
.rc-best b{font-size:max(.95em,12px);font-weight:800;line-height:1.15}
.rc-cards{display:flex}
.rc-cards img{width:2.35em;height:auto;border-radius:.2em;filter:drop-shadow(0 .1em .2em rgba(0,0,0,.6))}
.rc-cards img + img{margin-left:-.45em}
.rc-call{color:#ffc61a;font-size:max(1.05em,13px);font-weight:600;padding:.3em 0 1.1em}
.is-empty .rc-plate{padding-top:1.1em}

/* rank badge on the corner */
.rc-rank{position:absolute;z-index:2;left:-.55em;top:-.55em;display:grid;place-items:center;width:5em;height:5em;border-radius:50%;background:radial-gradient(circle at 35% 28%,#fff,#fff 45%,#e4daf0);border:.38em solid #1c0620;box-shadow:0 .3em .7em rgba(0,0,0,.45);white-space:nowrap}
.rc-rank .gloss{font-size:1.72em;letter-spacing:.03em}
.rc-rank .gloss::before{-webkit-text-stroke-width:.27em}
.rc-rank.is-none{width:auto;height:auto;padding:.42em 1em;border-radius:2em;font-size:max(.92em,11px);font-weight:800;color:#1c0620}
.is-empty .rc-rank{background:#ffc61a;color:#1c0620;font-weight:800}
.is-empty .rc-rank > span:last-child{font-size:2em;line-height:1}
.rc-crown{position:absolute;z-index:3;right:1.1em;top:-1.9em;width:4.6em;transform:rotate(9deg);filter:drop-shadow(0 .2em .3em rgba(0,0,0,.45))}

/* glossy reflection, plus a light under the mouse */
.rc-shine{position:absolute;inset:0;pointer-events:none;background:linear-gradient(112deg,transparent 18%,rgba(255,255,255,.2) 18.2% 31%,transparent 31.2% 36%,rgba(255,255,255,.12) 36.2% 41%,transparent 41.2%)}
.rc-shine::after{content:"";position:absolute;inset:0;opacity:0;transition:opacity .25s;background:radial-gradient(circle at var(--lx,50%) var(--ly,50%),rgba(255,255,255,.34),transparent 46%);mix-blend-mode:screen}
.rc.is-lit .rc-shine::after{opacity:1}

/* small */
.is-small h3{font-size:1.9em}
.is-small .rc-rank{width:5.4em;height:5.4em}
.is-small .rc-rank.is-none{width:auto;height:auto}
.is-small dl{margin-top:.3em}
.is-small dd{font-size:1.4em}

@media (prefers-reduced-motion:reduce){.rc-tilt{transition:none}.f-champion{animation:none !important}}

`;
