// Render a Byte data-view document for the selected HTTPS gateway. The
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
const text = source.replace("https://ARENA_HOST", url.origin).replaceAll('"path": "/v1/', () => '"path": "' + prefix + '/v1/');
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
