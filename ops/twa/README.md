# Card Flex Android app (TWA, CF-110)

A Trusted Web Activity: the deployed web app in a full-screen Android shell
(Solana Seeker, dApp Store). It wraps the PUBLIC site, so build it after the
live update; nothing here changes the web app.

1. Pick the package id (e.g. `com.<team>.cardflex`) and the public host.
2. Copy `twa-manifest.template.json` OUTSIDE the repo, replace `PACKAGE_ID`,
   `PUBLIC_HOST`, `SIGNING_KEYSTORE`.
3. `pnpm dlx @bubblewrap/cli@1.28.0 build --manifest <copy>` (first run
   installs the Android SDK; JDK 17+). It creates the signing keystore if
   missing: keep it and its passwords outside the repo, backed up. Losing it
   means a new app listing.
4. `keytool -list -v -keystore <keystore> -alias cardflex` → SHA-256
   fingerprint. Build the web app with `TWA_PACKAGE=<package id>` and
   `TWA_SHA256=<fingerprint>` (comma-separate several, e.g. the dApp Store
   re-signing key): `/.well-known/assetlinks.json` then claims the app, and
   the URL bar disappears.
5. Install `app-release-signed.apk` on a real device: wallet connect uses
   the Mobile Wallet Adapter (CF-109, Seed Vault on Seeker).

Check the Solana dApp Store's current publishing requirements before
submitting (CF-111); promise nothing until confirmed.
