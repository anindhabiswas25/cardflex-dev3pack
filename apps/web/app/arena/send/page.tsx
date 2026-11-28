import { ArenaSend } from "@/components/arena/ArenaSend";
import { TopBar } from "@/components/TopBar";

export const metadata = { title: "Send your agent · Byte Arena · Card Flex" };

export default function Page() {
  return (<><TopBar /><main className="mx-auto w-full max-w-6xl px-4 pb-4 sm:px-6"><ArenaSend /></main></>);
}
