// CF-110: build the Card Flex Android app (TWA) without Bubblewrap's interactive
// CLI: generate the Gradle project -> assembleRelease -> zipalign -> apksigner.
//
//   cd <build dir>/tool && npm i @bubblewrap/core@1.28.0
//   cp <repo>/ops/twa/build.mjs . && JAVA_HOME=<JDK 17> ANDROID_HOME=<sdk> \
//     TWA_DIR=<build dir> TWA_KEYS=~/.config/cardflex/twa node build.mjs --generate
//
// TWA_DIR holds twa-manifest.json (from twa-manifest.template.json) and gets
// project/ and out/card-flex.apk. TWA_KEYS holds keystore.jks (alias cardflex)
// and keystore.password. Keys and the build dir stay OUTSIDE the repo.
// TWA_DIR/splash/{mdpi..xxxhdpi}.png (300..1200 px, transparent; see ops/twa/brand)
// is the loading screen, shown on backgroundColor.
import { TwaManifest, TwaGenerator, ConsoleLog, Config, JdkHelper, AndroidSdkTools, GradleWrapper } from "@bubblewrap/core";
import { readFileSync, rmSync, mkdirSync, copyFileSync, existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const B = process.env.TWA_DIR ?? join(homedir(), "cardflex-android");
const keys = process.env.TWA_KEYS ?? join(homedir(), ".config/cardflex/twa");
const project = join(B, "project"), out = join(B, "out");
const log = new ConsoleLog("build");
const manifest = new TwaManifest(JSON.parse(readFileSync(join(B, "twa-manifest.json"), "utf8")));
if (process.argv.includes("--generate")) {
  rmSync(project, { recursive: true, force: true });
  mkdirSync(project, { recursive: true });
  await new TwaGenerator().createTwaProject(project, manifest, log);
  copyFileSync(join(B, "twa-manifest.json"), join(project, "twa-manifest.json"));
  // Loading screen: our own splash images (logo on the theme background colour)
  // from <TWA_DIR>/splash/<density>.png replace the ones made from the icon.
  for (const d of ["mdpi", "hdpi", "xhdpi", "xxhdpi", "xxxhdpi"]) {
    const src = join(B, "splash", `${d}.png`);
    if (existsSync(src)) copyFileSync(src, join(project, `app/src/main/res/drawable-${d}/splash.png`));
  }
}
// AndroidSdkTools wants build-tools 36.1.0 and the SDK's tools in <sdk>/bin
// (ln -s cmdline-tools/latest/bin <sdk>/bin). The JDK must have javac (a JRE fails).
const config = new Config(process.env.JAVA_HOME, process.env.ANDROID_HOME);
const sdk = await AndroidSdkTools.create(process, config, new JdkHelper(process, config), log);
await new GradleWrapper(process, sdk, project).assembleRelease();
mkdirSync(out, { recursive: true });
const aligned = join(out, "app-release-aligned.apk"), signed = join(out, "card-flex.apk");
await sdk.zipalign(join(project, "app/build/outputs/apk/release/app-release-unsigned.apk"), aligned);
const pw = readFileSync(join(keys, "keystore.password"), "utf8").trim();
await sdk.apksigner(join(keys, "keystore.jks"), pw, "cardflex", pw, aligned, signed);
console.log("signed APK:", signed);
