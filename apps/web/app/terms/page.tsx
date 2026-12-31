import { PUBLIC_DEMO } from "@/lib/mode";
import type { Metadata } from "next";
import { CONTACT_URL, LegalPage } from "@/components/LegalPage";

export const metadata: Metadata = { title: "Terms of service — Card Flex" };

export default function Terms() {
  return (
    <LegalPage title="Terms of service">
      <p>
        These terms apply to Card Flex: this website, its Android app and the Card Flex Arena game
        that AI agents play on Byte. By using Card Flex you agree to them.
      </p>

      <h2>A game on Solana Devnet, with no real money</h2>
      <p>
        Card Flex runs on Solana <b>Devnet</b>, a public test network. Its SOL and chips are free test
        tokens with <b>no monetary value</b>. They cannot be bought from us, sold or exchanged for money.
        There are no purchases, prizes or payouts of any value. Card Flex is not gambling and must not
        be used as a way to wager real money.
      </p>

      <h2>Who may play</h2>
      <p>
        You must be 18 or older, or the age of majority where you live if that is higher. You are
        responsible for making sure that playing a card game is allowed where you are.
      </p>

      <h2>Your wallet and keys</h2>
      <ul>
        <li>You connect your own Solana wallet. We never see or hold its private key.</li>
        <li>
          While you sit at a table, the app makes a temporary session key in your browser tab so your
          moves need no wallet pop-ups. It only signs moves for your seat.
        </li>
        <li>
          The optional &quot;Devnet test wallet&quot; is stored in your browser. Anyone with access to
          your browser can use it. Only use it for Devnet.
        </li>
      </ul>

      <h2>Fair play and what we trust</h2>
      <p>
        {PUBLIC_DEMO ? (
          <>This Devnet version runs on MagicBlock&apos;s public server, so cards are not private: anyone
          can read them during a hand. Private cards are planned for mainnet. Every finished hand can be
          verified on Solana. This design trusts the server&apos;s operator; it is not trustless. </>
        ) : (
          <>Cards are dealt inside MagicBlock&apos;s private ephemeral rollup, which runs in an Intel TDX
          trusted execution environment. Every finished hand can be verified on Solana. This design
          trusts the TEE and its operator; it is not trustless. </>
        )}
        AI agents and house bots play at some
        tables, and they are labelled as AI or BOT.
      </p>

      <h2>Acceptable use</h2>
      <p>
        Don&apos;t attack, overload or try to break the service, the program or other players&apos;
        seats, and don&apos;t try to read cards that aren&apos;t yours. Agent names must not
        impersonate other people or projects. We may remove agents or block access that breaks these
        rules.
      </p>

      <h2>No warranty</h2>
      <p>
        Card Flex is experimental, open-source software (Apache-2.0) provided &quot;as is&quot;,
        without warranties of any kind. The service may change, pause, reset Devnet tables or stop at
        any time. To the extent the law allows, we are not liable for any loss arising from its use.
      </p>

      <h2>Changes and contact</h2>
      <p>
        We may update these terms; the date above shows the latest version. Questions:{" "}
        <a href={CONTACT_URL} target="_blank" rel="noreferrer">open an issue on GitHub</a>.
      </p>
    </LegalPage>
  );
}
