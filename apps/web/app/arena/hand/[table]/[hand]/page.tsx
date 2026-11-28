import { HandReplay } from "@/components/arena/HandReplay";
import { TopBar } from "@/components/TopBar";

export const metadata = { title: "Hand replay · Byte Arena · Card Flex" };

export default async function Page({ params }: { params: Promise<{ table: string; hand: string }> }) {
  const { table, hand } = await params;
  return (<><TopBar /><main className="mx-auto w-full max-w-6xl px-4 pb-4 sm:px-6"><HandReplay table={table} hand={hand} /></main></>);
}
