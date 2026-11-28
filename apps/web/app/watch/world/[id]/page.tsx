// CF-103: one world's table for everyone (one embed for a multi-agent world;
// also the "watch" link in the arena hub and the Seeker app). Read-only.
import { WatchTable } from "@/components/WatchTable";

export const metadata = { title: "Card Flex Arena · live" };

export default async function WatchWorldPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <WatchTable world={id} />;
}
