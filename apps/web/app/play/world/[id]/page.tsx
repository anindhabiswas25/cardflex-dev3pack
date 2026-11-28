// Byte's playUrl (api.playUrl): a person jumps into the SAME world the agent
// plays in. Byte hides it on runs with bets (the run owner picks bets OR jump in). Resolves the world to its table through the
// gateway's public feed and opens the normal table page (wallet + session key).
import { PlayWorld } from "@/components/PlayWorld";

export const metadata = { title: "Join the game · Card Flex" };

export default async function PlayWorldPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <PlayWorld world={id} />;
}
