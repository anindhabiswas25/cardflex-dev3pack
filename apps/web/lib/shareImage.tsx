// Pictures of a rank card made on the server (CF-114): the 1200x630 link
// preview and the card as a PNG. Same look as components/RankCard.tsx, drawn
// again because the image renderer (next/og, part of Next) knows only flex
// boxes, TTF fonts and PNG art. Files: apps/web/assets/share.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import type { ApiCard } from "./api";
import { cardRank, cardSuit } from "./cards";
import { short } from "./format";
import { characterOf, count, frameOf, isWallet, percent, plural } from "./rank";
import { serverCard } from "./serverCard";

const INK = "#1c0620", GOLD = "#ffc61a", RED = "#d11f35";
const asset = (f: string) => readFile(join(process.cwd(), "assets/share", f));
const png = async (f: string) => `data:image/png;base64,${(await asset(f)).toString("base64")}`;
const svg = (body: string, w: number, h: number) => `data:image/svg+xml;base64,${Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`).toString("base64")}`;
let fontsP: Promise<{ name: string; data: Buffer; weight: 500 | 700 | 900 }[]> | null = null;
const fonts = () => (fontsP ??= Promise.all(([500, 700, 900] as const).map(async (weight) => ({ name: "Outfit", data: await asset(`Outfit-${weight}.ttf`), weight }))));

const RAYS = svg(Array.from({ length: 18 }, (_, i) => {
  const at = (deg: number) => `${100 + 160 * Math.cos((deg * Math.PI) / 180)} ${100 + 160 * Math.sin((deg * Math.PI) / 180)}`;
  return `<path d="M100 100 L${at(i * 20)} L${at(i * 20 + 10)}Z" fill="#fff" fill-opacity=".13"/>`;
}).join(""), 200, 200);
const GHOST = svg(`<path d="M12 200c0-52 38-84 88-84s88 32 88 84Z" fill="${INK}"/><circle cx="100" cy="66" r="58" fill="${INK}"/><path d="M79 52c2-15 12-22 23-22 14 0 24 8 24 20 0 17-22 18-22 33" fill="none" stroke="${GOLD}" stroke-width="13" stroke-linecap="round"/><circle cx="103.5" cy="102" r="8" fill="${GOLD}"/>`, 200, 200);
const CROWN = svg(`<path d="M6 38 2 10l16 11L32 3l14 18 16-11-4 28Z" fill="${GOLD}" stroke="${INK}" stroke-width="4" stroke-linejoin="round"/><circle cx="32" cy="27" r="4.5" fill="#e0245e" stroke="${INK}" stroke-width="2"/>`, 64, 44);
const SUITS = [
  '<circle cx="50" cy="28" r="20"/><circle cx="28" cy="56" r="20"/><circle cx="72" cy="56" r="20"/><path d="M50 45 62 94H38Z"/>',
  '<path d="M50 4 86 50 50 96 14 50Z"/>',
  '<path d="M50 92C10 62 4 42 10 26 18 6 42 8 50 28 58 8 82 6 90 26c6 16 0 36-40 66Z"/>',
  '<path d="M50 4C88 34 96 50 90 64c-6 13-24 14-34 4l6 26H38l6-26c-10 10-28 9-34-4-6-14 2-30 40-60Z"/>',
];
const RANKS: Record<number, string> = { 11: "J", 12: "Q", 13: "K", 14: "A" };

/** Glossy letters: dark rim, white rim, then the gradient on top. */
function Gloss({ text, size, blue }: { text: string; size: number; blue?: boolean }) {
  const layer = { position: "absolute" as const, left: 0, top: 0, whiteSpace: "nowrap" as const };
  return (
    <div style={{ display: "flex", position: "relative", fontSize: size, fontWeight: 900, lineHeight: 1 }}>
      <div style={{ ...layer, color: INK, WebkitTextStroke: `${size * 0.3}px ${INK}`, top: size * 0.04 }}>{text}</div>
      <div style={{ ...layer, color: "#fff", WebkitTextStroke: `${size * 0.1}px #fff` }}>{text}</div>
      <div style={{ whiteSpace: "nowrap", color: "transparent", backgroundClip: "text", backgroundImage: blue ? "linear-gradient(180deg,#63b9ff,#2b92ff 48%,#0a66dc 52%,#0346a8)" : "linear-gradient(180deg,#ffd44a,#ffab12 48%,#f47a00 52%,#d95400)" }}>{text}</div>
    </div>
  );
}

