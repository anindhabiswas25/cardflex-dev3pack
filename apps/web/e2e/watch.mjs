// CF-108: the stream screen (/watch/<runId>) in headless Chrome, against a
// world in play: the live table appears, every card on screen is a BACK while
// a hand is being bet, faces appear only with a revealed (verified) hand, and
// the page logs no errors. Usage: RUN=<runId> WEB=http://127.0.0.1:3131 node apps/web/e2e/watch.mjs [shotDir]
import { createServer } from "node:http";
import { launch } from "./cdp.mjs";
// localhost, not 127.0.0.1: the Next dev server only serves its scripts to localhost.
const RUN = process.env.RUN, WEB = process.env.WEB ?? "http://localhost:3131", dir = process.argv[2] ?? ".";
if (!RUN) { console.error("set RUN=<runId>"); process.exit(2); }
const checks = [];
const check = (n, ok, note) => { checks.push([n, ok]); console.log(`${ok ? "✓" : "✗"} ${n}${note ? ` (${note})` : ""}`); };
// Frame policy (ADR 0008): only ByteArena (and ourselves) may embed /watch.
const head = await fetch(`${WEB}/watch/${RUN}`);
const csp = head.headers.get("content-security-policy") ?? "";
check("CSP frame-ancestors allows only self + app.bytearena.fun", /frame-ancestors 'self' https:\/\/app\.bytearena\.fun/.test(csp) && !/\*/.test(csp), csp);
check("no X-Frame-Options (it would override the CSP and block ByteArena)", !head.headers.get("x-frame-options"));
// A page from ANOTHER origin that tries to frame the stream: the browser must refuse.
// (/control frames /rules, which has no frame policy: it must load, or the check proves nothing.)
const host = createServer((req, res) => { res.setHeader("content-type", "text/html"); res.end(`<iframe src="${WEB}${req.url === "/control" ? "/rules" : `/watch/${RUN}`}" width="800" height="450"></iframe>`); });
await new Promise((r) => host.listen(0, "127.0.0.1", r));
const evil = `http://127.0.0.1:${host.address().port}/`;
const b = await launch(9341);
try {
  // Out-of-process frames aren't in the page's frame tree: read the iframe target itself.
  const c = await b.page("control");
  await c.goto(`${evil}control`);
  await new Promise((r) => setTimeout(r, 4_000));
  const control = await b.evalInFrame("/rules", "location.href");
  const e = await b.page("other-origin");
  await e.goto(evil);
  await new Promise((r) => setTimeout(r, 4_000));
  const framed = await b.evalInFrame("/watch/", "location.href");
  check("another origin can't frame the stream (control page does load)", /\/rules$/.test(control ?? "") && /^chrome-error:/.test(framed ?? ""), `control ${control} · watch ${framed}`);

  const p = await b.page("watch");
  await p.goto(`${WEB}/watch/${RUN}`);
  await p.waitFor(`document.querySelectorAll('[data-testid^="watch-seat-"]').length >= 2`, 60_000);
  check("live table with seats", true, `${await p.eval(`document.querySelectorAll('[data-testid^="watch-seat-"]').length`)} seats`);
  // During betting: backs everywhere except the watched agent's own seen cards (CF-113, ADR 0008 amendment).
  const betting = await p.waitFor(`document.querySelector('[data-testid="watch-pot"]') ? 1 : 0`, 120_000, 300).catch(() => 0);
  if (betting) {
    const others = `[...document.querySelectorAll('.tb-seat:not(.cfw-focus) .tb-hand img')]`;
    const faces = await p.eval(`${others}.filter((i) => !i.src.includes('/cards/back-')).length`);
    const backs = await p.eval(`${others}.filter((i) => i.src.includes('/cards/back-')).length`);
    const own = await p.eval(`[...document.querySelectorAll('.cfw-focus .tb-hand img')].filter((i) => !i.src.includes('/cards/back-')).length`);
    check("while betting, no other seat's card face on screen; the agent's own 0 or 3", faces === 0 && backs > 0 && (own === 0 || own === 3), `${backs} backs, ${faces} faces, own ${own}`);
    // Not only on screen: nowhere in the page outside the watched agent's own seat (DOM, attributes, inline data).
    const leak = await p.eval(`(() => { const d = document.documentElement.cloneNode(true); d.querySelectorAll('.cfw-focus').forEach((n) => n.remove()); const h = d.outerHTML; return (h.match(/\\/cards\\/(?:[2-9]|10|[JQKA])[cdhs]\\.webp/g) || []).length + (d.textContent.match(/(?:^|\\s)(?:[2-9]|10|[JQKA])[♣♦♥♠]/g) || []).length; })()`);
    check("while betting, no other seat's card face or card name anywhere in the DOM", leak === 0, `${leak} hits`);
    await p.shot(`${dir}/watch-betting.png`);
  } else check("saw a betting round", false);
  // After a hand: faces with the verified result.
  await p.waitFor(`!!document.querySelector('[data-testid="watch-result"]')`, 240_000, 300);
  const res = await p.text('[data-testid="watch-result"]');
  const faces = await p.eval(`[...document.querySelectorAll('.tb-hand img')].filter((i) => !i.src.includes('/cards/back-')).length`);
  check("hand over: result shown, verified on Solana, cards revealed", /won/.test(res) && /verified on Solana/.test(res) && faces >= 6, `${res.replace(/\n/g, " · ")}; ${faces} faces`);
  await p.shot(`${dir}/watch-result.png`);
  check("no console errors", p.logs.filter((l) => !/favicon|Download the React DevTools/.test(l)).length === 0, p.logs.slice(0, 3).join(" | "));
} finally { b.close(); host.close(); }
const failed = checks.filter((c) => !c[1]).length;
console.log(`\nCF-108 watch E2E — ${failed ? "FAILED" : "PASSED"} (${checks.length - failed}/${checks.length})`);
process.exit(failed ? 1 : 0);
