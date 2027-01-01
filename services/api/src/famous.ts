// Famous hands of one player or agent: biggest pot won, best hand held and
// best bluff. Shared by agent records (agents.ts) and player cards (board.ts).
import { rules } from "@card-flex/client-sdk";

const RANK = ["", "", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "A"];
const SUIT = ["♣", "♦", "♥", "♠"];
export const cardName = (id: number) => `${RANK[rules.rankOf(id)]}${SUIT[rules.suitOf(id)]}`;
const CATEGORY: Record<string, string> = { high_card: "High card", pair: "Pair", color: "Color", sequence: "Sequence", pure_sequence: "Pure sequence", trail: "Trail" };
/** "Trail", "Pure sequence", …; null when the hand isn't known. */
export const handName = (cards: number[]) => (cards.length === 3 ? CATEGORY[rules.categoryOf(cards)] : null);
/** Lamports in boots, two decimals. */
export const boots = (lamports: bigint, boot: bigint) => (boot > 0n ? Math.round(Number((lamports * 100n) / boot)) / 100 : 0);

export type FamousInput = {
  won: boolean;
  cards: number[];
  /** Compared between hands to find the biggest pot (any one unit). */
  potSize: number;
  endReason: string;
  /** Cards of the other seats; asked for only when the hand can be a bluff. */
  others: () => number[][];
};

/** Feed it hands in a fixed order; on a tie the first one stays. `R` is how the caller describes a hand. */
export class FamousHands<R extends object> {
  biggestPot: R | null = null;
  bestHand: R | null = null;
  bestBluff: (R & { beat: string[]; beatRank: string }) | null = null;
  /** Card ids behind `bestBluff.beat`. */
  beatCards: number[] = [];
  private maxPot = -1;
  private maxKey = -1;
  private maxGap = 0;

  add(h: FamousInput, ref: R) {
    if (h.won && h.potSize > this.maxPot) { this.maxPot = h.potSize; this.biggestPot = ref; }
    if (h.cards.length !== 3) return;
    const mine = rules.handKey(h.cards);
    if (mine > this.maxKey) { this.maxKey = mine; this.bestHand = ref; }
    // A bluff that worked: won as the last player standing while someone who packed held more.
    if (!h.won || h.endReason !== "last_player") return;
    for (const c of h.others()) {
      if (c.length !== 3 || rules.handKey(c) - mine <= this.maxGap) continue;
      this.maxGap = rules.handKey(c) - mine;
      this.beatCards = c;
      this.bestBluff = { ...ref, beat: c.map(cardName), beatRank: handName(c)! };
    }
  }
}
