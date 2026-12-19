// CF-103: Byte's watchUrl (https://…/watch/{{runId}}): the table of the world
// this run plays in, with the run's agent at the front. Read-only.
import { WatchRun } from "@/components/WatchRun";

export const metadata = { title: "Card Flex Arena · live" };

export default async function WatchRunPage({ params, searchParams }: { params: Promise<{ runId: string }>; searchParams: Promise<{ k?: string | string[] }> }) {
  const { runId } = await params;
  const { k } = await searchParams;
  // `k` = the run's watch key (Byte's watchUrl carries it): unlocks the agent's own seen cards.
  return <WatchRun runId={runId} watchKey={typeof k === "string" ? k : null} />;
}
