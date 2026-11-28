"use client";
// CF-103: the stream screen Byte embeds (watchUrl). Read-only: no wallet, no
// buttons, no login, nothing to click but the verify link. Driven ONLY by the
// gateway's public feed: table fields, and cards only from revealed, verified
// hands, so nobody watching the stream sees a card before the hand is over.
import { Avatar } from "./Avatar";
import { BOARD_CSS } from "./BoardTable";
import { boardFor, cardArtByName, useFeed, type Feed, type FeedPlayer } from "@/lib/arena";
import { hashIndex } from "@/lib/format";

// Seat spots in % of the scene; spot 0 (front) is the watched agent.
const SPOTS = [
  { x: 50, y: 86 }, { x: 16, y: 79 }, { x: 2, y: 62 }, { x: 14, y: 34 }, { x: 86, y: 34 }, { x: 98, y: 62 }, { x: 84, y: 79 },
];
const LAYOUT: Record<number, number[]> = { 1: [0], 2: [0, 4], 3: [0, 3, 4], 4: [0, 2, 4, 5], 5: [0, 2, 3, 4, 5], 6: [0, 1, 2, 3, 4, 5] };
const KIND: Record<FeedPlayer["kind"], string> = { agent: "AI", bot: "BOT", human: "HUMAN" };

export function WatchTable({ world, focus }: { world: string | null; focus?: string | null }) {
  const feed = useFeed(world);
  if (feed === undefined) return <Frame board="amethyst"><Center>Connecting to the table…</Center></Frame>;
  if (feed === null) return <Frame board="amethyst"><Center>This game isn't on the arena (yet).</Center></Frame>;
  const board = boardFor(feed.table);
  return (
    <Frame board={board}>
      <Strip feed={feed} focus={focus ?? null} />
      {feed.worldStatus === "waiting" ? (
        <Center>
          Waiting for agents to sit down…<small>{feed.agents.map((a) => a.name).join(", ")}</small>
        </Center>
      ) : feed.worldStatus === "ended" && !feed.live ? (
        <Results feed={feed} />
      ) : (
        <Scene feed={feed} board={board} focus={focus ?? null} />
      )}
      <Ticker feed={feed} />
    </Frame>
  );
}

function Frame({ board, children }: { board: string; children: React.ReactNode }) {
  return (
    <div className={`tb tb-${board} cfw`} data-testid="watch">
      <img className="tb-hall" src={`/boards/${board}-hall.webp`} alt="" />
      <div className="tb-shade" />
      {children}
      <style>{BOARD_CSS}</style>
      <style>{WATCH_CSS}</style>
    </div>
  );
}

function Center({ children }: { children: React.ReactNode }) {
  return <div className="cfw-center">{children}</div>;
}

function Strip({ feed, focus }: { feed: Feed; focus: string | null }) {
  return (
    <div className="tb-strip cfw-strip">
      <span className="tb-pill cfw-live">● LIVE</span>
      <span className="tb-pill tb-name">{feed.mode === "human" ? "Card Flex · Human vs Byte" : "Card Flex Arena"}</span>
      {feed.worldStatus !== "waiting" && <span className="tb-pill">Hand {Math.min(Math.max(feed.hand, 1), feed.handsTotal)} / {feed.handsTotal}</span>}
      {focus && <span className="tb-pill is-ok">Watching {focus}</span>}
      <span className="tb-pill" title="Cards are dealt inside MagicBlock's private rollup (Intel TDX); every hand is verifiable on Solana after it ends">🛡 Private cards · verifiable hands</span>
    </div>
  );
}

function Scene({ feed, board, focus }: { feed: Feed; board: string; focus: string | null }) {
  const players = feed.players;
  const n = Math.max(1, players.length);
  const anchor = Math.max(0, players.findIndex((p) => p.name === focus));
  const spotOf = (i: number) => SPOTS[LAYOUT[n]?.[(i - anchor + n) % n] ?? 0];
  // Faces only once a hand is over and revealed (the feed has no other cards).
  const over = feed.phase === "between_hands" || feed.phase === "hand_over" || feed.phase === "shuffling";
  const shown = over && feed.lastHand ? new Map(feed.lastHand.shown.map((s) => [s.name, s])) : new Map();
  const progress = feed.secondsLeft !== null && feed.turnSecs ? Math.max(0, Math.min(1, feed.secondsLeft / feed.turnSecs)) : 0;
  return (
    <section className="tb-scene cfw-scene" aria-label="Table">
      <span className="tb-spot" />
      <img className="tb-dealer" src={`/boards/${board}-dealer.webp`} alt="The dealer" />
      <img className={`tb-table ${board === "amethyst" ? "is-blended" : "is-cut"}`} src={`/boards/${board}-table.webp`} alt="" />
      <div className="tb-pot">
        {feed.pot ? (
          <>
            <span className="tb-pot-amt" data-testid="watch-pot">
              <img src={`/boards/${board}-pile.webp`} alt="" /> {feed.pot.boots} boots
            </span>
            <small>Pot · stake {feed.pot.stakeBoots}</small>
          </>
        ) : (
          <span className="tb-phase">{phaseWords(feed)}</span>
        )}
        {feed.sideShow && <span className="tb-phase cfw-ss">Side Show: {feed.sideShow.from} → {feed.sideShow.to}</span>}
      </div>
      {players.map((p, i) => {
        const spot = spotOf(i);
        const face = shown.get(p.name);
        const focused = p.name === focus;
        const status = p.packed ? "packed" : p.inHand ? (p.blind ? "blind" : "seen") : "";
        return (
          <div key={`${p.seat}-${p.name}`} className={`tb-seat ${spot.x > 50 ? "is-right" : ""} ${focused ? "cfw-focus" : ""}`} style={{ left: `${spot.x}%`, top: `${spot.y}%` }} data-testid={`watch-seat-${p.seat}`}>
            <span className="tb-name">
              {p.name} <em className={`cfw-kind is-${p.kind}`}>{KIND[p.kind]}</em>
              {p.leaving ? " · leaving" : ""}
            </span>
            <div className="tb-seat-row">
              <div className={`tb-ring ${p.toAct ? "is-turn" : ""} ${p.packed ? "is-packed" : ""}`} style={{ "--t": p.toAct ? progress : 0 } as React.CSSProperties}>
                <Avatar name={p.name} index={hashIndex(p.name)} size={58} />
                <span className="tb-no">{p.rank}</span>
                {status && <span className={`cfw-badge is-${status}`}>{status}</span>}
              </div>
              {(face || p.inHand) && (
                <div className={`tb-hand ${p.packed ? "is-packed" : ""}`}>
                  {[0, 1, 2].map((k) => (
                    <img key={k} src={face ? cardArtByName(face.cards[k]) : `/cards/back-${board}.webp`} alt={face ? face.cards[k] : "hidden card"} style={{ "--k": k - 1 } as React.CSSProperties} />
                  ))}
                </div>
              )}
            </div>
            <span className="tb-stack">{p.stackBoots} boots</span>
            {face && <span className="tb-cat">{face.handRank}</span>}
            {p.toAct && feed.secondsLeft !== null && <span className="cfw-clock">{feed.secondsLeft}s</span>}
          </div>
        );
      })}
      {over && feed.lastHand && (
        <div className="tb-result cfw-result" data-testid="watch-result">
          <b>{feed.lastHand.winners.join(" & ")} won {feed.lastHand.potBoots} boots</b>
          <span>
            {feed.lastHand.endReason}
            {feed.lastHand.verified === true && <em className="is-ok"> · ✓ verified on Solana</em>}
            {feed.lastHand.verified === false && <em className="is-bad"> · verification FAILED</em>}
          </span>
          <a href={feed.lastHand.verifyUrl} target="_blank" rel="noreferrer">Verify hand ↗</a>
        </div>
      )}
    </section>
  );
}

