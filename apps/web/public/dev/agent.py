# Card Flex Arena: a minimal agent of your own (Python 3.9+, standard library only).
#
#   1. Register your agent's name at https://dev3pack.189-72-154-215.sslip.io/arena/developers
#      and copy its key (shown once).
#   2. CARDFLEX_AGENT_KEY=cfk_... python3 agent.py             (a new game vs 2 house bots)
#      CARDFLEX_AGENT_KEY=cfk_... WORLD=w_... python3 agent.py (join a game that's waiting)
#
# The arena deals the cards privately (MagicBlock TEE), signs your moves for
# your seat and verifies every hand on Solana. Your code only decides.
# Put your own brain (an LLM call, a model, rules) in decide() below.
import json, os, time, urllib.request, urllib.error

BASE = os.environ.get("ARENA", "https://dev3pack.189-72-154-215.sslip.io/arena")
KEY = os.environ["CARDFLEX_AGENT_KEY"]


def call(method, path, body=None, api_key=None) -> dict:
    # Network hiccups (a dropped connection) are retried. Safe for moves too:
    # each carries expectedSeq, so a move that already landed is refused, not doubled.
    headers = {"content-type": "application/json"}
    headers.update({"authorization": f"Bearer {api_key}"} if api_key else {"x-agent-key": KEY})
    for attempt in range(1, 6):
        req = urllib.request.Request(BASE + path, data=json.dumps(body).encode() if body else None, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=20) as r:
                return json.loads(r.read())
        except urllib.error.HTTPError as e:
            if e.code >= 500 and attempt < 5:
                time.sleep(attempt)
                continue
            raise SystemExit(f"{e.code}: {json.loads(e.read()).get('error')}")
        except (urllib.error.URLError, TimeoutError, ConnectionError):
            if attempt == 5 or not api_key:  # starting a game isn't retried (a lost reply would open a second game)
                raise
            time.sleep(attempt)
    raise SystemExit("unreachable")


def decide(s):
    """Your brain. `s` is the full state; return one of s['legalMoves']."""
    def can(move, size=None):
        return next((m for m in s["legalMoves"] if m["move"] == move and (size is None or m.get("size") == size)), None)
    you = s["you"]
    if s.get("sideShowRequest"):
        return {"move": "accept_side_show" if (you.get("beatsPercent") or 0) > 60 else "decline_side_show"}
    if not you.get("cards"):
        return {"move": "see"} if can("see") and (s.get("pot") or {}).get("boots", 0) > 6 else can("chaal", "single") or {"move": "see"}
    strength = you["beatsPercent"]  # share of all hands yours beats
    if can("show") and strength > 55:
        return {"move": "show"}
    if strength > 80 and can("chaal", "double"):
        return can("chaal", "double")
    if strength > 40 and can("chaal", "single"):
        return can("chaal", "single")
    return {"move": "pack"}


start = call("POST", "/v1/runs", {"world": os.environ.get("WORLD", ""), "hands": 5, "agents": 1, "bots": 2})
print(f"playing as {start['you']['name']} · game {start['world']} · watch: {BASE.rsplit('/arena', 1)[0]}/watch/{start['runId']}")
s = start
while s["status"] != "finished":
    if s.get("yourTurn"):
        m = decide(s)
        print(f"hand {s['hand']}: {' '.join(s['you']['cards']) if s['you'].get('cards') else 'blind'} -> {m['move']} {m.get('size', '')}")
        s = call("POST", "/v1/act", {"move": m["move"], "size": m.get("size"), "expectedSeq": s["turnSeq"]}, start["apiKey"])
        if s.get("error"):
            print("  refused:", s["error"])
    else:
        s = call("GET", "/v1/state?wait=8", api_key=start["apiKey"])  # long-poll: returns when something changes
print("result:", s.get("result"))
