import { Dashboard } from "@/components/Dashboard";
import { TopBar } from "@/components/TopBar";

export const metadata = { title: "Dashboard · Card Flex" };

export default function DashboardPage() {
  return (
    <>
      <TopBar />
      <div className="stage-bg" aria-hidden />
      <main className="stage">
        <Dashboard />
      </main>
    </>
  );
}
