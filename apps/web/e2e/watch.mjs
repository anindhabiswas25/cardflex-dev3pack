// CF-108: the stream screen (/watch/<runId>) in headless Chrome, against a
// world in play: the live table appears, every card on screen is a BACK while
// a hand is being bet, faces appear only with a revealed (verified) hand, and
// the page logs no errors. Usage: RUN=<runId> WEB=http://127.0.0.1:3131 node apps/web/e2e/watch.mjs [shotDir]
import { launch } from "./cdp.mjs";
// localhost, not 127.0.0.1: the Next dev server only serves its scripts to localhost.
const RUN = process.env.RUN, WEB = process.env.WEB ?? "http://localhost:3131", dir = process.argv[2] ?? ".";
if (!RUN) { console.error("set RUN=<runId>"); process.exit(2); }
const checks = [];
const check = (n, ok, note) => { checks.push([n, ok]); console.log(`${ok ? "✓" : "✗"} ${n}${note ? ` (${note})` : ""}`); };
const b = await launch(9341);
try {
  const p = await b.page("watch");
  await p.goto(`${WEB}/watch/${RUN}`);
  await p.waitFor(`document.querySelectorAll('[data-testid^="watch-seat-"]').length >= 2`, 60_000);
  check("live table with seats", true, `${await p.eval(`document.querySelectorAll('[data-testid^="watch-seat-"]').length`)} seats`);
  // During betting: only backs.
  const betting = await p.waitFor(`document.querySelector('[data-testid="watch-pot"]') ? 1 : 0`, 120_000, 300).catch(() => 0);
  if (betting) {
    const faces = await p.eval(`[...document.querySelectorAll('.tb-hand img')].filter((i) => !i.src.includes('/cards/back-')).length`);
    const backs = await p.eval(`[...document.querySelectorAll('.tb-hand img')].filter((i) => i.src.includes('/cards/back-')).length`);
    check("while betting, no card face on screen", faces === 0 && backs > 0, `${backs} backs, ${faces} faces`);
    await p.shot(`${dir}/watch-betting.png`);
  } else check("saw a betting round", false);
  // After a hand: faces with the verified result.
  await p.waitFor(`document.querySelector('[data-testid="watch-result"]')`, 240_000, 300);
  const res = await p.text('[data-testid="watch-result"]');
  const faces = await p.eval(`[...document.querySelectorAll('.tb-hand img')].filter((i) => !i.src.includes('/cards/back-')).length`);
  check("hand over: result shown, verified on Solana, cards revealed", /won/.test(res) && /verified on Solana/.test(res) && faces >= 6, `${res.replace(/\n/g, " · ")}; ${faces} faces`);
  await p.shot(`${dir}/watch-result.png`);
  check("no console errors", p.logs.filter((l) => !/favicon|Download the React DevTools/.test(l)).length === 0, p.logs.slice(0, 3).join(" | "));
} finally { b.close(); }
const failed = checks.filter((c) => !c[1]).length;
console.log(`\nCF-108 watch E2E — ${failed ? "FAILED" : "PASSED"} (${checks.length - failed}/${checks.length})`);
process.exit(failed ? 1 : 0);
