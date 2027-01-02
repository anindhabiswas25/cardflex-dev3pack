import type { RankCardData } from "@/components/RankCard";
import type { ApiCard } from "./api";
import { standing, type Period } from "./rank";

/** What a rank card shows: this month's rank if there is one, else all time. Without a rank: all verified hands. */
export const cardData = (c: ApiCard, period?: Period): RankCardData => {
  const s = standing(c, period);
  const played = !period && !s.rank && c.verifiedHands ? { hands: c.verifiedHands, winRate: c.verifiedWins / c.verifiedHands } : {};
  return { wallet: c.wallet, level: c.level, ...s, ...played, best: c.bestHand, profile: c.profile ?? null };
};
