import { fileURLToPath } from "node:url";
import type { NextConfig } from "next";

const config: NextConfig = {
  reactStrictMode: true,
  // Production build is a self-contained server (.next/standalone), so a
  // deploy needs only that folder plus static files, no node_modules.
  output: "standalone",
  outputFileTracingRoot: fileURLToPath(new URL("../..", import.meta.url)),
  // The SDK ships TypeScript sources (`.ts` imports, JSON IDL).
  transpilePackages: ["@card-flex/client-sdk"],
  // The repo has its own AGENTS.md; don't generate one in apps/web.
  agentRules: false,
  // CF-103 (ADR 0008): only the stream screens may be framed, and only by
  // ByteArena (plus ourselves). Every other page keeps the default (none).
  async headers() {
    return [{ source: "/watch/:path*", headers: [{ key: "Content-Security-Policy", value: "frame-ancestors 'self' https://app.bytearena.fun" }] }];
  },
};

export default config;
