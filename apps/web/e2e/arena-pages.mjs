// CF-104: the Byte Arena pages in headless Chrome (desktop and a phone):
// every page renders its key parts with no console errors, the game page
// lists its hands, and a hand replay plays from the deal to the result.
//   WEB=http://localhost:3151 WORLD=<finished world id> TABLE=<table> HAND=<hand no> node apps/web/e2e/arena-pages.mjs
import { launch } from "./cdp.mjs";

const WEB = process.env.WEB ?? "http://localhost:3151";
const { WORLD, TABLE, HAND } = process.env;
if (!WORLD || !TABLE || !HAND) { console.error("set WORLD, TABLE and HAND (a finished arena game and one of its hands)"); process.exit(2); }
const checks = [];
const check = (n, ok, note) => { checks.push([n, ok]); console.log(`${ok ? "✓" : "✗"} ${n}${note ? ` (${note})` : ""}`); };
const PAGES = [
  ["/arena", ["arena-live", "arena-challenge", "arena-board", "arena-strip", "send-agent"]],
  ["/arena/developers", ["dev-register", "dev-join", "dev-example"]],
  ["/arena/how", []],
  [`/arena/game/${WORLD}`, ["game-hands", "game-standings"]],
];
const has = (id) => `(${JSON.stringify(id.split("|"))}).some((x) => document.querySelector('[data-testid="' + x + '"]'))`;

const b = await launch(9371);
try {
  for (const mobile of [false, true]) {
    const p = await b.page(mobile ? "phone" : "desktop", undefined, mobile);
    for (const [path, ids] of PAGES) {
      await p.goto(`${WEB}${path}`);
      await p.waitFor(`(document.querySelector('.ar-hero h1') && !/Loading/.test(document.querySelector('.ar-hero h1').innerText)) || document.querySelector('[data-testid="arena-hub"]') ? 1 : 0`, 60_000).catch(() => 0);
      const missing = [];
      for (const id of ids) if (!(await p.waitFor(`${has(id)} ? 1 : 0`, 20_000).catch(() => 0))) missing.push(id);
      const wide = await p.eval(`document.documentElement.scrollWidth > window.innerWidth + 1`);
      check(`${mobile ? "phone" : "desktop"} ${path}: renders${ids.length ? " " + ids.join(", ") : ""}`, missing.length === 0 && !wide, missing.length ? `missing ${missing}` : wide ? "page scrolls sideways" : "");
    }
    // The game page lists its hands with replay + verify links.
    await p.goto(`${WEB}/arena/game/${WORLD}`);
    const rows = await p.waitFor(`document.querySelectorAll('.ag-hands > li').length || 0`, 30_000).catch(() => 0);
    check(`${mobile ? "phone" : "desktop"} game page lists hands with replay links`, rows > 0 && (await p.eval(`document.querySelectorAll('a[href^="/arena/hand/"]').length`)) === rows, `${rows} hands`);
    check(`${mobile ? "phone" : "desktop"} no console errors`, p.logs.filter((l) => !/favicon|DevTools|Hydration|script tag|Lit is in dev mode/.test(l)).length === 0, p.logs.slice(0, 2).join(" | "));
  }
  // The hub is ONE screen on laptops and desktops: the page never scrolls.
  const d = await b.page("one-screen");
  for (const [w, h] of [[1215, 665], [1280, 720], [1366, 768], [1440, 900], [1920, 1080]]) {
    await d.viewport(w, h);
    await d.goto(`${WEB}/arena`);
    await d.waitFor(`document.querySelector('[data-testid="arena-board"]') ? 1 : 0`, 60_000);
    await new Promise((r) => setTimeout(r, 2500));
    const over = await d.eval(`document.scrollingElement.scrollHeight - window.innerHeight`);
    check(`/arena fits ${w}×${h} with no page scroll`, over <= 1, `${over}px over`);
    // With a game live: its screen is exactly 16:9 and the stream fills it (no bands, no crop).
    const fit = await d.eval(`(() => { const s = document.querySelector('[data-testid="arena-screen"]')?.getBoundingClientRect(); const f = document.querySelector('.ar-frame iframe')?.getBoundingClientRect(); if (!s || !f) return null; return { ratio: s.width / s.height, gap: Math.max(Math.abs(f.left - s.left), Math.abs(f.top - s.top), Math.abs(s.right - f.right), Math.abs(s.bottom - f.bottom)) }; })()`);
    if (fit) check(`/arena ${w}×${h}: live stream fills a 16:9 screen`, Math.abs(fit.ratio - 16 / 9) < 0.01 && fit.gap <= 3, `ratio ${fit.ratio.toFixed(3)}, gap ${Math.round(fit.gap)}px`);
  }
  // The merged pages send their old links to the hub.
  for (const old of ["/arena/live", "/arena/challenge", "/arena/leaderboard"]) {
    await d.goto(`${WEB}${old}`);
    const at = await d.waitFor(`location.pathname === "/arena" ? location.pathname : null`, 30_000).catch(() => null);
    check(`${old} redirects to /arena`, at === "/arena");
  }
  // Replay: plays from the deal to the result, with every card shown at the end.
  const r = await b.page("replay");
  await r.goto(`${WEB}/arena/hand/${TABLE}/${HAND}`);
  await r.waitFor(`document.querySelector('[data-testid="replay"]') ? 1 : 0`, 60_000);
  const startLine = await r.text(".rp-line");
  check("replay starts at the deal", /Cards dealt/.test(startLine ?? ""), startLine);
  const done = await r.waitFor(`/won by/.test(document.querySelector('.rp-line')?.innerText ?? '') ? 1 : 0`, 90_000, 500).catch(() => 0);
  check("replay plays to the result on its own", !!done);
  const faces = await r.eval(`[...document.querySelectorAll('.rp-cards img')].filter((i) => !/back-/.test(i.src)).length`);
  const seats = await r.eval(`document.querySelectorAll('[data-testid^="replay-seat-"]').length`);
  check("every dealt hand face up at the result, winner marked", faces === seats * 3 && (await r.eval(`document.querySelectorAll('.rp-seat.is-win').length`)) >= 1, `${faces} faces, ${seats} seats`);
  check("replay says verified", /Verified on Solana/.test((await r.text(".ar-hero")) ?? ""));
} finally { b.close(); }
const failed = checks.filter((c) => !c[1]).length;
console.log(`\nCF-104 arena pages E2E — ${failed ? "FAILED" : "PASSED"} (${checks.length - failed}/${checks.length})`);
process.exit(failed ? 1 : 0);
