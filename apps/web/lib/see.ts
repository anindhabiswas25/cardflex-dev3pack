// See is the one move a player may make out of turn, so another player's move
// can land first and the program refuses ours as stale (StaleAction). A refused
// move changed nothing and See costs nothing, so it's safe to send it again
// against the new table state. Never do this for a bet: its price may have changed.

/** What See needs to know of the table. `open`: betting is on. */
export type SeeState = { hand: bigint; seq: bigint; open: boolean; seen: boolean };

const TRIES = 5, WAIT_MS = 150;
const isStale = (e: unknown) => /StaleAction|"Custom":6039\b/.test(String((e as Error)?.message ?? e));

export async function seeCards<T extends SeeState>(first: T, send: (s: T) => Promise<unknown>, read: () => Promise<T | null>, wait = WAIT_MS): Promise<void> {
  let at = first;
  for (let n = 1; ; n++) {
    try { await send(at); return; } catch (e) {
      if (!isStale(e) || n >= TRIES) throw e;
      let now = await read().catch(() => null);
      if (!now || now.seq === at.seq) { // the read can be a moment behind
        await new Promise((r) => setTimeout(r, wait));
        now = await read().catch(() => null);
      }
      if (!now) throw e;
      if (now.hand !== first.hand || !now.open) throw new Error("The hand ended before you could look at your cards.");
      if (now.seen) return;
      at = now;
    }
  }
}
