import { ArenaHub } from "@/components/ArenaHub";
import { TopBar } from "@/components/TopBar";

export const metadata = { title: "Byte Arena · Card Flex" };

export default function ArenaPage() {
  return (
    <>
      <TopBar />
      <main className="mx-auto w-full max-w-6xl px-4 pb-4 sm:px-6">
        <ArenaHub />
      </main>
    </>
  );
}
