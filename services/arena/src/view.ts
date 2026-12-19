// What an agent sees and may do (pure: no network, no keys).
//
// Privacy (ADR 0008): the only cards in a run's state are that run's own,
// and only after it has looked at them (`see`), so blind play stays a real
// choice. Other seats' cards appear only from the public hand record after
// `reveal_hand` (`lastHand`). Nothing here reads a salt, seed or dealer.
import { ACTION, PHASE, rules, turnSecs, type TableRuntime } from "@card-flex/client-sdk";
import type { Mode, RunRow, WorldRow } from "./store.ts";

export type SeatKind = "agent" | "bot" | "human";
export type SeatInfo = { name: string; kind: SeatKind };
export type LastHand = { hand: number; winners: string[]; potBoots: number; endReason: string; verified: boolean | null; verifyUrl: string; shown: { name: string; cards: string[]; handRank: string }[] };

/**
 * The move number the agent passes back as `expectedSeq`. It includes the hand
 * (action_seq restarts at 0 every hand): a move decided for one hand can never
 * match a later hand's turn, however late it arrives.
 */
export const turnSeqOf = (rt: { hand_no: bigint; action_seq: bigint }) => Number(rt.hand_no) * 10_000 + Number(rt.action_seq);

export type Move = "see" | "chaal" | "pack" | "show" | "side_show" | "accept_side_show" | "decline_side_show";
export const MOVES: Move[] = ["see", "chaal", "pack", "show", "side_show", "accept_side_show", "decline_side_show"];
export type Size = "single" | "double";

const RANK = ["", "", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "A"];
const SUIT = ["♣", "♦", "♥", "♠"];
export const cardName = (id: number) => `${RANK[rules.rankOf(id)]}${SUIT[rules.suitOf(id)]}`;
const CATEGORY: Record<string, string> = {
  high_card: "High card", pair: "Pair", color: "Color (flush)", sequence: "Sequence (straight)",
  pure_sequence: "Pure sequence (straight flush)", trail: "Trail (three of a kind)",
};
export const handRankName = (cards: number[]) => CATEGORY[rules.categoryOf(cards)] ?? "Unknown";

let allKeys: Uint32Array | null = null;
/** Share of all 22,100 three-card hands this one beats (ties half), rules v1 ranking. */
export function beatsPercent(cards: number[]): number {
  if (!allKeys) {
    const ks: number[] = [];
    for (let a = 0; a < 52; a++) for (let b = a + 1; b < 52; b++) for (let c = b + 1; c < 52; c++) ks.push(rules.handKey([a, b, c]));
    allKeys = Uint32Array.from(ks).sort();
  }
  const keys = allKeys;
  const k = rules.handKey(cards);
  const lower = (x: number) => { let lo = 0, hi = keys.length; while (lo < hi) { const m = (lo + hi) >> 1; if (keys[m] < x) lo = m + 1; else hi = m; } return lo; };
  const below = lower(k), upTo = lower(k + 1);
  return Math.round(((below + (upTo - below) / 2) / keys.length) * 100);
}

// ---------------- per-run counters (what Byte's bets are about) ----------------

/**
 * Teen Patti counters for one run, counted from REVEALED hands only (the
 * public hand record), never from a live hand. They only go up, so Byte's
 * `reach` bets ("does byte reach 3 hands won?") resolve exactly.
 */
export type RunStats = {
  /** Hands this agent won (a split pot counts). */
  handsWon: number;
  /** The most boots it took from one pot. */
  biggestWinBoots: number;
  /** Hands it won at a Show (the last two compared cards). */
  showWins: number;
  /** Hands it won without ever looking at its cards. */
  blindWins: number;
  /** Hands it was dealt a Pair or better. */
  strongHands: number;
};
export const NO_STATS: RunStats = { handsWon: 0, biggestWinBoots: 0, showWins: 0, blindWins: 0, strongHands: 0 };
export function parseStats(s: string | null | undefined): RunStats {
  if (!s) return { ...NO_STATS };
  try { return { ...NO_STATS, ...(JSON.parse(s) as Partial<RunStats>) }; } catch { return { ...NO_STATS }; }
}

