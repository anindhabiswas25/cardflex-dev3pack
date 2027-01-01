// CF-114: dashboard, leaderboard, player page and share images in headless
// Chrome. Starts its own API over a temporary database of made-up hands and
// answers Solana's RPC inside the browser, so it needs no wallet, no Devnet
// and never touches real data. The web app must be BUILT for that API:
//   NEXT_PUBLIC_API_URL=http://127.0.0.1:4114 pnpm --filter @card-flex/web build
//   WEB=http://localhost:3000 pnpm --filter @card-flex/web e2e:rank     (SHOTS=<dir> saves pictures)
import { join } from "node:path";
import { wallet } from "../../../services/api/test/seed.ts";
import { launch } from "./cdp.mjs";
import { NEWCOMER, STARTER, VETERAN, addr, pageSetup, seatAccounts, startApi } from "./rank-data.mjs";

const WEB = process.env.WEB ?? "http://localhost:3000", PORT = Number(process.env.API_PORT ?? 4114), api = `http://127.0.0.1:${PORT}`;
const checks = [];
const check = (n, ok, note = "") => { checks.push([n, !!ok]); console.log(`${ok ? "✓" : "✗"} ${n}${note !== "" ? ` (${note})` : ""}`); };
const V = addr(VETERAN), N = addr(NEWCOMER), S = addr(STARTER);
const { server, board } = await startApi(PORT);
const mine = board.card(V), top = board.leaderboard(3, 0).rows;
const has = (sel) => `!!document.querySelector(${JSON.stringify(sel)})`;
const stubs = `window.__opened = []; window.open = (u) => { window.__opened.push(u); return null; }; try { sessionStorage.setItem("cf:rotate-hint", "1"); } catch {}`;

const b = await launch(9396);
const open = async (name, path, setup = {}) => {
  const p = await b.page(name, `${stubs}${pageSetup({ api, ...setup })}`, false);
  await p.goto(`${WEB}${path}`);
  return p;
};
const clean = (p) => { const bad = p.logs.filter((l) => !/favicon|DevTools|script tag|Lit is in dev mode|Failed to load resource/.test(l)); check(`${p.name}: no console errors`, !bad.length, bad.slice(0, 2).join(" | ")); };
const shot = async (p) => process.env.SHOTS && p.shot(join(process.env.SHOTS, `e2e-${p.name.replace(/\W+/g, "-")}.png`));
const wait = (p, expr, ms = 20_000) => p.waitFor(expr, ms, 200).catch(() => null);

