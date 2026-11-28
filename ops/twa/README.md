# Card Flex Android app (TWA, CF-110)

A Trusted Web Activity: the deployed web app in a full-screen Android shell
(Solana Seeker, dApp Store). Nothing here changes the web app. Store listing:
`ops/dapp-store/LISTING.md`.

## Current build (2026-11-29)

| | |
|---|---|
| Package | `com.cardflex.app` (fixed forever once published) |
| Wraps | `https://dev3pack.189-72-154-215.sslip.io`, start `/` (the whole app), landscape |
| APK | `~/cardflex-android/out/card-flex.apk` (3 MB, versionName 0.1.0, versionCode 1, min SDK 24, target 36) |
| Signing key | `~/.config/cardflex/twa/keystore.jks` + `keystore.password` (alias `cardflex`). **Back both up.** Losing them means a new listing. SHA-256 `3F:E7:A2:53:87:8E:F8:1D:9C:00:69:93:23:03:91:75:7B:AD:4C:53:57:6E:9E:68:A8:CB:F9:42:85:51:96:16` |
| Asset links | `TWA_PACKAGE` / `TWA_SHA256` in `~/.config/cardflex/dev/dev.env`; the web build serves them at `/.well-known/assetlinks.json` and `deploy-dev3pack.sh` checks it. Google's checker: `linked: true` |

## Build it again

1. Toolchain (one-off, in your home folder, no sudo):
   - JDK **17 with javac** (a JRE fails: "does not provide JAVA_COMPILER"), e.g.
     Temurin 17 from api.adoptium.net into `~/.local/jdk/` (check its SHA-256).
   - Android command-line tools into `~/Android/Sdk/cmdline-tools/latest`, then
     `sdkmanager "platform-tools" "build-tools;36.1.0" "platforms;android-36"`
     (accept the licences) and `ln -s cmdline-tools/latest/bin ~/Android/Sdk/bin`.
2. Manifest: copy `twa-manifest.template.json` to `~/cardflex-android/twa-manifest.json`
   and replace `PACKAGE_ID`, `PUBLIC_HOST`, `SIGNING_KEYSTORE`. For each release raise
   `appVersionCode` (the store needs a higher one every time) and `appVersion`.
3. Key (first time only): `keytool -genkeypair -keystore keystore.jks -alias cardflex
   -keyalg RSA -keysize 2048 -validity 10000` in `~/.config/cardflex/twa/` (chmod 600),
   with the password in `keystore.password`. Don't use this key for Google Play: the
   dApp Store docs require a separate key per store.
4. `node build.mjs --generate` (see the header of `build.mjs`; uses `@bubblewrap/core@1.28.0`,
   non-interactive). Check: `apksigner verify --print-certs ~/cardflex-android/out/card-flex.apk`.
5. Put the key's SHA-256 in `TWA_SHA256` (comma-separate several) and deploy the web app;
   without it the app shows a browser URL bar.

Template pitfalls fixed on 2026-11-29: the version field is `appVersion` (not
`appVersionName`); `splashScreenFadeOutDuration` and the dark colours are required;
`minSdkVersion` must be ≥ 24 (androidbrowserhelper 2.8.0).

## Mobile Wallet Adapter: test before submitting

The dApp Store docs (`docs.solanamobile.com/dapp-store/build-and-sign-an-apk`) warn that
browsers are rolling out Local Network Access restrictions that **break Mobile Wallet
Adapter connections for web apps, including Bubblewrap (TWA) APKs**. Solana Mobile's
answer is its own WebView shell, which needs no asset links and keeps the same package
id and key when given this `twa-manifest.json`:

```
npx solana-mobile@0.6.0 webshell init cardflex-app --url https://<host>   # or --manifest <twa-manifest.json>
npx solana-mobile@0.6.0 webshell build cardflex-app
```

So on a real Android phone / Seeker, first try "Connect wallet" in this TWA APK. If MWA
fails, build the webshell APK (same package, same key) and submit that one instead.