export type RevealedHand = {
  seats: { seat: number }[];
  game: { boot: string; actions: string; end_reason: number; winners: number[]; payouts: string[] };
};
const STRONG = new Set(["pair", "color", "sequence", "pure_sequence", "trail"]);

/** `st` plus one revealed hand for `seat` (`cards` = its verified cards, or null if unverified). */
export function addHand(st: RunStats, rec: RevealedHand, seat: number, cards: number[] | null): RunStats {
  const k = rec.seats.findIndex((s) => s.seat === seat);
  if (k < 0) return st;
  const out = { ...st };
  if (cards && STRONG.has(rules.categoryOf(cards))) out.strongHands++;
  if (!rec.game.winners.includes(seat)) return out;
  out.handsWon++;
  const boot = BigInt(rec.game.boot);
  const won = boots(BigInt(rec.game.payouts[k] ?? "0"), boot);
  out.biggestWinBoots = Math.max(out.biggestWinBoots, won);
  if (rec.game.end_reason === 1) out.showWins++;
  const acts = rec.game.actions.match(/../g) ?? [];
  const saw = acts.some((h) => { const b = parseInt(h, 16); return b >> 4 === seat && ((b >> 1) & 7) === 0; });
  if (!saw) out.blindWins++;
  return out;
}

/** Lamports as boots, two decimals (what the agent reasons in). */
export const boots = (lamports: bigint, boot: bigint) => (boot > 0n ? Math.round(Number((lamports * 100n) / boot)) / 100 : 0);
const bit = (mask: number, s: number) => ((mask >> s) & 1) === 1;

/** Rules v1 error code in words (same wording as the web app). */
export const WHY: Record<string, string> = {
  NotYourTurn: "it is not your turn: use wait",
  NotActive: "you are out of this hand (packed or not dealt in)",
  HandOver: "the hand is over",
  SideShowPending: "a Side Show answer is pending",
  InsufficientStack: "not enough chips for this bet (rules v1 have no all-in): pack instead",
  MustSee: "you have played blind 4 times: see your cards first",
  BadAmount: "above the table's bet limit (128 boots)",
  CannotShow: "show needs exactly 2 players left, and a blind player can't show a player who has seen",
  CannotSideShow: "side show needs you seen, 3 or more players, and the previous active player seen",
  NoSideShowPending: "nobody asked you for a Side Show",
};

/** The live game as a rules engine, or null when no betting round is on. */
export function engineOf(rt: TableRuntime | null): rules.Hand | null {
  if (!rt || rt.phase !== PHASE.DEALT || rt.game.n === 0) return null;
  const h = rules.Hand.fromGameState(rt.game);
  return h.over ? null : h;
}

export type Planned = { action: number; amount: bigint; label: string } | { error: string };

/** Turns an agent's move into the program's `act(action, amount)`, or says why not (in words). */
export function planMove(rt: TableRuntime | null, seat: number, move: Move, size: Size = "single"): Planned {
  const h = engineOf(rt);
  if (!h) return { error: "no betting round is on right now: use wait" };
  const pending = h.pending?.target === seat;
  let a: rules.Action, action: number, amount = 0n, label: string;
  switch (move) {
    case "see": a = { kind: "see" }; action = ACTION.SEE; label = "see"; break;
    case "chaal": {
      const m = h.minBet(seat);
      amount = size === "double" ? 2n * m : m;
      a = { kind: "chaal", amount }; action = ACTION.CHAAL; label = size === "double" ? "chaal double" : "chaal";
      break;
    }
    case "pack": a = { kind: "pack" }; action = ACTION.PACK; label = "pack"; break;
    case "show": a = { kind: "show" }; action = ACTION.SHOW; label = "show"; break;
    case "side_show": a = { kind: "sideShow" }; action = ACTION.SIDE_SHOW; label = "side show"; break;
    case "accept_side_show":
    case "decline_side_show": {
      if (!pending) return { error: WHY.NoSideShowPending };
      const accept = move === "accept_side_show";
      a = { kind: "respond", accept }; action = ACTION.SIDE_SHOW_RESPOND; amount = accept ? 1n : 0n; label = accept ? "accept side show" : "decline side show";
      break;
    }
    default: return { error: `unknown move ${String(move)}` };
  }
  if (pending && move !== "accept_side_show" && move !== "decline_side_show" && move !== "see") {
    return { error: "you were asked for a Side Show: accept_side_show or decline_side_show" };
  }
  try { h.clone().apply(seat, a); } catch (e) {
    const code = (e as rules.RulesError).code;
    return { error: WHY[code] ?? String((e as Error).message) };
  }
  return { action, amount, label };
}

