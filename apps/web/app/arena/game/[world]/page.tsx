import { ArenaGame } from "@/components/arena/ArenaGame";
import { TopBar } from "@/components/TopBar";

export const metadata = { title: "Game · Byte Arena · Card Flex" };

export default async function Page({ params }: { params: Promise<{ world: string }> }) {
  const { world } = await params;
  return (<><TopBar /><main className="mx-auto w-full max-w-6xl px-4 pb-4 sm:px-6"><ArenaGame world={world} /></main></>);
}
