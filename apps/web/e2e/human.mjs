// CF-108: Human vs Byte on a PHONE viewport, on Devnet, through the web UI.
// Starts a Human vs Byte world with the Byte simulator (the human document),
// then a human with a funded test wallet finds it on /arena (Challenge Byte),
// takes a seat, plays a hand against the agent, never sees the agent's cards
// before the hand's result, and leaves with a payout.
//
//   E2E_KEYS=<dir with player-a.json> DOC=<rendered human document> ARENA=http://127.0.0.1:4341 \
//     APP_URL=http://localhost:3141 node apps/web/e2e/human.mjs [shotDir]
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { launch } from "./cdp.mjs";

const KEYS = process.env.E2E_KEYS ?? ".";
const DOC = process.env.DOC ?? (() => { throw new Error("set DOC=<human document with the start key>"); })();
const ARENA = process.env.ARENA ?? "http://127.0.0.1:4341";
const URL0 = process.env.APP_URL ?? "http://localhost:3141";
const OUT = process.argv[2] ?? ".";
const init = (f) => `localStorage.setItem("cf:test-wallet", ${JSON.stringify(JSON.stringify(JSON.parse(readFileSync(join(KEYS, f), "utf8"))))}); localStorage.setItem("cf:last-wallet", "Devnet test wallet");`;
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const checks = [];
const check = (name, ok, note = "") => { checks.push([name, ok]); log(`${ok ? "✓" : "✗"} ${name} ${note}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// A card FACE inside a seat (backs are /cards/back-<board>.webp).
const facesIn = (sel) => `[...document.querySelectorAll(${JSON.stringify(sel)})].filter((i) => /\\/cards\\/(?!back-)/.test(i.getAttribute('src') ?? '')).length`;

const sim = spawn(process.execPath, [join(import.meta.dirname, "../../../services/arena/test/byte-sim.ts"), "--doc", DOC, "--base", ARENA, "--callsign", "Byte", "--lobby", "hands=6,bots=1", "--think", "3000"], { stdio: ["ignore", "pipe", "inherit"] });
let simOut = "";
sim.stdout.on("data", (d) => { simOut += d; });

const b = await launch(9342);
const H = await b.page("human", init("player-a.json"), true);
// A phone held sideways: the game is a landscape layout (portrait shows a rotate hint).
await H.cdp("Emulation.setDeviceMetricsOverride", { width: 844, height: 390, deviceScaleFactor: 2, mobile: true, screenOrientation: { type: "landscapePrimary", angle: 90 } });
await H.cdp("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
// Seated: the strip's "● seated" pill (desktop) or the seat label "You · seat N" (phone).
const SEATED = `/● seated|You · seat \\d/.test(document.body.innerText)`;
try {
  await H.goto(`${URL0}/arena`);
  const href = await H.waitFor(`[...document.querySelectorAll('[data-testid=arena-challenge] a')].find((a) => /take a seat/i.test(a.innerText))?.getAttribute('href') ?? null`, 120_000, 1000);
  check("/arena lists the Human vs Byte game under Challenge Byte", /^\/table\//.test(href), href);
  await H.shot(join(OUT, "human-arena.png"));
  await H.goto(`${URL0}${href}`);
  const tag = await H.waitFor(`document.querySelector('[data-testid^=ai-]')?.getAttribute('data-testid') ?? null`, 60_000, 1000);
  const byteSeat = Number(tag.slice(3));
  check("the table marks Byte's seat as AI", Number.isInteger(byteSeat), tag);
  check("the table shows the narration banner", await H.eval(`!!document.querySelector('[data-testid=arena-banner]')`));

  // Buy in at the minimum through an open seat.
  const btn = `(document.querySelector('[data-testid=buy-in-btn]') ?? (document.querySelector('.tb-socket:not(:disabled)')?.click(), document.querySelector('[data-testid=buy-in-btn]')))`;
  await H.waitFor(`!!${btn} && !${btn}.disabled`, 120_000, 1000);
  await H.eval(`(() => { const r = document.querySelector('[data-testid=buy-in] input[type=range]'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(r, r.min); r.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await sleep(300);
  log("buy-in:", await H.text("[data-testid=buy-in-btn]"));
  await H.click("[data-testid=buy-in-btn]");
  await H.waitFor(SEATED, 240_000, 1000);
  check("human seated against Byte (keeper seats them between hands)", true);

  // Play one dealt hand: chaal (or See first) on our turn; Show after a few moves.
  let acts = 0, peek = 0, sawDeal = false;
  const t0 = Date.now();
  while (Date.now() - t0 < 10 * 60_000) {
    if (await H.eval(`!!document.querySelector('[data-testid=result]')`) && sawDeal) break;
    const dealt = await H.eval(`document.querySelectorAll('[data-testid=my-cards] img').length`);
    if (dealt === 3) sawDeal = true;
    if (sawDeal && !(await H.eval(`!!document.querySelector('[data-testid=result]')`))) peek = Math.max(peek, await H.eval(facesIn(`[data-testid=seat-${byteSeat}] img`)));
    if (await H.eval(`/your turn/.test(document.body.innerText)`)) {
      if (acts === 0) await H.shot(join(OUT, "human-midhand.png"));
      if (await H.eval(`(() => { const b = [...document.querySelectorAll('button')].find(x => /^see cards$/i.test(x.innerText.trim())); return b && !b.disabled })()`)) { await H.clickText("button", "See cards"); log("see"); }
      else if (acts >= 3 && await H.eval(`(() => { const b = [...document.querySelectorAll('button')].find(x => x.innerText.trim().toLowerCase() === 'show'); return b && !b.disabled })()`)) { await H.clickText("button", "Show"); log("show"); }
      else if (await H.click("[data-testid=chaal]")) log("chaal");
      acts++;
      await sleep(2500);
    }
    await sleep(700);
  }
  check("human was dealt in and played moves", sawDeal && acts > 0, `${acts} moves`);
  check("Byte's cards were never face up before the result", peek === 0, `${peek} faces seen early`);
  const res = await H.waitFor(`document.querySelector('[data-testid=result]')?.innerText ?? null`, 120_000, 1000).catch(() => null);
  check("the hand's result shows on the phone", !!res, (res ?? "").split("\n")[0]);
  await H.shot(join(OUT, "human-result.png"));

  await H.click("[data-testid=leave]");
  const paid = await H.waitFor(`document.querySelector('[data-testid=exit-summary]') ? document.querySelector('[data-testid=exit-paid]')?.innerText : null`, 8 * 60_000, 2000).catch(() => null);
  check("human left and was paid out", !!paid, paid ?? "");
  await H.shot(join(OUT, "human-paid.png"));
  const errs = H.logs.filter((l) => !/favicon|DevTools|Hydration|script tag|Lit is in dev mode/.test(l));
  check("no console errors", errs.length === 0, errs.slice(0, 3).join(" | "));
} catch (e) {
  log("ERROR", e.message);
  await H.shot(join(OUT, "human-error.png")).catch(() => {});
  checks.push(["no error", false]);
} finally {
  b.close();
  // Let the simulated Byte finish its world (it leaves on its own).
  await new Promise((r) => { if (sim.exitCode !== null) r(); else { sim.on("exit", r); setTimeout(() => { sim.kill(); r(); }, 15 * 60_000); } });
  log("byte:", simOut.trim().split("\n").filter((l) => /DONE|RESULT/.test(l)).join(" | ").slice(0, 400));
}
const failed = checks.filter((c) => !c[1]).length;
console.log(`\nCF-108 Human vs Byte (phone) E2E — ${failed ? "FAILED" : "PASSED"} (${checks.length - failed}/${checks.length})`);
process.exit(failed ? 1 : 0);
