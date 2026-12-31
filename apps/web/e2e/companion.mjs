// Companion bot, live on Devnet: one player alone gets a bot and plays a hand
// with it; a second player buys in; the bot leaves before their next hand.
// Env: TABLE, APP_URL, E2E_KEYS (player-a.json, player-b.json), E2E_OUT.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { launch } from "./cdp.mjs";
const { TABLE, E2E_KEYS: KEYS = ".", APP_URL = "http://localhost:3000" } = process.env;
const OUT = process.env.E2E_OUT ?? KEYS;
if (!TABLE) throw new Error("set TABLE=<table config address>");
const init = (f) => `localStorage.setItem("cf:test-wallet", ${JSON.stringify(JSON.stringify(JSON.parse(readFileSync(join(KEYS, f), "utf8"))))}); localStorage.setItem("cf:last-wallet", "Devnet test wallet");`;
const t0 = Date.now(), log = (...a) => console.log(`${((Date.now() - t0) / 1000).toFixed(0)}s`, ...a), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (name, ok, note = "") => { if (!ok) failed++; log(ok ? "✓" : "✗", name, note); };
const BOTS = `document.querySelectorAll('[data-testid^=bot-]').length`;
const SEATED = `document.body.innerText.includes('● seated')`;
const b = await launch(9336);
const A = await b.page("A", init("player-a.json")), B = await b.page("B", init("player-b.json"));
async function buyIn(p) {
  await p.goto(`${APP_URL}/table/${TABLE}`);
  await p.waitFor(`!!(document.querySelector('[data-testid=buy-in-btn]') ?? (document.querySelector('.tb-socket:not(:disabled)')?.click(), document.querySelector('[data-testid=buy-in-btn]'))) && !document.querySelector('[data-testid=buy-in-btn]').disabled`, 90000);
  await p.eval(`(() => { const r = document.querySelector('[data-testid=buy-in] input[type=range]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(r, r.min); r.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await sleep(300);
  await p.click("[data-testid=buy-in-btn]");
  log(p.name, "buys in");
}
async function move(p) {
  if (!(await p.eval(`/your turn/.test(document.body.innerText)`))) return;
  if (await p.clickText("button", "See cards").catch(() => false)) await sleep(1500);
  if (await p.eval(`(() => { const x = [...document.querySelectorAll('button')].find((e) => e.innerText.trim().toLowerCase() === 'show'); return !!x && !x.disabled })()`)) { await p.clickText("button", "Show"); log(p.name, "show"); }
  else if (await p.click("[data-testid=chaal]")) log(p.name, "chaal");
  await sleep(1500);
}
const until = async (what, cond, ms, players) => { const end = Date.now() + ms; while (Date.now() < end) { if (await cond()) return true; for (const p of players) await move(p); await sleep(500); } log("timed out:", what); return false; };
try {
  await buyIn(A);
  await A.waitFor(SEATED, 90000);
  const seatedAt = Date.now();
  check("a lone player gets a bot, marked BOT", await until("bot", async () => await A.eval(BOTS) === 1, 90000, []), `${((Date.now() - seatedAt) / 1000).toFixed(0)} s after sitting down`);
  check("a hand starts with the bot", await until("hand", () => A.eval(`!!document.querySelector('[data-testid=my-cards]')`), 60000, []));
  await A.shot(join(OUT, "companion-hand.png"));
  await buyIn(B); // during that hand
  check("the hand with the bot finishes", await until("result", () => A.eval(`!!document.querySelector('[data-testid=result]')`), 150000, [A]));
  check("the bot is gone and both players are seated", await until("bot gone", async () => await A.eval(BOTS) === 0 && await B.eval(SEATED), 90000, [A]));
  check("the next hand is between the two players", await until("hand 2", () => B.eval(`!!document.querySelector('[data-testid=my-cards]')`), 60000, [A]) && await A.eval(BOTS) === 0);
  await B.shot(join(OUT, "companion-two.png"));
  check("their hand finishes", await until("result 2", () => B.eval(`!!document.querySelector('[data-testid=result]')`), 150000, [A, B]));
} catch (e) { check("no error", false, e.message); await A.shot(join(OUT, "companion-error.png")).catch(() => {}); }
for (const p of [A, B]) if (await p.eval(SEATED).catch(() => false)) { await p.click("[data-testid=leave]"); log(p.name, "leaves"); }
for (const p of [A, B]) check(`${p.name} is paid out`, !!(await p.waitFor(`document.querySelector('[data-testid=exit-paid]')?.innerText ?? null`, 120000, 1500).catch(() => null)));
await b.close?.();
console.log(failed ? `${failed} FAILED` : "ALL PASSED");
process.exit(failed ? 1 : 0);