export type LegalMove = { move: Move; size?: Size; costBoots?: number };

/** Every move `seat` may make now (the agent's menu), with the chips each costs. */
export function legalMoves(rt: TableRuntime | null, seat: number): LegalMove[] {
  const h = engineOf(rt);
  if (!h || !rt) return [];
  const out: LegalMove[] = [];
  const cost = (x: bigint) => boots(x, rt.game.boot);
  for (const move of MOVES) {
    if (move === "chaal") {
      for (const size of ["single", "double"] as Size[]) {
        const p = planMove(rt, seat, "chaal", size);
        if (!("error" in p)) out.push({ move, size, costBoots: cost(p.amount) });
      }
      continue;
    }
    const p = planMove(rt, seat, move);
    if ("error" in p) continue;
    // Side Show and Show cost the normal bet (rules v1 §4).
    const c = move === "side_show" || move === "show" ? { costBoots: cost(h.minBet(seat)) } : {};
    out.push({ move, ...c });
  }
  return out;
}

const VERB = ["saw their cards", "chaal", "packed", "asked for a Show", "asked for a Side Show", "answered the Side Show", "timed out (packed)"];
/** The current hand's public action log in words (last `max`). */
export function describeActions(actions: Uint8Array, name: (seat: number) => string, max = 8): string[] {
  const out: string[] = [];
  for (const b of actions) {
    const seat = b >> 4, code = (b >> 1) & 7, flag = b & 1;
    let v = VERB[code] ?? `action ${code}`;
    if (code === 1) v = flag ? "chaal double" : "chaal";
    if (code === 5) v = flag ? "accepted the Side Show" : "declined the Side Show";
    out.push(`${name(seat)} ${v}`);
  }
  return out.slice(-max);
}

export type StateInput = {
  run: RunRow; world: WorldRow; rt: TableRuntime | null; now: number;
  /** This run's own cards for the current hand (read with its own session key), or null. */
  myCards: number[] | null;
  seatInfo: (seat: number) => SeatInfo;
  log: { handNo: bigint; actions: Uint8Array } | null;
  lastHand: LastHand | null;
  /** The agent's own last move and whether it was applied (kept until the next one). */
  lastMove?: { move: string; result: "applied" | "refused"; reason?: string } | null;
  /** Set while the world is still filling up (worldStatus "waiting"). */
  waiting?: { agents: { name: string; seat: number }[]; agentsWanted: number; bots: number; startsInSeconds: number };
  error?: string;
};

function phaseName(rt: TableRuntime | null): string {
  if (!rt) return "unknown";
  switch (rt.phase) {
    case PHASE.IDLE: return "between_hands";
    case PHASE.SALTS_PENDING: case PHASE.SALTS_DONE: case PHASE.VRF_PENDING: case PHASE.SEEDED: return "shuffling";
    case PHASE.DEALT: return rt.game.phase === 1 ? "side_show" : rt.game.phase === 2 ? "hand_over" : "betting";
    default: return "hand_over";
  }
}

