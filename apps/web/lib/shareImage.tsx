// The picture of a shared rank, made on the server (CF-114, CF-115): a 1200x630
// link preview that is itself a card. Same metals and colours as
// components/RankCard.tsx, drawn again because the image renderer (next/og, part of Next) knows only flex
// boxes, TTF fonts and PNG art. Files: apps/web/assets/share.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import type { ApiCard } from "./api";
import { cardArt } from "./cards";
import { short } from "./format";
import { characterOf, count, frameOf, isWallet, percent, periodText, standing } from "./rank";
import { serverCard } from "./serverCard";

const INK = "#1c0620", GOLD = "#ffc61a";
const asset = (f: string) => readFile(join(process.cwd(), "assets/share", f));
const png = async (f: string) => `data:image/png;base64,${(await asset(f)).toString("base64")}`;
const svg = (body: string, w: number, h: number) => `data:image/svg+xml;base64,${Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`).toString("base64")}`;
let fontsP: Promise<{ name: string; data: Buffer; weight: 500 | 700 | 900 }[]> | null = null;
const fonts = () => (fontsP ??= Promise.all(([500, 700, 900] as const).map(async (weight) => ({ name: "Outfit", data: await asset(`Outfit-${weight}.ttf`), weight }))));

const RAYS = svg(Array.from({ length: 18 }, (_, i) => {
  const at = (deg: number) => `${100 + 160 * Math.cos((deg * Math.PI) / 180)} ${100 + 160 * Math.sin((deg * Math.PI) / 180)}`;
  return `<path d="M100 100 L${at(i * 20)} L${at(i * 20 + 10)}Z" fill="#fff" fill-opacity=".13"/>`;
}).join(""), 200, 200);
const UP = svg('<path d="M12 2 22 19H2Z" fill="#6ff0a4" stroke="#6ff0a4" stroke-width="2" stroke-linejoin="round"/>', 24, 21);
const CROWN = svg(`<path d="M6 38 2 10l16 11L32 3l14 18 16-11-4 28Z" fill="${GOLD}" stroke="${INK}" stroke-width="4" stroke-linejoin="round"/><circle cx="32" cy="27" r="4.5" fill="#e0245e" stroke="${INK}" stroke-width="2"/>`, 64, 44);
/** Clean gold letters for the rank. */
const Gold = ({ text, size }: { text: string; size: number }) => (
  <div style={{ display: "flex", whiteSpace: "nowrap", fontSize: size, fontWeight: 900, lineHeight: 1, letterSpacing: -size * 0.02, color: "transparent", backgroundClip: "text", backgroundImage: "linear-gradient(180deg,#fff7cf,#ffe066 42%,#ffbf1f)" }}>{text}</div>
);

const SHOWN = (c: ApiCard | null): c is ApiCard => !!(c?.verifiedHands || c?.profile);

/** The whole picture is one wide collector card: the character on the left, the rank and the numbers on the right.
    X lays the link's title over the bottom left corner, so nothing to read is there. */
async function draw(wallet: string): Promise<{ body: ArrayBuffer; live: boolean }> {
  const card = await serverCard(wallet), ch = characterOf(wallet, card?.profile);
  const [pic, logo, f] = await Promise.all([png(`${ch.index + 1}.png`), png("logo.png"), fonts()]);
  const shown = SHOWN(card), st = shown ? standing(card) : null, best = shown ? card.bestHand : null, name = card?.profile?.name;
  // The game's own card art; PNG copies, because the renderer can't read WebP.
  const cards = await Promise.all((best?.cardIds ?? []).map((id) => png(cardArt(id).slice(1).replace(".webp", ".png"))));
  // Offline: still this wallet's character, but no numbers we can't check.
  const fr = shown ? frameOf(card.level, st!.rank) : frameOf("Queen", null);
  const metal = `linear-gradient(150deg,${fr.light},${fr.base} 22%,${fr.light} 46%,${fr.base} 70%,${fr.dark})`;
  const big = st?.rank ? `#${st.rank}` : shown ? card.level.toUpperCase() : "PLAY NOW", bigSize = Math.min(best ? 138 : 150, (best ? (st?.rank ? 430 : 385) : 820) / big.length);
  const who = name ?? short(wallet);
  const won = shown ? (st!.rank ? Math.round(st!.hands * st!.winRate) : card.verifiedWins) : 0;
  // No rank yet: points would be 0, so show every verified hand instead.
  const stats = !shown ? [] : [
    ...(st!.rank ? [["Points", count(st!.points)]] : []),
    ["Win rate", st!.rank ? percent(st!.winRate) : card.verifiedHands ? percent(card.verifiedWins / card.verifiedHands) : "–"],
    ["Hands", count(st!.rank ? st!.hands : card.verifiedHands)],
    ...(st!.rank && card.streak > 1 ? [] : [["Hands won", count(won)]]),
    ...(st!.rank && card.streak < 2 ? [] : [["Win streak", count(card.streak)]]),
  ];
  const image = (
    <div style={{ display: "flex", width: "100%", height: "100%", padding: 20, backgroundImage: metal, fontFamily: "Outfit", color: "#fff" }}>
      <div style={{ display: "flex", flex: 1, borderRadius: 34, overflow: "hidden", border: `5px solid ${INK}`, backgroundImage: "linear-gradient(135deg,#2a0b47,#120128 70%)" }}>
        <div style={{ display: "flex", position: "relative", flexDirection: "column", alignItems: "center", justifyContent: "center", width: 420, height: "100%", overflow: "hidden", borderRight: `6px solid ${fr.base}`, backgroundImage: `linear-gradient(165deg,${ch.light},${ch.deep})` }}>
          <img src={RAYS} width={900} height={900} style={{ position: "absolute", left: -243, top: -190 }} alt="" />
          <div style={{ display: "flex", padding: 11, borderRadius: 52, backgroundImage: metal, boxShadow: `0 0 0 6px ${INK}` }}>
            <img src={pic} width={314} height={314} style={{ borderRadius: 42 }} alt="" />
          </div>
          {shown && <div style={{ display: "flex", marginTop: -26, padding: "9px 34px 11px", borderRadius: 40, border: `6px solid ${INK}`, backgroundImage: metal, color: INK, fontSize: 32, fontWeight: 900 }}>{card.level.toUpperCase()}</div>}
        </div>
        <div style={{ display: "flex", flexDirection: "column", flex: 1, justifyContent: "space-between", padding: "30px 42px 32px 46px" }}>
          <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between" }}>
            <div style={{ display: "flex", flexDirection: "column" }}>
              <div style={{ display: "flex", fontSize: 24, fontWeight: 700, letterSpacing: 5, color: GOLD }}>{st?.rank ? "RANK FLEX" : "CARD FLEX"}</div>
              <div style={{ display: "flex", marginTop: 2, fontSize: Math.min(52, 800 / who.length), fontWeight: 900, lineHeight: 1.15 }}>{who}</div>
              {name ? <div style={{ display: "flex", fontSize: 24, fontWeight: 500, color: "#cdbce4" }}>{short(wallet)}</div> : null}
            </div>
            <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
              <img src={logo} width={138} height={99} alt="" />
              <div style={{ display: "flex", marginTop: 4, fontSize: 24, fontWeight: 700, color: "#ffe800" }}>cardflex.live</div>
            </div>
          </div>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start" }}>
              <div style={{ display: "flex", position: "relative" }}>
                <Gold text={big} size={bigSize} />
                {st?.rank === 1 && <img src={CROWN} width={84} height={58} style={{ position: "absolute", right: -58, top: -22, transform: "rotate(14deg)" }} alt="" />}
              </div>
              {st?.rank ? <div style={{ display: "flex", marginTop: 8, fontSize: 30, fontWeight: 500, color: "#eadcf8" }}>{periodText(st.period)}</div> : null}
              {st?.moved && st.moved > 0 ? <div style={{ display: "flex", alignItems: "center", marginTop: 2, fontSize: 28, fontWeight: 700, color: "#6ff0a4" }}><img src={UP} width={22} height={19} style={{ marginRight: 9 }} alt="" />{`${st.moved} this week`}</div> : null}
            </div>
            {best ? (
              <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
                <div style={{ display: "flex" }}>{cards.map((c, i) => <img key={i} src={c} width={112} height={164} style={{ marginLeft: i ? 8 : 0 }} alt="" />)}</div>
                <div style={{ display: "flex", marginTop: 8, fontSize: 25, fontWeight: 500, color: "#cdbce4" }}>Best hand<span style={{ marginLeft: 10, fontWeight: 900, color: "#fff" }}>{best.handRank}</span></div>
              </div>
            ) : null}
          </div>
          {shown ? (
            <div style={{ display: "flex", justifyContent: "space-between", paddingTop: 18, borderTop: "2px solid rgba(255,255,255,.16)" }}>
              {stats.map(([k, v]) => <div key={k} style={{ display: "flex", flexDirection: "column" }}><div style={{ display: "flex", fontSize: 44, fontWeight: 900, lineHeight: 1.1 }}>{v}</div><div style={{ display: "flex", fontSize: 23, fontWeight: 500, color: "#cdbce4" }}>{k}</div></div>)}
            </div>
          ) : <div style={{ display: "flex", fontSize: 32, fontWeight: 500, color: "#eadcf8" }}>{card ? "No hands played yet" : "Every hand can be verified"}</div>}
        </div>
      </div>
    </div>
  );
  return { body: await new ImageResponse(image, { width: 1200, height: 630, fonts: f }).arrayBuffer(), live: card !== null };
}

// Drawing takes real CPU time, so the same picture is reused for a minute.
const KEEP_MS = 60_000, KEEP_MAX = 60;
const made = new Map<string, { at: number; image: ReturnType<typeof draw> }>();

/** `req`: its `?v=` only keeps an old picture from being reused after a change. */
export async function playerImage(wallet: string, req: Request): Promise<Response> {
  if (!isWallet(wallet)) return new Response("not a wallet address", { status: 404 });
  const v = new URL(req.url).searchParams.get("v") ?? "", key = `${wallet}:${/^[\d-]{1,40}$/.test(v) ? v : ""}`;
  let hit = made.get(key);
  if (!hit || Date.now() - hit.at > KEEP_MS) {
    hit = { at: Date.now(), image: draw(wallet) };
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
