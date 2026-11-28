// CF-103: Byte's watchUrl (https://…/watch/{{runId}}): the table of the world
// this run plays in, with the run's agent at the front. Read-only.
import { WatchRun } from "@/components/WatchRun";

export const metadata = { title: "Card Flex Arena · live" };

export default async function WatchRunPage({ params }: { params: Promise<{ runId: string }> }) {
  const { runId } = await params;
  return <WatchRun runId={runId} />;
}
