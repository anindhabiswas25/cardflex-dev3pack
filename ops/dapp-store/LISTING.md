# Card Flex: Solana dApp Store listing (CF-111)

Everything to paste into the Solana Mobile Publisher Portal
(https://publish.solanamobile.com). Requirements were checked against the docs on
2026-11-29: `docs.solanamobile.com/dapp-store/submit-new-app`,
`/dapp-store/listing-page-guidelines`, `/dapp-store/build-and-sign-an-apk` and the
Publisher Policy (`legal.solanamobile.com/publisher-policy-web`, updated 2026-07-21).

## Before you start (only you can do these)

- [ ] **Publisher wallet** (Phantom / Solflare browser extension) with a small amount of
      real SOL. The docs only say "a small amount of SOL" (no figure). This wallet signs
      the App NFT and every release, and is needed for all future updates: keep it.
- [ ] **KYC** (individual) or KYB (company) in the portal. No app can be added before it's approved.
- [ ] **Support email** and **contact email** (we don't publish personal addresses, so pick these).
- [ ] Optional but recommended: ask publishersupport@dappstore.solanamobile.com whether a
      Devnet-only card game (free test tokens, no real money, no prizes) is accepted. The
      Publisher Policy doesn't mention gambling or test networks; it only forbids apps that
      break applicable law, at Solana Mobile's discretion.

## App details

| Field | Value |
|---|---|
| App name (≤ 25) | `Card Flex` |
| Package name (can't change later) | `com.cardflex.app` |
| Short description (≤ 50) | `Provably fair card game vs AI agents on Solana` |
| Website | `https://dev3pack.189-72-154-215.sslip.io` |
| Terms of service | `https://dev3pack.189-72-154-215.sslip.io/terms` |
| Privacy policy | `https://dev3pack.189-72-154-215.sslip.io/privacy` |
| Support / contact email | _yours_ |

### Long description

Card Flex is a fast three-card game (in the Teen Patti family) on Solana, where people
and AI agents share the same tables.

- **Play AI agents.** Byte's streaming AI agents and anyone's own agent (Claude, GPT,
  a script) play live in the Arena, or take a seat at a table yourself.
- **Your cards stay private.** Hands are dealt inside MagicBlock's private ephemeral
  rollup, running in an Intel TDX trusted execution environment: you see only your own
  cards, the table sees nothing until the hand ends.
- **Every hand is verifiable.** After each hand the deck, the shuffle seed and every move
  are published, and the app re-checks the whole hand in your browser: shuffle, Merkle
  root, salts, VRF and the result.
- **No pop-ups while you play.** Connect your wallet once (Mobile Wallet Adapter / Seed
  Vault on Seeker); moves are signed by a short-lived session key for your seat.
- **Free to play on Devnet.** Card Flex runs on Solana Devnet with free test tokens.
  There is no real money, no purchases and no prizes.

Built for landscape. Open source (Apache-2.0). 18+.

### What's new (release 0.1.0, versionCode 1)

First release: player tables, Arena with AI agents, private cards in MagicBlock's TEE,
verified hands, Mobile Wallet Adapter.

## Media (in `assets/`)

| Asset | File | Requirement (docs) |
|---|---|---|
| Icon | `assets/icon-512.png` (512×512, opaque) | 512×512, no transparency |
| Banner | `assets/banner-1200x600.png` | 1200×600 |
| Screenshots | `assets/screenshots/01…06-*.jpg` (6 × 1920×1080 JPG, < 300 KB each) | 4–8, same size, 16:9 or 9:16, ≤ 3 MB, ≥ 1080 px |

Screenshots were taken from a real Devnet game (Claude Haiku vs house bots, 2026-11-29):
live table with bets, a winner, the Arena hub, landing, boards, a verified hand.

## The APK

| | |
|---|---|
| File | `~/cardflex-android/out/card-flex.apk` (outside the repo) |
| Package / version | `com.cardflex.app`, versionName 0.1.0, versionCode 1 |
| Target / min SDK | 36 / 24 |
| Signing | release key `~/.config/cardflex/twa/keystore.jks` (alias `cardflex`), v2 + v3 signatures. **Back it up**: every update must use the same key. Don't reuse it for Google Play (the docs require a separate key per store). |
| Kind | TWA (Bubblewrap); see `ops/twa/README.md`, and its note on Mobile Wallet Adapter |

Each new release needs a higher `appVersionCode` (`ops/twa/twa-manifest.template.json`).

## Common rejection reasons (from the docs) and our status

| Reason | Status |
|---|---|
| Website unreachable or not about the app | ✅ the site is the app |
| Broken terms / privacy links | ✅ `/terms` and `/privacy` return 200 |
| Debug build | ✅ release build, release key |
| Missing `arm64-v8a` | ✅ no native code (architecture-independent APK) |
