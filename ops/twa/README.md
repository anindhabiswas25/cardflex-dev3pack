# Card Flex Android app (TWA, CF-110)

Card Flex for Android and **Solana Seeker**: the whole game in a full-screen app
(package `com.cardflex.app`). **[Download the APK](https://github.com/anindhabiswas25/cardflex-dev3pack/releases/latest/download/card-flex.apk)**
([release notes](https://github.com/anindhabiswas25/cardflex-dev3pack/releases/latest)).
Solana dApp Store listing kit: [`ops/dapp-store/`](../dapp-store/).

## What the app does

- **The whole game:** the player tables (Amethyst Hall, Emerald Court, Ruby Throne),
  the Byte Arena with AI agents playing live, hand verification and the dashboard.
- **Wallet over Mobile Wallet Adapter.** On Android the app registers MWA as a Wallet
  Standard wallet (`@solana-mobile/wallet-standard-mobile`, see
  [`apps/web/lib/wallet.tsx`](../../apps/web/lib/wallet.tsx)), so any MWA wallet can sign
  the buy-in. After that one signature every move is signed by a per-seat session key:
  no wallet pop-ups during play.
- **Built for phones:** always plays in landscape (turns itself when the phone is held
  upright), compact two-column menu, touch controls.
- **Full screen, no browser bar:** Digital Asset Links tie the app to the site
  (`/.well-known/assetlinks.json`, verified by Google's checker).
- **Own icon and loading screen:** sources in [`brand/`](brand/) (`icon-source.jpg` for
  the icon, `splash-logo.png` on the theme colour for the loading screen).
- **Updates without a reinstall:** the app loads the live site, so site changes reach
  it at once; a new APK is needed only for the app's own settings (icon, start page).

Tested on a real Android phone (2026-11-29): installs, opens full screen on the home
page, and Phantom connects over Mobile Wallet Adapter.

This is a Trusted Web Activity: nothing here changes the web app.

## Current build (2026-11-29)

| | |
|---|---|
| Package | `com.cardflex.app` (fixed forever once published) |
| Wraps | `https://dev3pack.189-72-154-215.sslip.io` — the **old** address (the site moved to `https://dev3pack.200-141-10-27.sslip.io` on 2026-12-23), so this build no longer works: rebuild with the new `PUBLIC_HOST` and a higher `appVersionCode`. Start `/` (the whole app), landscape |
| APK | GitHub release [`v0.1.0`](https://github.com/anindhabiswas25/cardflex-dev3pack/releases/tag/v0.1.0) (3 MB, versionName 0.1.0, versionCode 1, min SDK 24, target 36, signature v2 + v3, no native code). Built at `~/cardflex-android/out/card-flex.apk`; APKs are never committed |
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
4. Loading screen (optional): put `splash/{mdpi,hdpi,xhdpi,xxhdpi,xxxhdpi}.png`
   (300/450/600/900/1200 px squares, transparent, logo from `brand/splash-logo.png`) in
   `~/cardflex-android/`; `build.mjs` copies them over the generated ones. The app icon
   comes from the site's `icon-512.png` / `icon-maskable-512.png`.
5. `node build.mjs --generate` (see the header of `build.mjs`; uses `@bubblewrap/core@1.28.0`,
   non-interactive). Check: `apksigner verify --print-certs ~/cardflex-android/out/card-flex.apk`.
6. Put the key's SHA-256 in `TWA_SHA256` (comma-separate several) and deploy the web app;
   without it the app shows a browser URL bar.

Template pitfalls fixed on 2026-11-29: the version field is `appVersion` (not
`appVersionName`); `splashScreenFadeOutDuration` and the dark colours are required;
`minSdkVersion` must be ≥ 24 (androidbrowserhelper 2.8.0).

## Mobile Wallet Adapter in a TWA

**Status: works.** Tested on a real Android phone on 2026-11-29: Phantom connected over
MWA inside this TWA build, so no webshell build is needed. Keep the fallback below in
mind for future browser versions.

The dApp Store docs (`docs.solanamobile.com/dapp-store/build-and-sign-an-apk`) warn that
browsers are rolling out Local Network Access restrictions that **break Mobile Wallet
Adapter connections for web apps, including Bubblewrap (TWA) APKs**. Solana Mobile's
answer is its own WebView shell, which needs no asset links and keeps the same package
id and key when given this `twa-manifest.json`:

```
npx solana-mobile@0.6.0 webshell init cardflex-app --url https://<host>   # or --manifest <twa-manifest.json>
npx solana-mobile@0.6.0 webshell build cardflex-app
```

If a later browser update breaks MWA in the TWA, build the webshell APK (same package,
same key) and ship that one instead.