/** Card face with its suit, as one picture (tiny rotated pictures come out broken); the rank is text on top. */
const FACES = SUITS.map((d, i) => svg(`<rect width="100" height="140" rx="13" fill="#fff"/><svg x="27" y="76" width="46" height="46" viewBox="0 0 100 100" fill="${i === 1 || i === 2 ? RED : INK}">${d}</svg>`, 100, 140));
function MiniCard({ id, w }: { id: number; w: number }) {
  const red = cardSuit(id) === 1 || cardSuit(id) === 2;
  return (
    <div style={{ display: "flex", position: "relative", justifyContent: "center", width: w, height: w * 1.4, paddingTop: w * 0.14, marginRight: w * 0.1 }}>
      <img src={FACES[cardSuit(id)]} width={w} height={w * 1.4} style={{ position: "absolute", left: 0, top: 0 }} alt="" />
      <div style={{ display: "flex", fontSize: w * 0.58, fontWeight: 900, lineHeight: 1, color: red ? RED : INK }}>{RANKS[cardRank(id)] ?? String(cardRank(id))}</div>
    </div>
  );
}

const SHOWN = (c: ApiCard | null): c is ApiCard => !!c?.verifiedHands;

/** The card at width `w`; 20 em wide like the one on the page. */
function Card({ wallet, card, pic, w }: { wallet: string; card: ApiCard | null; pic: string; w: number }) {
  const em = w / 20, shown = SHOWN(card), ch = characterOf(wallet);
  // Offline: still this wallet's character, but no numbers we can't check.
  const empty = card !== null && !shown;
  const f = shown ? frameOf(card.level, card.rank) : frameOf("Queen", null);
  const metal = `linear-gradient(150deg,${f.light},${f.base} 30%,${f.light} 52%,${f.base} 72%,${f.dark})`;
  const box = Math.min(11.9 * em, 276), line = "1px solid rgba(255,255,255,.2)";
  const stat = (k: string, v: string, first = false) => (
    <div key={k} style={{ display: "flex", flexDirection: "column", alignItems: "center", flex: 1, borderLeft: first ? "none" : line }}>
      <div style={{ display: "flex", fontSize: 1.35 * em, fontWeight: 900, lineHeight: 1.1 }}>{v}</div>
      <div style={{ display: "flex", fontSize: 0.78 * em, fontWeight: 500, color: "#d9c9ea" }}>{k}</div>
    </div>
  );
  return (
    <div style={{ display: "flex", position: "relative", width: w, height: 29 * em, padding: 0.62 * em, borderRadius: 1.5 * em, backgroundImage: metal, boxShadow: `0 0 0 ${0.28 * em}px ${INK}, 0 ${em}px ${2 * em}px rgba(0,0,0,.45)` }}>
      <div style={{ display: "flex", flexDirection: "column", flex: 1, borderRadius: em, overflow: "hidden", background: INK }}>
        <div style={{ display: "flex", position: "relative", overflow: "hidden", alignItems: empty ? "flex-end" : "center", justifyContent: "center", height: 14.6 * em, borderBottom: `${0.28 * em}px solid #ffb81f`, backgroundImage: empty ? "linear-gradient(165deg,#ffe07a,#f0a010)" : `linear-gradient(165deg,${ch.light},${ch.deep})` }}>
          <img src={RAYS} width={28 * em} height={28 * em} style={{ position: "absolute", left: -4.6 * em, top: -6.7 * em }} alt="" />
          {empty ? <img src={GHOST} width={12.4 * em} height={12.4 * em} alt="" /> : (
            <div style={{ display: "flex", width: box, height: box, padding: 0.38 * em, borderRadius: 1.9 * em, backgroundImage: metal, boxShadow: `0 0 0 ${0.2 * em}px ${INK}` }}>
              <img src={pic} width={box - 0.76 * em} height={box - 0.76 * em} style={{ borderRadius: 1.55 * em }} alt="" />
            </div>
          )}
        </div>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", flex: 1, padding: `0 ${0.7 * em}px`, color: "#fff" }}>
          <div style={{ display: "flex", fontSize: 2.2 * em, fontWeight: 900, lineHeight: 1.05 }}>{shown ? card.level.toUpperCase() : empty ? "YOU?" : "PLAYER"}</div>
          <div style={{ display: "flex", fontSize: 1.1 * em, fontWeight: 700, color: GOLD, marginTop: 0.2 * em }}>{short(wallet)}</div>
          {shown ? (
            <div style={{ display: "flex", width: "100%", marginTop: 0.6 * em }}>{[stat("Points", count(card.points), true), stat("Hands", count(card.countedHands)), stat("Win rate", card.countedHands ? percent(card.winRate) : "–")]}</div>
          ) : <div style={{ display: "flex", fontSize: 1.15 * em, fontWeight: 700, marginTop: 0.8 * em }}>{empty ? "Play your first hand" : "Every hand verified"}</div>}
          {shown && card.bestHand && (
            <div style={{ display: "flex", alignItems: "center", marginTop: 0.6 * em, paddingTop: 0.6 * em, borderTop: line, width: "100%", justifyContent: "center" }}>
              {card.bestHand.cardIds.map((id) => <MiniCard key={id} id={id} w={2 * em} />)}
              <div style={{ display: "flex", flexDirection: "column", marginLeft: 0.5 * em }}>
                <div style={{ display: "flex", fontSize: 0.78 * em, fontWeight: 500, color: "#d9c9ea" }}>Best hand</div>
                <div style={{ display: "flex", fontSize: 1.05 * em, fontWeight: 900 }}>{card.bestHand.handRank}</div>
              </div>
            </div>
          )}
        </div>
      </div>
      <div style={{ display: "flex", position: "absolute", left: 0, top: 0, width: w, height: 29 * em, borderRadius: 1.5 * em, backgroundImage: "linear-gradient(112deg,rgba(255,255,255,0) 18%,rgba(255,255,255,.17) 18.2%,rgba(255,255,255,.17) 31%,rgba(255,255,255,0) 31.2%,rgba(255,255,255,0) 36%,rgba(255,255,255,.1) 36.2%,rgba(255,255,255,.1) 41%,rgba(255,255,255,0) 41.2%)" }} />
      {shown && !card.rank ? (
        <div style={{ display: "flex", position: "absolute", left: -0.5 * em, top: -0.5 * em, padding: `${0.35 * em}px ${em}px`, borderRadius: 3 * em, border: `${0.38 * em}px solid ${INK}`, background: "#fff", color: INK, fontSize: 1.05 * em, fontWeight: 900 }}>Unranked</div>
      ) : (shown || empty) && (
        <div style={{ display: "flex", position: "absolute", left: -0.55 * em, top: -0.55 * em, width: 5.2 * em, height: 5.2 * em, alignItems: "center", justifyContent: "center", borderRadius: 3 * em, border: `${0.38 * em}px solid ${INK}`, background: empty ? GOLD : "#fff" }}>
          {empty ? <div style={{ display: "flex", fontSize: 2.1 * em, fontWeight: 900, color: INK }}>#?</div> : <Gloss text={`#${card!.rank}`} size={1.75 * em * Math.min(1, 3.1 / String(card!.rank).length)} />}
        </div>
      )}
      {shown && card.rank === 1 && <img src={CROWN} width={4.6 * em} height={3.2 * em} style={{ position: "absolute", right: 1.1 * em, top: -1.9 * em, transform: "rotate(9deg)" }} alt="" />}
    </div>
  );
}

const BACK = "linear-gradient(160deg,#1d0748,#4a16a8 58%,#1b0645)";

async function draw(wallet: string, kind: "share" | "card"): Promise<{ body: ArrayBuffer; live: boolean }> {
  const [card, pic, logo, f] = await Promise.all([serverCard(wallet), png(`${characterOf(wallet).index + 1}.png`), png("logo.png"), fonts()]);
  const shown = SHOWN(card);
  const image = kind === "card" ? (
    <div style={{ display: "flex", width: "100%", height: "100%", alignItems: "center", justifyContent: "center", backgroundImage: BACK, fontFamily: "Outfit" }}>
      <Card wallet={wallet} card={card} pic={pic} w={460} />
    </div>
  ) : (
    <div style={{ display: "flex", width: "100%", height: "100%", alignItems: "center", padding: "0 64px 0 76px", backgroundImage: BACK, fontFamily: "Outfit", color: "#fff" }}>
      <Card wallet={wallet} card={card} pic={pic} w={370} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", flex: 1, marginLeft: 84 }}>
        <img src={logo} width={196} height={141} alt="" />
        <div style={{ display: "flex", margin: "22px 0 24px 14px" }}>
          {shown && card.rank ? <Gloss text={`#${card.rank}`} size={card.rank > 999 ? 132 : 172} /> : <Gloss text={shown ? card.level.toUpperCase() : "PLAY NOW"} size={92} />}
        </div>
        <div style={{ display: "flex", fontSize: 46, fontWeight: 900, lineHeight: 1.1 }}>{shown ? (card.rank ? `${card.level} on Card Flex` : "Not ranked yet") : card ? "No hands played yet" : "Rank cards on Card Flex"}</div>
        <div style={{ display: "flex", fontSize: 34, fontWeight: 500, color: "#eadcf8", marginTop: 10 }}>{shown ? `${plural(card.points, "point")}, ${plural(card.verifiedHands, "verified hand")}` : "Every hand can be verified"}</div>
        <div style={{ display: "flex", marginTop: 28, padding: "12px 30px", borderRadius: 40, background: INK, color: GOLD, fontSize: 32, fontWeight: 900 }}>cardflex.live</div>
      </div>
    </div>
  );
  const size = kind === "card" ? { width: 560, height: 780 } : { width: 1200, height: 630 };
  return { body: await new ImageResponse(image, { ...size, fonts: f }).arrayBuffer(), live: card !== null };
}

// Drawing takes real CPU time, so the same picture is reused for a minute.
const KEEP_MS = 60_000, KEEP_MAX = 60;
const made = new Map<string, { at: number; image: ReturnType<typeof draw> }>();

export async function playerImage(wallet: string, kind: "share" | "card"): Promise<Response> {
  if (!isWallet(wallet)) return new Response("not a wallet address", { status: 404 });
  const key = `${kind}:${wallet}`;
  let hit = made.get(key);
  if (!hit || Date.now() - hit.at > KEEP_MS) {
    hit = { at: Date.now(), image: draw(wallet, kind) };
    made.delete(key);
    made.set(key, hit);
    if (made.size > KEEP_MAX) made.delete(made.keys().next().value!);
  }
  try {
    const { body, live } = await hit.image;
    // The fallback isn't kept: the next request tries the API again.
    if (!live) made.delete(key);
    return new Response(body, { headers: { "content-type": "image/png", "cache-control": live ? "public, max-age=60" : "no-store" } });
  } catch (e) {
    made.delete(key);
    throw e;
  }
}