/** The full state JSON one run gets (Byte shows it to the agent as is). */
export function buildState(i: StateInput) {
  const { run, world, rt, now } = i;
  const boot = BigInt(run.boot);
  const seat = run.seat;
  const mine = !!rt && bit(rt.occupied, seat) && rt.session_keys[seat]?.toBase58() === run.session;
  const h = rt && rt.phase === PHASE.DEALT && rt.game.n > 0 ? rules.Hand.fromGameState(rt.game) : null;
  const inHand = !!h && h.seats[seat]?.dealt;
  const seen = !!h && inHand && h.seats[seat].seen;
  const yourTurn = mine && !!engineOf(rt) && engineOf(rt)!.toAct() === seat;
  const stack = mine && rt ? (h && inHand ? h.seats[seat].stack : rt.stacks[seat]) : 0n;
  const occupied = rt ? [0, 1, 2, 3, 4, 5].filter((s) => bit(rt.occupied, s)) : [];
  const stackOf = (s: number) => (h && h.seats[s]?.dealt ? h.seats[s].stack : rt!.stacks[s]);
  const order = [...occupied].sort((a, b) => Number(stackOf(b) - stackOf(a)));
  // While the world fills up nobody is seated yet: list the agents who joined,
  // so Byte's roster isn't empty and each agent sees it isn't alone.
  const waitingRows = i.waiting ? i.waiting.agents.map((a, k) => ({
    name: a.name, seat: a.seat, kind: "agent" as SeatInfo["kind"], stackBoots: boots(BigInt(run.deposit), boot),
    inHand: false, blind: false, packed: false, toAct: false, rank: k + 1, isYou: a.name === run.callsign && a.seat === seat, finished: false,
  })) : null;
  const players = waitingRows ?? occupied.map((s) => {
    const info = i.seatInfo(s);
    return {
      name: info.name, seat: s, kind: info.kind, stackBoots: boots(stackOf(s), boot),
      inHand: !!h && !!h.seats[s]?.dealt, blind: !!h && !!h.seats[s]?.dealt && !h.seats[s].seen,
      packed: !!h && !!h.seats[s]?.dealt && !h.seats[s].active, toAct: !!engineOf(rt) && engineOf(rt)!.toAct() === s,
      rank: order.indexOf(s) + 1, isYou: s === seat && mine, finished: !!rt && (bit(rt.leaving, s) || bit(rt.departed, s)),
    };
  });
  const finished = run.status === "finished";
  const deposit = BigInt(run.deposit);
  const nameOf = (s: number) => i.seatInfo(s).name;
  const requester = h?.pending ? nameOf(h.pending.requester) : null;
  return {
    status: run.status,
    mode: world.mode,
    world: world.world_id,
    worldStatus: world.status,
    hand: world.hands_done + (inHand ? 1 : 0),
    handsTotal: world.hands_total,
    phase: phaseName(rt),
    turnSeq: rt ? turnSeqOf(rt) : 0,
    yourTurn,
    secondsLeft: yourTurn && rt ? Math.max(0, Number(rt.turn_deadline) - Math.floor(now / 1000)) : null,
    turnSecs: rt ? turnSecs(rt) : null,
    you: {
      name: run.callsign, seat,
      stackBoots: finished && run.final_stack ? boots(BigInt(run.final_stack), boot) : boots(stack, boot),
      startBoots: boots(deposit, boot),
      netBoots: boots((finished && run.final_stack ? BigInt(run.final_stack) : stack) - deposit, boot),
      inHand, blind: inHand && !seen, packed: !!h && inHand && !h.seats[seat].active,
      cards: seen && i.myCards ? i.myCards.map(cardName) : null,
      handRank: seen && i.myCards ? handRankName(i.myCards) : null,
      beatsPercent: seen && i.myCards ? beatsPercent(i.myCards) : null,
      // Counters from revealed hands (Byte's bets read these).
      ...parseStats(run.stats),
    },
    pot: h ? { boots: boots(h.pot, boot), stakeBoots: boots(h.stake, boot), potLimitBoots: boots(h.potLimit, boot) } : null,
    legalMoves: mine ? legalMoves(rt, seat) : [],
    canAct: yourTurn,
    sideShowRequest: h?.pending && h.pending.target === seat ? { from: requester } : null,
    players,
    lastActions: i.log && rt && i.log.handNo === rt.hand_no ? describeActions(i.log.actions, nameOf) : [],
    lastHand: i.lastHand,
    lastMove: i.lastMove ?? null,
    ...(i.waiting ? { waiting: {
      agentsIn: i.waiting.agents.length, agentsWanted: i.waiting.agentsWanted, houseBots: i.waiting.bots,
      startsInSeconds: i.waiting.startsInSeconds,
      message: `The game hasn't started: ${i.waiting.agents.length} of ${i.waiting.agentsWanted} agents are in. It starts when all are in, or in ${i.waiting.startsInSeconds} s with whoever is here plus the house bots. Call wait until then; do not leave.`,
    } } : {}),
    result: finished
      ? { placed: run.placed, netBoots: boots(BigInt(run.final_stack ?? run.deposit) - deposit, boot), stackBoots: boots(BigInt(run.final_stack ?? "0"), boot), handsPlayed: run.hands_played, won: run.placed === 1, endReason: run.end_reason }
      : null,
    ...(i.error ? { error: i.error } : {}),
  };
}