const tests = [
  async () => {
    const p = await open("dashboard with history", "/dashboard", { who: VETERAN, seats: seatAccounts(V, ["joining"]) });
    await wait(p, has(".db [data-testid=rank-card]"));
    const card = (await p.text(".db [data-testid=rank-card]")) ?? "";
    check("card shows rank, level, points, hands and win rate", [`#${mine.rank}`, "CAPTAIN", mine.points.toLocaleString("en-US"), String(mine.countedHands), `${Math.round(mine.winRate * 100)}%`, mine.bestHand.handRank].every((x) => card.toUpperCase().includes(x.toUpperCase())), card.replace(/\n+/g, " "));
    check("progress to the next level", ((await p.text(".pp-level")) ?? "").includes(`${mine.nextLevel.pointsNeeded} points to ${mine.nextLevel.name}`));
    check("no money waiting: no such panel", !(await p.eval(has("[data-testid=money-waiting]"))));
    check("a seat in play keeps its way back", (await p.text(".db-seats"))?.includes("Back to the table"));
    await wait(p, `document.querySelectorAll('[data-testid=hand-list] > li').length`);
    const kinds = {};
    for (const f of ["Won", "Lost", "All"]) { await p.clickText(".pp-filter button", f); await new Promise((r) => setTimeout(r, 150)); kinds[f] = await p.eval(`[...new Set([...document.querySelectorAll('.pp-what i')].map((x) => x.innerText))].sort().join()`); }
    check("hand filters", kinds.Won === "Won" && kinds.Lost === "Lost" && kinds.All === "Lost,Won", JSON.stringify(kinds));
    check("each hand has 3 cards, opponents and Verify", await p.eval(`[...document.querySelectorAll('[data-testid=hand-list] > li')].every((li) => li.querySelectorAll('.pp-cards img').length === 3 && li.querySelector('a[href^="/player/"]') && li.querySelector('a[href^="/verify/"]'))`));
    await wait(p, has("[data-testid=near-me] [data-testid=rank-row-you]"));
    check("players just above and below", (await p.eval(`[...document.querySelectorAll('[data-testid=near-me] .rr-rank')].map((x) => x.innerText).join()`)) === [-2, -1, 0, 1, 2].map((d) => `#${mine.rank + d}`).join());
    await p.click("[data-testid=share-x]");
    const post = new URL((await p.eval("window.__opened[0]")) ?? "http://none");
    check("Share on X: text and link", post.searchParams.get("text") === `I'm #${mine.rank} on Card Flex. Come and take my spot. 👑` && post.searchParams.get("url") === `${new URL(WEB).origin}/player/${V}?rank=${mine.rank}`, post.searchParams.get("text"));
    check("every picture loads", await p.eval(`[...document.images].every((i) => i.complete && i.naturalWidth > 0)`));
    await p.eval("scrollTo(0,0)"); await shot(p); clean(p);
  },
  async () => {
    const p = await open("dashboard without history", "/dashboard", { who: NEWCOMER });
    await wait(p, has(".db [data-testid=rank-card-empty]"));
    check("new wallet: silhouette card", /Play your first hand/.test((await p.text("[data-testid=rank-card-empty]")) ?? ""));
    await p.click("[data-testid=share-x]");
    check("unranked post text", new URL((await p.eval("window.__opened[0]")) ?? "http://none").searchParams.get("text") === "My Card Flex story starts now. 👀");
    await shot(p); clean(p);
    const q = await open("only a few hands", "/dashboard", { who: STARTER });
    await wait(q, has(".db [data-testid=rank-card]"));
    const s = board.card(S);
    check("ranked after only a few hands", s.rank && ((await q.text("[data-testid=rank-card]")) ?? "").includes(`#${s.rank}`) && ((await q.text(".pp-level")) ?? "").includes(`Ranked #${s.rank} of`), `#${s.rank}, ${s.countedHands} hands`);
  },
  async () => {
    const p = await open("not connected", "/dashboard");
    check("not connected: sample card and connect button", (await wait(p, has(".db [data-testid=rank-card-empty]"))) && (await p.eval(has(".db-empty .hc-buy"))));
    await shot(p); clean(p);
  },
  async () => {
    const p = await open("money waiting", "/dashboard", { who: VETERAN, seats: seatAccounts(V, ["joining", "cashout", "stalled", "refund"]) });
    await wait(p, has("[data-testid=money-waiting]")); await wait(p, has("[data-testid=rank-card]"));
    const y = await p.eval(`[...['[data-testid=money-waiting]', '.db-title', '[data-testid=rank-card]', '#seats']].map((s) => document.querySelector(s).getBoundingClientRect().top)`);
    check("waiting money is above everything else", y.slice(1).every((v) => v > y[0]), y.map(Math.round).join(", "));
    check("cash-out, refund and stalled each have their button, once", (await p.eval(`document.querySelectorAll('[data-testid=money-waiting] button:not(:disabled)').length`)) === 3 && (await p.eval(`document.querySelectorAll('[data-testid=start-refund]').length`)) === 1);
    check("the seat in play stays in My seats", (await p.eval(`document.querySelectorAll('.db-seats > li').length`)) === 1);
    await shot(p);
    // The send fails and the ledger is gone: the keeper paid first. That's a success for the player.
    await p.click("[data-testid=cash-out]");
    check("cash-out the keeper already paid reads as paid", await wait(p, `/0\\.135 SOL sent to your wallet/.test(document.querySelector('.db-msg')?.innerText ?? '')`), await p.text(".db-msg"));
    clean(p);
  },
  async () => {
    const p = await open("API offline", "/dashboard", { who: VETERAN, seats: seatAccounts(V, ["cashout", "joining"]), apiOffline: true });
    await wait(p, has("[data-testid=money-waiting]")); await wait(p, `/can't be reached/.test(document.querySelector('.db-me')?.innerText ?? '')`);
    check("offline: says so, still shows money, seats and cash-out", /can't be reached/.test(await p.text(".db-me")) && /2\.3/.test(await p.text(".db-stat b")) && (await p.eval(has("[data-testid=cash-out]"))) && (await p.eval(has(".db-seats > li"))));
    await shot(p);
    const q = await open("leaderboard offline", "/leaderboard", { apiOffline: true });
    check("leaderboard offline: says so", await wait(q, has("[data-testid=lb-offline]")));
  },
  async () => {
    const p = await open("leaderboard", "/leaderboard", { who: VETERAN });
    await wait(p, `document.querySelectorAll('.lb-podium [data-testid=rank-card]').length === 3`); await wait(p, has("[data-testid=lb-me]"));
    check("podium is the top three", (await p.eval(`[...document.querySelectorAll('.lb-podium a')].map((a) => a.getAttribute('href').split('/').pop()).join()`)) === top.map((r) => r.wallet).join());
    check("#1 wears the champion frame", await p.eval(has(".lb-podium .is-1 .f-champion")));
    check("rows go on from #4", (await p.text(".lb-rows .rr-rank")) === "#4");
    check("your row is pinned in view", await p.eval(`(() => { const r = document.querySelector('[data-testid=lb-me]').getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; })()`));
    await p.click('[aria-label="Next players"]');
    check("next page", await wait(p, `document.querySelector('.lb-rows .rr-rank')?.innerText === '#29'`));
    check("the rules are on the page", /just for fun, on Devnet/.test(await p.text(".lb-head")) && /first 20 hands per day/.test(await p.text("#how")));
    await shot(p); clean(p);
  },
  async () => {
    const p = await open("player page", `/player/${V}`);
    await wait(p, has("[data-testid=hand-list]"));
    check("public card, stats and hands", (await p.eval(has("[data-testid=rank-card]"))) && /42 boots/.test((await p.text(".pp-famous")) ?? ""));
    check("verified hands only", !/not verified/.test((await p.text(".pl-main")) ?? ""));
    const og = await p.eval(`document.querySelector('meta[property="og:image"]')?.content`);
    check("link preview points at the share image", og?.includes(`/player/${V}/share.png?v=${mine.rank}-${mine.points}`), og);
    const focus = await p.eval(`(() => { const e = document.querySelector('[data-testid=share-copy]'); return [...document.querySelectorAll('.pl a, .pl button')].every((x) => x.tabIndex === 0 && (x.innerText.trim() || x.getAttribute('aria-label'))) && !!e; })()`);
    check("everything clickable is reachable by keyboard and has a name", focus);
    await shot(p); clean(p);
    const q = await open("bad wallet", "/player/not-a-wallet");
    check("bad address: friendly 404", (await wait(q, has("[data-testid=player-not-found]"))) && (await fetch(`${WEB}/player/not-a-wallet`)).status === 404);
    await shot(q);
  },
  async () => {
    // No sideways scrolling at any size, upright or landscape phone.
    const p = await open("sizes", "/dashboard", { who: VETERAN, seats: seatAccounts(V, ["cashout", "stalled", "joining"]) });
    for (const path of ["/dashboard", "/leaderboard", `/player/${V}`]) {
      const wide = [];
      for (const [w, h, phone] of [[360, 740], [390, 844], [768, 1024], [1280, 800], [1920, 1080], [844, 390, true]]) {
        await p.cdp("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: !!phone, ...(phone ? { screenWidth: w, screenHeight: h, screenOrientation: { type: "landscapePrimary", angle: 90 } } : {}) });
        await p.cdp("Emulation.setTouchEmulationEnabled", { enabled: !!phone });
        await p.cdp("Page.navigate", { url: `${WEB}${path}` });
        await new Promise((r) => setTimeout(r, 300));
        await wait(p, has("[data-testid=rank-card]"));
        const over = await p.eval(`document.documentElement.scrollWidth - innerWidth`);
        const cut = await p.eval(`[...document.querySelectorAll('.stage button, .stage a')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && (r.left < -1 || r.right > innerWidth + 1); }).length`);
        if (over > 0 || cut || (phone && !(await p.eval(`document.documentElement.hasAttribute('data-land')`)))) wide.push(`${w}: ${over}px, ${cut} cut`);
      }
      check(`${path.split("/")[1]}: fits 360, 390, 768, 1280, 1920 and a landscape phone`, !wide.length, wide.join("; "));
    }
  },
];

const png = async (path) => { const r = await fetch(`${WEB}${path}`), d = Buffer.from(await r.arrayBuffer()); return { status: r.status, type: r.headers.get("content-type"), cache: r.headers.get("cache-control"), size: r.status === 200 ? `${d.readUInt32BE(16)}x${d.readUInt32BE(20)}` : "" }; };
try {
  // Four at a time; a broken step counts as a failure and doesn't hide the others.
  const queue = [...tests];
  await Promise.all([0, 1, 2, 3].map(async () => { for (let t; (t = queue.shift()); ) await t().catch((e) => check("step finished", false, e.message)); }));
  const live = await png(`/player/${V}/share.png`), file = await png(`/player/${V}/card.png`);
  check("share image: 1200x630 PNG, short cache", live.size === "1200x630" && live.type === "image/png" && live.cache === "public, max-age=60", JSON.stringify(live));
  check("card download is a PNG", file.status === 200 && file.type === "image/png", file.size);
  check("share image of a bad address is a 404", (await png("/player/nope/share.png")).status === 404);
  server.close(); server.closeAllConnections();
  const off = await png(`/player/${wallet(7000)}/share.png`);
  check("share image falls back while the API is down, and isn't cached", off.size === "1200x630" && off.cache === "no-store", JSON.stringify(off));
  check("player page still opens while the API is down", (await fetch(`${WEB}/player/${S}`)).status === 200);
} finally { b.close(); server.close(); }
const failed = checks.filter((c) => !c[1]).length;
console.log(`\nCF-114 rank E2E — ${failed ? "FAILED" : "PASSED"} (${checks.length - failed}/${checks.length})`);
process.exit(failed ? 1 : 0);
