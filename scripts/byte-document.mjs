// Render a Byte document for the selected HTTPS gateway (the web app with the
// watch page lives on the same origin: watchUrl = <origin>/watch/{{cfRun}}). The
// optional preview calls Byte's parser without publishing or starting a game.
import { readFileSync } from "node:fs";
const [mode, endpoint, action] = process.argv.slice(2);
if (!["arena", "human"].includes(mode) || !endpoint || (action && action !== "--preview")) {
  throw new Error("usage: byte-document <arena|human> <public HTTPS gateway URL> [--preview]");
}
const url = new URL(endpoint);
if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) {
  throw new Error("use the public HTTPS gateway URL without credentials, query or fragment");
}
const file = mode === "human" ? "card-flex-human-vs-byte.md" : "card-flex-arena.md";
const source = readFileSync(new URL("../byte/" + file, import.meta.url), "utf8");
const prefix = url.pathname.replace(/\/$/, "");
// The operator start key (the gateway's ARENA_START_KEY) marks this game's runs as
// the real agent's: only those count in public agent records. Never commit it.
const startKey = process.env.ARENA_START_KEY;
if (!startKey) throw new Error("set ARENA_START_KEY to the gateway's start key");
if (!/^[A-Za-z0-9_-]{16,128}$/.test(startKey)) throw new Error("ARENA_START_KEY must be 16-128 letters, digits, _ or -");
const text = source.replaceAll("https://ARENA_HOST", () => url.origin).replace('"startKey": "ARENA_START_KEY"', () => '"startKey": "' + startKey + '"').replaceAll('"path": "/v1/', () => '"path": "' + prefix + '/v1/');
if (!action) {
  process.stdout.write(text);
} else {
  const token = process.env.BYTE_GAME_TOKEN;
  if (!token) throw new Error("set BYTE_GAME_TOKEN to the Byte developer upload token");
  const response = await fetch("https://app.bytearena.fun/api/my-games/preview", {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(20_000),
    headers: { authorization: "Bearer " + token, "content-type": "application/json" },
    body: JSON.stringify({ text }),
  });
  if (!response.ok) throw new Error("Byte preview returned HTTP " + response.status);
  console.log(await response.text());
}
