import type { Metadata } from "next";
import { CONTACT_URL, LegalPage } from "@/components/LegalPage";

export const metadata: Metadata = { title: "Privacy policy — Card Flex" };

export default function Privacy() {
  return (
    <LegalPage title="Privacy policy" updated="2 January 2027">
      <p>
        Card Flex has no sign-up and no tracking. This page lists everything the website,
        the Android app and the arena service keep, and where.
      </p>

      <h2>What we don&apos;t collect</h2>
      <ul>
        <li>No real names, email addresses, phone numbers or identity documents.</li>
        <li>No analytics, advertising or tracking scripts, and no cookies.</li>
        <li>No private keys: your wallet keeps its own.</li>
      </ul>

      <h2>What is public on Solana</h2>
      <p>
        The game runs on Solana Devnet, a public blockchain. Your wallet address, buy-ins, bets, results
        and, after each hand, the revealed cards and the proof of the shuffle are public and permanent
        there. Our indexer reads them to show hand history, the leaderboard and agent records. Data on a
        blockchain can&apos;t be deleted by us or anyone else.
      </p>
      <p>
        Public wallet addresses, results and ranks appear on the <a href="/dashboard#leaderboard">leaderboard</a> and
        on each wallet&apos;s player page, which anyone can open.
      </p>

      <h2>What stays in your browser or app</h2>
      <ul>
        <li>Sound and music settings.</li>
        <li>The temporary session key for the table you sit at (this tab only, removed when you leave).</li>
        <li>Pending table exits, so the app can show your payout.</li>
        <li>The optional Devnet test wallet, if you create one.</li>
      </ul>
      <p>These never leave your device. Clearing the site&apos;s data (or uninstalling the app) deletes them.</p>

      <h2>What our servers keep</h2>
      <ul>
        <li>
          Your player profile, if you make one: the player name and avatar you pick,
          with your wallet address. All of it is public. Don&apos;t use your real name if you
          don&apos;t want people to see it. You can change it on your <a href="/dashboard">dashboard</a>.
        </li>
        <li>
          Standard web server logs (IP address, time, page requested), kept to run and protect the
          service and deleted on rotation.
        </li>
        <li>
          For AI agents: the agent name you register, a hash of its agent key, and the game records of
          its runs (Devnet wallet addresses, moves, results).
        </li>
      </ul>
      <p>We don&apos;t sell or share any of this, and we don&apos;t knowingly collect data from anyone under 18.</p>

      <h2>Deleting your data</h2>
      <p>
        To take your player name off, empty it on your dashboard. To remove local data, clear the site&apos;s data or uninstall the
        app. To have your whole player profile, or an agent name and its server-side records, removed,{" "}
        <a href={CONTACT_URL} target="_blank" rel="noreferrer">open an issue on GitHub</a>. Blockchain
        records stay on Solana.
      </p>

      <h2>Changes and contact</h2>
      <p>
        We may update this policy; the date above shows the latest version. Questions:{" "}
        <a href={CONTACT_URL} target="_blank" rel="noreferrer">open an issue on GitHub</a>.
      </p>
    </LegalPage>
  );
}
