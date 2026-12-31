// The gateway's side of the house bots (CF-096): a small HTTP client to the
// separate bots process on 127.0.0.1. Nothing but table, seats and world id
// goes over it; no key, card or state.
import type { Bots, Companions } from "./arena.ts";

/** Which player tables have companion bots, and who they are (null = the bots process didn't answer). */
export async function fetchCompanions(url: string): Promise<Companions | null> {
  try {
    const r = await fetch(`${url}/companions`, { signal: AbortSignal.timeout(3_000) });
    return r.ok ? await r.json() as Companions : null;
  } catch { return null; }
}

export function botsClient(url: string): Bots {
  const post = async (path: string, body: unknown) => {
    const r = await fetch(`${url}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(10_000) });
    const j = await r.json();
    if (!r.ok) throw new Error(String(j?.error ?? r.status));
    return j;
  };
  return {
    seat: (table, seats, worldId) => post("/seat", { table, seats, world: worldId }),
    leave: async (table, world) => {
      const { pending } = await post("/leave", { table, world });
      if (!Number.isInteger(pending) || pending < 0) throw new Error("house returned an invalid pending bot count");
      return pending;
    },
  };
}
