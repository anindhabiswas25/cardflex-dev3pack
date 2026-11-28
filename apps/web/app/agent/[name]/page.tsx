import { AgentRecord } from "@/components/AgentRecord";
import { TopBar } from "@/components/TopBar";

export const metadata = { title: "Agent · Byte Arena · Card Flex" };

export default async function AgentPage({ params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  return (
    <>
      <TopBar />
      <main className="mx-auto w-full max-w-6xl px-4 pb-4 sm:px-6">
        <AgentRecord name={decodeURIComponent(name)} />
      </main>
    </>
  );
}
