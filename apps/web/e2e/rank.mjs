// CF-114, CF-115: dashboard, profile editor, leaderboard, player page and share images in headless
// Chrome. Starts its own API over a temporary database of made-up hands and
// answers Solana's RPC inside the browser, so it needs no wallet, no Devnet
// and never touches real data. The web app must be BUILT for that API:
//   NEXT_PUBLIC_API_URL=http://127.0.0.1:4114 pnpm --filter @card-flex/web build
//   WEB=http://localhost:3000 pnpm --filter @card-flex/web e2e:rank     (SHOTS=<dir> saves pictures)
import { join } from "node:path";
import { wallet } from "../../../services/api/test/seed.ts";
import { launch } from "./cdp.mjs";
import { readFileSync } from "node:fs";
import { NEWCOMER, STARTER, VETERAN, addr, pageSetup, seatAccounts, startApi, tableAccounts } from "./rank-data.mjs";

const WEB = process.env.WEB ?? "http://localhost:3000", PORT = Number(process.env.API_PORT ?? 4114), api = `http://127.0.0.1:${PORT}`;
const checks = [];
const check = (n, ok, note = "") => { checks.push([n, !!ok]); console.log(`${ok ? "✓" : "✗"} ${n}${note !== "" ? ` (${note})` : ""}`); };
const V = addr(VETERAN), N = addr(NEWCOMER), S = addr(STARTER);
const { server, board, profiles } = await startApi(PORT);
const mine = board.card(V), m = mine.month, top = board.leaderboard(3, 0, "month").rows, topAll = board.leaderboard(3, 0).rows;
const post_ = (me) => `I'm flexing my cards live on Card Flex 🃏\n\n👑 #${me} this month\n${m.moved > 0 ? `📈 Up ${m.moved} this week\n` : ""}🔥 Best hand: ${mine.bestHand.handRank}\n\nThink you can beat me? Come and take my spot.\n\n@cardflexfun @AnindhaBiswas`;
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
    check("card shows rank, level, points, hands and win rate", [`#${m.rank}`, mine.level, m.points.toLocaleString("en-US"), String(m.hands), `${Math.round(m.winRate * 100)}%`].every((x) => card.toUpperCase().includes(x.toUpperCase())), card.replace(/\n+/g, " "));
    check("progress to the next level", ((await p.text(".pp-level")) ?? "").includes(`${mine.nextLevel.pointsNeeded.toLocaleString("en-US")} points to ${mine.nextLevel.name}`));
    const place = (await p.text(".pp-place")) ?? "";
    check("place this month and points to climb", m.rank !== mine.rank && place.includes(`#${m.rank} this month`) && !/ of \d/.test(place) && place.includes(`to pass #${m.rank - 1}`) && m.moved > 0 && place.includes(`▲ ${m.moved}`), place.replace(/\n+/g, " | "));
    check("no money waiting: no such panel", !(await p.eval(has("[data-testid=money-waiting]"))));
    check("a seat in play keeps its way back", (await p.text(".db-seats"))?.includes("Back to the table"));
    await wait(p, `document.querySelectorAll('[data-testid=hand-list] > li').length`);
    const kinds = {};
    for (const f of ["Won", "Lost", "All"]) { await p.clickText("#hands .pp-filter button", f); await new Promise((r) => setTimeout(r, 150)); kinds[f] = await p.eval(`(async () => { const s = new Set(); for (;;) { document.querySelectorAll('.pp-what i').forEach((x) => s.add(x.innerText)); const b = document.querySelector('#hands [aria-label="Next hands"]'); if (!b || b.disabled) return [...s].sort().join(); b.click(); await new Promise((r) => setTimeout(r, 60)); } })()`); }
    check("hand filters", kinds.Won === "Won" && kinds.Lost === "Lost" && kinds.All === "Lost,Won", JSON.stringify(kinds));
    check("each hand has 3 cards, opponents and Verify", await p.eval(`[...document.querySelectorAll('[data-testid=hand-list] > li:not(.pp-slot)')].every((li) => li.querySelectorAll('.pp-cards img').length === 3 && li.querySelector('a[href^="/player/"]') && li.querySelector('a[href^="/verify/"]'))`));
    await wait(p, has("[data-testid=lb-me]"));
    check("leaderboard: the first three, and your own row below", (await p.eval(`[...document.querySelectorAll('[data-testid=leaderboard] .rr-rank')].map((x) => x.innerText).join()`)) === [...Array(3)].map((_, i) => `#${i + 1}`).concat(`#${m.rank}`).join());
    // Three rows each, and the panels keep their height on every page and filter.
    const tall = () => p.eval(`['#leaderboard', '#hands'].map((q) => Math.round(document.querySelector(q).getBoundingClientRect().height)).join()`), seen = [];
    await p.clickText("#hands .pp-filter button", "All"); await new Promise((r) => setTimeout(r, 150)); const first = await tall();
    check("three hands at a time", (await p.eval(`document.querySelectorAll('[data-testid=hand-list] > li').length`)) === 3);
    await p.click('#leaderboard [aria-label="Next players"]'); await wait(p, `document.querySelector('#leaderboard .rr-rank')?.innerText === '#4'`); seen.push(await tall());
    await p.clickText("#hands .pp-filter button", "Lost"); await new Promise((r) => setTimeout(r, 150)); await p.eval(`(() => { for (let b; !(b = document.querySelector('#hands [aria-label="Next hands"]')).disabled; ) return b.click(); })()`); await new Promise((r) => setTimeout(r, 150)); seen.push(await tall());
    check("leaderboard and hands keep their size", seen.every((x) => x === first), [first, ...seen].join(" / "));
    // The longest name and "You" fit on a small phone.
    await p.cdp("Emulation.setDeviceMetricsOverride", { width: 360, height: 740, deviceScaleFactor: 1, mobile: false }); await new Promise((r) => setTimeout(r, 300));
    check("names aren't cut off at 360 px", await p.eval(`[...document.querySelectorAll('#leaderboard .rr-name')].every((e) => e.scrollWidth <= e.clientWidth)`));
    await p.cdp("Emulation.clearDeviceMetricsOverride");
    await p.click("[data-testid=flex]");
    check("Flex your rank opens the share card, and it fits the screen", (await wait(p, `(() => { const i = document.querySelector('[data-testid=flex-card] img'); return i?.complete && i.naturalWidth === 1200; })()`)) && /Flex your rank/.test(await p.text("[data-testid=flex-card]")) && (await p.eval(`(() => { const r = document.querySelector('.md-box').getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; })()`)));
    if (process.env.SHOTS) await p.shot(join(process.env.SHOTS, "e2e-flex.png"));
    await p.click("[data-testid=share-x]");
    const post = new URL((await p.eval("window.__opened[0]")) ?? "http://none");
    check("Share on X: text and link", post.searchParams.get("text") === post_(m.rank) && post.searchParams.get("url") === `${new URL(WEB).origin}/player/${V}?rank=${m.rank}`, post.searchParams.get("text"));
    check("every picture loads", await p.eval(`[...document.images].every((i) => i.complete && i.naturalWidth > 0)`));
    await p.eval("scrollTo(0,0)"); await shot(p); clean(p);
  },
  async () => {
    const p = await open("dashboard without history", "/dashboard", { who: NEWCOMER });
    await wait(p, has(".db [data-testid=rank-card-empty]"));
    check("new wallet: silhouette card", /Play your first hand/.test((await p.text("[data-testid=rank-card-empty]")) ?? ""));
    await p.click("[data-testid=flex]"); await wait(p, has("[data-testid=share-x]"));
    await p.click("[data-testid=share-x]");
    check("unranked post text", new URL((await p.eval("window.__opened[0]")) ?? "http://none").searchParams.get("text") === "I'm ready to flex my cards live on Card Flex 🃏\n\nWho's in? 👀\n\n@cardflexfun @AnindhaBiswas");
    await shot(p); clean(p);
    const q = await open("only a few hands", "/dashboard", { who: STARTER });
    await wait(q, has(".db [data-testid=rank-card]"));
    const s = board.card(S);
    check("ranked after only a few hands", s.rank && ((await q.text("[data-testid=rank-card]")) ?? "").includes(`#${s.month.rank}`), `#${s.month.rank}, ${s.countedHands} hands`);
  },
  async () => {
    // Edit profile: name and avatar, the wallet signs, everyone sees it.
    const p = await open("edit profile", "/dashboard", { who: STARTER, seats: seatAccounts(S, ["cashout"]) });
    await wait(p, has("[data-testid=edit-profile]"));
    const before = await (await fetch(`${WEB}/player/${S}/share.png`)).arrayBuffer();
    await p.click("[data-testid=edit-profile]");
    await wait(p, has("[data-testid=profile-editor]"));
    const type = (q, v) => q.eval(`(() => { const e = document.querySelector('[data-testid=name-input]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, ${JSON.stringify(v)}); e.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    check("8 avatars to pick from, all loaded", await wait(p, `(() => { const i = [...document.querySelectorAll('.pe-avatars img')]; return i.length === 8 && new Set(i.map((x) => x.src)).size === 8 && i.every((x) => x.naturalWidth > 0); })()`));
    check("nothing to save yet", await p.eval(`document.querySelector('[data-testid=profile-save]').disabled`));
    await type(p, "Zoë!");
    check("a name with other letters can't be saved", await p.eval(`document.querySelector('[data-testid=profile-save]').disabled && document.querySelector('[data-testid=name-input]').getAttribute('aria-invalid') === 'true'`));
    await type(p, "Riya K");
    await p.eval(`document.querySelectorAll('.pe-avatars input')[7].click()`);
    await new Promise((r) => setTimeout(r, 300));
    check("only a name and an avatar to change, nothing saved yet", (await p.eval(`[...document.querySelectorAll('.pe input')].map((x) => x.name).join()`)) === ",".concat(Array(8).fill("avatar").join()) && !profiles.get(S));
    check("it's a card over the page, and fits the screen", await p.eval(`(() => { const r = document.querySelector('.md-box').getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight && document.querySelector('.stage').inert; })()`));
    await p.eval("scrollTo(0,0)"); await shot(p);
    await p.click("[data-testid=profile-save]");
    check("saved with the wallet's signature", (await wait(p, `/Profile saved/.test(document.querySelector('.db-msg')?.innerText ?? '')`)) && JSON.stringify({ ...profiles.get(S), updatedAt: 0 }) === JSON.stringify({ name: "Riya K", avatar: 8, updatedAt: 0 }), JSON.stringify(profiles.get(S)));
    check("the card on the page has the new look", await wait(p, `!document.querySelector('.md-box') && /Riya K/.test(document.querySelector('[data-testid=rank-card]').innerText) && document.querySelector('[data-testid=rank-card] .rc-pic img').src.endsWith('/avatars/8.webp')`));
    await p.click("[data-testid=edit-profile]"); await wait(p, has(".md-box"));
    await p.eval(`dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`);
    check("Esc closes it and the page works again", await wait(p, `!document.querySelector('.md-box') && !document.querySelector('.stage').inert`));
    clean(p);
    const pub = await open("named player page", `/player/${S}`);
    await wait(pub, has("[data-testid=rank-card]"));
    check("everyone sees the name, with the address next to it", (await pub.text(".pl h1")) === "Riya K" && (await pub.text(".rc-who")).includes(`${S.slice(0, 4)}…`) && (await pub.eval("document.title")).includes("Riya K"));
    await shot(pub);
    const after = await (await fetch(`${WEB}/player/${S}/share.png?v=${profiles.get(S).updatedAt}`)).arrayBuffer();
    check("the shared picture has the new look", !Buffer.from(before).equals(Buffer.from(after)));
    const q = await open("taken name", "/dashboard?edit", { who: NEWCOMER });
    check("?edit opens the editor", await wait(q, has("[data-testid=profile-editor]")));
    await type(q, "r1ya_k"); await new Promise((r) => setTimeout(r, 200)); await q.click("[data-testid=profile-save]");
    check("a look-alike name is refused, in plain words", await wait(q, `/taken/.test(document.querySelector('.pe-error')?.innerText ?? '')`), await q.text(".pe-error"));
  },
  async () => {
    // Names and picked avatars where people sit.
    const [lobby] = JSON.parse(readFileSync(new URL("../lobby.json", import.meta.url))), named = board.leaderboard(5, 0, "month").rows;
    const who = [named[1].wallet, named[0].wallet, named[3].wallet, V], seats = { ledgers: [], accounts: tableAccounts(lobby.config, who) };
    const p = await open("names at a table", `/table/${lobby.config}`, { seats });
    await wait(p, `/Midnight Maharani/.test(document.body.innerText)`);
    const at = await p.eval(`[...document.querySelectorAll('[data-testid^=seat-]')].map((s) => s.querySelector('.tb-name').innerText + ' ' + (s.querySelector('.tb-ring img').src.match(/(\\d+)\\.webp/)[1])).join(' | ')`);
    check("table: names and picked avatars; no name = short address", /Midnight Maharani 7/.test(at) && /Lucky_Ace 8/.test(at) && at.includes(`${V.slice(0, 4)}…`), at);
    await shot(p);
    const q = await open("names on the boards", "/tables", { seats });
    check("boards: the same", await wait(q, `!!document.querySelector('.bd-seat[title="Midnight Maharani"] img[src$="/7.webp"]')`));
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
    check("leaderboard offline: says so", await wait(p, has("[data-testid=lb-offline]")));
  },
  async () => {
    // No wallet: the leaderboard is still there, and a link can point at it.
    const p = await open("leaderboard", "/dashboard#leaderboard");
    const rows = `[...document.querySelectorAll('[data-testid=leaderboard] .rank-table a')].map((a) => a.getAttribute('href').split('/').pop()).slice(0, 3).join()`;
    check("top of the month", await wait(p, `${rows} === ${JSON.stringify(top.map((r) => r.wallet).join())}`));
    check("the link scrolls to it", await wait(p, `(() => { const r = document.querySelector('#leaderboard').getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight + 20; })()`));
    check("names in the rows, nobody's own row", /Midnight Maharani/.test(await p.text("#leaderboard")) && !(await p.eval(has("[data-testid=lb-me]"))));
    await p.click('[aria-label="Next players"]');
    check("next page", await wait(p, `document.querySelector('#leaderboard .rr-rank')?.innerText === '#4'`));
    await p.click("#how summary");
    check("the rules open", /first 20 hands per day/.test(await p.text("#how")) && /just for fun, on Devnet/.test(await p.text("#how")));
    await p.clickText("#leaderboard .pp-filter button", "All time");
    check("all-time board", await wait(p, `${rows} === ${JSON.stringify(topAll.map((r) => r.wallet).join())}`));
    await shot(p); clean(p);
    check("the old page is gone, and nothing links to it", (await fetch(`${WEB}/leaderboard`)).status === 404 && !(await p.eval(has('a[href="/leaderboard"]'))));
  },
  async () => {
    const p = await open("player page", `/player/${V}`);
    await wait(p, has("[data-testid=hand-list]"));
    check("public card, stats and hands", (await p.eval(has("[data-testid=rank-card]"))) && /42 boots/.test((await p.text(".pp-famous")) ?? ""));
    check("verified hands only", !/not verified/.test((await p.text(".pl-main")) ?? ""));
    const og = await p.eval(`document.querySelector('meta[property="og:image"]')?.content`);
    check("link preview points at the share image", og?.includes(`/player/${V}/share.png?v=${m.rank}-${mine.points}-0`), og);
    check("nobody can flex someone else's rank", !(await p.eval(`!!document.querySelector('[data-testid=flex]')`)));
    const own = await open("own player page", `/player/${V}`, { who: VETERAN });
    check("players can flex their own rank on their page", await wait(own, has("[data-testid=flex]")));
    const focus = await p.eval(`(() => { return [...document.querySelectorAll('.pl a, .pl button')].every((x) => x.tabIndex === 0 && (x.innerText.trim() || x.getAttribute('aria-label'))); })()`);
    check("everything clickable is reachable by keyboard and has a name", focus);
    await shot(p); clean(p);
    for (const [w, h, name] of [[1280, 720, "laptop"], [1920, 1080, "desktop"], [390, 780, "narrow"]]) {
      await p.viewport(w, h); await new Promise((r) => setTimeout(r, 400));
      for (const t of w < 700 ? [1, 2] : [0]) {
        if (t) await p.click(`.pl-tabs button:nth-child(${t})`);
        const end = await p.eval(`Math.round(document.querySelector('.pl').getBoundingClientRect().bottom)`);
        check(`player page fits one screen: ${name} ${w}x${h}${t ? `, tab ${t}` : ""}`, end <= h, `ends at ${end}`);
      }
    }
    // Same size for every player: many hands, or none.
    const sizes = [];
    for (const w of [V, wallet(5000)]) for (const who of [undefined, VETERAN]) {
      const z = await open("size", `/player/${w}`, { who });
      await z.viewport(1280, 720); await wait(z, has("[data-testid=hand-list]")); await new Promise((r) => setTimeout(r, 400));
      sizes.push(await z.eval(`(() => { const r = (s) => document.querySelector(s).getBoundingClientRect(); return [r('.pl-hands').height, r('.pl-card').bottom, r('.pl-hands').bottom].map(Math.round).join() + (r('.pl').bottom > innerHeight ? ' too tall' : ''); })()`));
    }
    check("verified hands keep one size and both columns end together", new Set(sizes).size === 1 && !/tall/.test(sizes[0]) && sizes[0].split(",")[1] === sizes[0].split(",")[2], sizes.join(" | "));
    const q = await open("bad wallet", "/player/not-a-wallet");
    check("bad address: friendly 404", (await wait(q, has("[data-testid=player-not-found]"))) && (await fetch(`${WEB}/player/not-a-wallet`)).status === 404);
    await shot(q);
  },
  async () => {
    // Verify page: the card is the same size for every table, and with either form open.
    const vp = await open("verify", "/verify"), odd = [];
    for (const [w, h] of [[1502, 800], [1280, 720], [390, 844], [844, 390]]) {
      const phone = h < 400;
      await vp.cdp("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: phone, ...(phone ? { screenWidth: w, screenHeight: h, screenOrientation: { type: "landscapePrimary", angle: 90 } } : {}) });
      await vp.cdp("Emulation.setTouchEmulationEnabled", { enabled: phone });
      await vp.cdp("Page.navigate", { url: `${WEB}/verify` }); await new Promise((r) => setTimeout(r, 300));
      await wait(vp, has(".vf-pick-list")); await new Promise((r) => setTimeout(r, 700));
      const tall = () => vp.eval(`Math.round(document.querySelector('.vf-panel').getBoundingClientRect().height)`), all = [await tall()];
      for (const q of [".vf-tabs button:nth-child(2)", ".vf-tabs button:nth-child(3)", ".vf-tabs button:nth-child(4)", ".vf-toggles button:nth-child(1)", ".vf-toggles button:nth-child(2)"]) { await vp.eval(`document.querySelector(${JSON.stringify(q)})?.click()`); await new Promise((r) => setTimeout(r, 350)); all.push(await tall()); }
      if (process.env.SHOTS) await vp.shot(join(process.env.SHOTS, `e2e-verify-${w}.png`));
      const over = await vp.eval(`document.documentElement.scrollHeight - innerHeight`);
      if (new Set(all).size > 1 || over > 0) odd.push(`${w}x${h}: ${all.join(",")}, scrolls ${over}px`);
    }
    check("verify card keeps its size and the page doesn't scroll", !odd.length, odd.join("; "));
    // The side menu shows everything without scrolling; Dashboard is in the top bar after Verify.
    const m = await open("menu", "/dashboard"), cut = [];
    for (const [w, h] of [[1502, 800], [1280, 720], [1366, 620], [844, 390]]) {
      const phone = h < 400;
      await m.cdp("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: phone, ...(phone ? { screenWidth: w, screenHeight: h, screenOrientation: { type: "landscapePrimary", angle: 90 } } : {}) });
      await m.cdp("Emulation.setTouchEmulationEnabled", { enabled: phone });
      await m.cdp("Page.navigate", { url: `${WEB}/dashboard` }); await new Promise((r) => setTimeout(r, 300));
      await wait(m, has(".hc-menu-btn")); await m.click(".hc-menu-btn"); await wait(m, has(".hc-menu-panel")); await new Promise((r) => setTimeout(r, 1100));
      const over = await m.eval(`(() => { const e = document.querySelector('.hc-menu-panel'); return e.scrollHeight - e.clientHeight; })()`);
      if (over > 0) cut.push(`${w}x${h}: ${over}px`);
      if (process.env.SHOTS) await m.shot(join(process.env.SHOTS, `e2e-menu-${h}.png`));
    }
    check("side menu fits without scrolling", !cut.length, cut.join("; "));
    check("Dashboard comes after Verify in the top bar", /Verify,Dashboard$/.test(await m.eval(`[...document.querySelectorAll('.cf-topbar-links a')].map((x) => x.textContent).join()`)));
    // No sideways scrolling at any size, upright or landscape phone.
    const p = await open("sizes", "/dashboard", { who: VETERAN, seats: seatAccounts(V, ["cashout", "stalled", "joining"]) });
    for (const path of ["/dashboard", `/player/${V}`]) {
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
      if (path !== "/dashboard") for (const t of [1, 2]) {
        await p.click(`.pl-tabs button:nth-child(${t})`);
        const end = await p.eval(`Math.round(document.querySelector('.pl-main').getBoundingClientRect().bottom)`);
        check(`player page fits a landscape phone, tab ${t}`, end <= 390, `ends at ${end}`);
        if (process.env.SHOTS) await p.shot(join(process.env.SHOTS, `e2e-land${t}.png`));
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
  const live = await png(`/player/${V}/share.png`);
  check("share image: 1200x630 PNG, short cache", live.size === "1200x630" && live.type === "image/png" && live.cache === "public, max-age=60", JSON.stringify(live));
  check("share image of a bad address is a 404", (await png("/player/nope/share.png")).status === 404);
  server.close(); server.closeAllConnections();
  const off = await png(`/player/${wallet(7000)}/share.png`);
  check("share image falls back while the API is down, and isn't cached", off.size === "1200x630" && off.cache === "no-store", JSON.stringify(off));
  check("player page still opens while the API is down", (await fetch(`${WEB}/player/${S}`)).status === 200);
} finally { b.close(); server.close(); }
const failed = checks.filter((c) => !c[1]).length;
console.log(`\nCF-115 rank E2E — ${failed ? "FAILED" : "PASSED"} (${checks.length - failed}/${checks.length})`);
process.exit(failed ? 1 : 0);
