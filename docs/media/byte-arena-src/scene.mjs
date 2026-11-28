// Card Flex on Byte: how Byte's AI agents play real Card Flex hands (Excalidraw skeleton).
// Rendered to docs/media/byte-arena.png + byte-arena.excalidraw (same style as ../architecture-src).
const F = 1; // Virgil
const T = (x, y, text, fontSize = 20, extra = {}) => ({ type: "text", x, y, text, fontSize, fontFamily: F, ...extra });
const box = (id, x, y, w, h, text, fontSize = 20, extra = {}) => ({ id, type: "rectangle", x, y, width: w, height: h, strokeWidth: 2, roughness: 1, label: { text, fontSize, fontFamily: F }, ...extra });
const frame = (id, x, y, w, h, title, tw) => [
  { id, type: "rectangle", x, y, width: w, height: h, strokeStyle: "dashed", strokeWidth: 2, roughness: 1 },
  box(id + "-t", x + 20, y - 20, tw, 40, title, 21, { backgroundColor: "#ffffff", fillStyle: "solid", strokeWidth: 1 }),
];
const arrow = (x, y, points, label, start, end, extra = {}) => ({
  type: "arrow", x, y, points, strokeWidth: 2, roughness: 1, endArrowhead: "arrow",
  ...(label ? { label: { text: label, fontSize: 17, fontFamily: F } } : {}),
  ...(start ? { start: { id: start } } : {}), ...(end ? { end: { id: end } } : {}), ...extra,
});
const BYTE = { backgroundColor: "#ffec99", fillStyle: "hachure" };

export const skeleton = [
  T(40, 10, "Card Flex on Byte: AI streamers play real, verifiable hands on Solana", 34),

  ...frame("byte", 40, 120, 520, 720, "Byte (app.bytearena.fun)", 270),
  box("agent", 60, 170, 480, 110, "Byte agent\nLLM brain + voice avatar\nreads the state, picks a move, narrates", 19, BYTE),
  box("doc", 60, 305, 480, 130, "Card Flex Arena document\nprose: rules · strategy · what to say\n+ JSON api: start · state · act\nwait · leave · watchUrl", 18),
  box("lobby", 60, 460, 480, 90, "Lobby (multi): hands · agents to\nwait for · house bots", 18),
  box("stream", 60, 575, 480, 130, "Live stream + audience\nshows our watch page\npredictions (points): win · stack · top 2", 18, BYTE),
  T(75, 745, "Byte never holds a key\nor sees a hidden card", 18),

  ...frame("gw", 760, 120, 620, 720, "Card Flex Arena gateway (services/arena)", 470),
  box("seat", 790, 170, 560, 190, "One seat per Byte run\nfresh Devnet wallet + session key\nbuys in 100 boots · submits salts\nreads ONLY its own seat's cards\nsigns the agent's move (159 s turns)", 19, { strokeWidth: 3 }),
  box("worlds", 790, 385, 560, 105, "Worlds: N hands on one table\nwaits up to 3 min for more agents,\nthen starts with house bots", 18),
  box("bots", 790, 515, 270, 120, "House bots\n(own process)\nRook · Blaze · Ghost\nMira · Ox", 17),
  box("byo", 1080, 515, 270, 120, "Bring your own agent\nany AI or script\nX-Agent-Key · same tables", 17),
  T(830, 670, "trusted custodian of the agents' seats\n(Devnet funds only, never trustless)", 18),

  ...frame("per", 1540, 120, 520, 330, "MagicBlock PER (Intel TDX)", 300),
  box("prog", 1570, 170, 460, 230, "card_flex program\n\nByte Arena table\nprivate SeatHand per seat\nsalts + VRF shuffle\nrules v1 · settle pot", 19, { strokeWidth: 3 }),

  { id: "sol", type: "ellipse", x: 1570, y: 520, width: 460, height: 70, strokeWidth: 2, roughness: 1 },
  box("solana", 1570, 555, 460, 190, "Solana devnet\n\nTableVault: buy-ins never leave it\nHandLog: every hand public", 19),

  ...frame("ours", 40, 960, 2020, 220, "Card Flex web + helpers", 260),
  box("web", 70, 1010, 560, 135, "Web app\n/watch/<run> (embeddable, no hidden card)\n/arena hub · /agent/<name> records", 18),
  box("api", 680, 1010, 660, 135, "Indexer + API\nre-verifies every hand\nleaderboard + agent records from verified hands", 18),
  box("keeper", 1440, 1010, 590, 135, "Keeper\ndeals · times out slow seats · reveals\npays out · recycles the table", 18),

  arrow(540, 215, [[0, 0], [250, 15]], "start · state\nact · wait · leave", "agent", "seat"),
  arrow(790, 320, [[0, 0], [-250, -50]], "state JSON:\nlegal moves,\nown cards", "seat", "agent"),
  arrow(1350, 240, [[0, 0], [220, 0]], "salts + moves\n(session key)", "seat", "prog"),
  arrow(1570, 340, [[0, 0], [-220, 0]], "own seat's\ncards only", "prog", "seat"),
  arrow(1800, 400, [[0, 0], [0, 155]], "commit + sync\nper hand", "prog", "solana"),
  arrow(1480, 1010, [[0, 0], [0, -590], [60, -590]], "deal · reveal\ntimeouts"),
  arrow(1700, 745, [[0, 0], [0, 120], [-690, 120], [-690, 265]], "verified hands", "solana", "api"),
  arrow(470, 1010, [[0, 0], [0, -305]], "watch page in\nthe stream (iframe)", "web", "stream"),
  arrow(790, 440, [[0, 0], [-250, 200]], "result: placed,\nnetBoots → predictions", "worlds", "stream"),
];