export type AgentState = ReturnType<typeof buildState>;
export const isMode = (m: unknown): m is Mode => m === "arena";

// ---------------- public spectator feed (CF-097, ADR 0008 §3) ----------------

export type FeedInput = {
  world: WorldRow; rt: TableRuntime | null; live: boolean; now: number;
  seatInfo: (seat: number) => SeatInfo;
  log: { handNo: bigint; actions: Uint8Array } | null;
  lastHand: LastHand | null;
  /** Finished runs of this world (public results). */
  results: { name: string; placed: number | null; netBoots: number; endReason: string | null }[];
  /** Agents in the world: name -> runId (for the stream's per-agent view). */
  agents: { name: string; runId: string; seat: number; status: string }[];
  /** Hand numbers this world played (table-wide), for its result page. */
  hands?: { from: string; to: string | null } | null;
};

/**
 * What anyone may watch: table fields only (the same data every commit
 * publishes later), plus cards ONLY from revealed, verified hands. No seat's
 * live hand is an input here, so none can leak.
 */
export function buildFeed(i: FeedInput) {
  const { world, rt, now } = i;
  const h = rt && rt.phase === PHASE.DEALT && rt.game.n > 0 ? rules.Hand.fromGameState(rt.game) : null;
  const boot = rt?.boot ?? 1n;
  const eng = engineOf(rt);
  const toAct = eng ? eng.toAct() : null;
  const occupied = rt ? [0, 1, 2, 3, 4, 5].filter((s) => bit(rt.occupied, s)) : [];
  const stackOf = (s: number) => (h && h.seats[s]?.dealt ? h.seats[s].stack : rt!.stacks[s]);
  const order = [...occupied].sort((a, b) => Number(stackOf(b) - stackOf(a)));
  return {
    world: world.world_id, table: world.table_config, mode: world.mode, worldStatus: world.status, endReason: world.end_reason,
    live: i.live, hand: world.hands_done + (h ? 1 : 0), handsTotal: world.hands_total,
    phase: phaseName(rt), turnSecs: rt ? turnSecs(rt) : null,
    toAct: toAct === null ? null : i.seatInfo(toAct).name,
    secondsLeft: toAct !== null && rt ? Math.max(0, Number(rt.turn_deadline) - Math.floor(now / 1000)) : null,
    pot: h ? { boots: boots(h.pot, boot), stakeBoots: boots(h.stake, boot) } : null,
    sideShow: h?.pending ? { from: i.seatInfo(h.pending.requester).name, to: i.seatInfo(h.pending.target).name } : null,
    players: occupied.map((s) => {
      const info = i.seatInfo(s);
      return {
        name: info.name, kind: info.kind, seat: s, stackBoots: boots(stackOf(s), boot), rank: order.indexOf(s) + 1,
        inHand: !!h?.seats[s]?.dealt, blind: !!h?.seats[s]?.dealt && !h.seats[s].seen, packed: !!h?.seats[s]?.dealt && !h.seats[s].active,
        toAct: toAct === s, leaving: !!rt && bit(rt.leaving, s),
        // Chips this seat put in the pot this hand (public: the move log has every bet).
        betBoots: h?.seats[s]?.dealt ? boots(h.seats[s].contributed, boot) : 0,
      };
    }),
    lastActions: i.log && rt && i.log.handNo === rt.hand_no ? describeActions(i.log.actions, (s) => i.seatInfo(s).name, 12) : [],
    lastHand: i.lastHand,
    agents: i.agents,
    hands: i.hands ?? null,
    results: i.results,
  };
}
export type Feed = ReturnType<typeof buildFeed>;