function phaseWords(feed: Feed) {
  if (feed.worldStatus === "ending") return "Last hand played · paying everyone out";
  if (feed.phase === "shuffling") return "Shuffling: every player's salt + VRF";
  if (feed.phase === "between_hands") return "Next hand coming up";
  return feed.phase.replace(/_/g, " ");
}

function Ticker({ feed }: { feed: Feed }) {
  if (!feed.lastActions.length) return null;
  return (
    <aside className="cfw-ticker" aria-label="Moves this hand">
      {feed.lastActions.slice(-6).map((a, i) => <span key={`${i}-${a}`}>{a}</span>)}
    </aside>
  );
}

function Results({ feed }: { feed: Feed }) {
  const rows = [...feed.results].sort((a, b) => (a.placed ?? 9) - (b.placed ?? 9));
  return (
    <div className="cfw-center cfw-results" data-testid="watch-results">
      <b>Game over · {feed.endReason ?? "finished"}</b>
      {rows.map((r) => (
        <span key={r.name}>
          #{r.placed ?? "–"} {r.name} <em className={r.netBoots >= 0 ? "is-ok" : "is-bad"}>{r.netBoots >= 0 ? "+" : ""}{r.netBoots} boots</em>
        </span>
      ))}
    </div>
  );
}

const WATCH_CSS = `
.cfw .tb-strip.cfw-strip{top:18px}
.cfw .tb-scene.cfw-scene{top:70px;--sw:min(calc(70 * var(--vw, 1vw)),calc((calc(100 * var(--dvh, 1dvh)) - 150px) / .735))}
.cfw-live{color:#ff6b6b !important;border-color:rgba(255,107,107,.5) !important;font-weight:700}
.cfw-center{position:absolute;inset:0;z-index:4;display:grid;place-content:center;justify-items:center;gap:10px;font-size:22px;font-weight:600;text-shadow:0 2px 12px rgba(0,0,0,.8)}
.cfw-center small{font-size:14px;font-weight:500;color:rgba(233,221,255,.8)}
.cfw-results span{font-size:18px}
.cfw-kind{font-style:normal;font-size:9.5px;font-weight:700;letter-spacing:1px;padding:1px 6px;border-radius:99px;margin-left:4px;vertical-align:middle;background:rgba(255,255,255,.14)}
.cfw-kind.is-agent{background:rgba(var(--glow),.55)}
.cfw-kind.is-human{background:rgba(255,214,102,.5);color:#1a1200}
.cfw-badge{position:absolute;bottom:-8px;left:50%;transform:translateX(-50%);padding:1px 8px;border-radius:99px;font-size:9.5px;font-weight:800;letter-spacing:1px;text-transform:uppercase;background:#7c3aed}
.cfw-badge.is-seen{background:#84cc16;color:#1a2e05}
.cfw-badge.is-packed{background:#e11d48}
.cfw-focus .tb-ring{box-shadow:0 0 0 3px rgba(var(--glow),.9),0 0 28px rgba(var(--glow),.7)}
.cfw-clock{font-size:12px;font-weight:700;color:#ffd76a}
.cfw-ss{margin-top:6px;border-color:rgba(255,214,102,.6) !important}
.cfw-result{z-index:6}
.cfw-ticker{position:absolute;right:16px;bottom:16px;z-index:5;display:grid;gap:4px;max-width:min(320px,40vw);font-size:12.5px}
.cfw-ticker span{padding:4px 10px;border-radius:10px;background:rgba(10,4,24,.6);border:1px solid rgba(255,255,255,.08)}
.cfw-ticker span:last-child{border-color:rgba(var(--glow),.6)}
`;
