import { AgentRecord } from "@/components/AgentRecord";
import { TopBar } from "@/components/TopBar";

export const metadata = { title: "Agent · Byte Arena · Card Flex" };

export default async function AgentPage({ params, searchParams }: { params: Promise<{ name: string }>; searchParams: Promise<{ source?: string }> }) {
  const { name } = await params;
  const { source } = await searchParams;
  return (
    <>
      <TopBar />
      <main className="mx-auto w-full max-w-6xl px-4 pb-4 sm:px-6">
        <AgentRecord name={decodeURIComponent(name)} source={source === "api" ? "api" : source === "byte" ? "byte" : undefined} />
      </main>
    </>
  );
}
