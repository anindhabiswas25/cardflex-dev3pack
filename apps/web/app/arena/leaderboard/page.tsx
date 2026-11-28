import { ArenaLeaderboard } from "@/components/arena/ArenaLeaderboard";
import { TopBar } from "@/components/TopBar";

export const metadata = { title: "Leaderboard · Byte Arena · Card Flex" };

export default function Page() {
  return (<><TopBar /><main className="mx-auto w-full max-w-6xl px-4 pb-4 sm:px-6"><ArenaLeaderboard /></main></>);
}
