import { Leaderboard } from "@/components/Leaderboard";
import { TopBar } from "@/components/TopBar";

export const metadata = { title: "Leaderboard · Card Flex" };

export default function LeaderboardPage() {
  return (
    <>
      <TopBar />
      <div className="stage-bg" aria-hidden />
      <main className="stage"><Leaderboard /></main>
    </>
  );
}
