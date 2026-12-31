// The Devnet demo switch (CARDFLEX_PUBLIC_ER=1): off by default, and when on
// the server, validator and login change together.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

const script = `
  globalThis.fetch = async () => { throw new Error("no network expected"); };
  const s = await import(${JSON.stringify(new URL("../src/index.ts", import.meta.url).href)});
  const { Keypair } = await import("@solana/web3.js");
  const token = await s.perLogin(Keypair.generate()).then((t) => t.token, () => "refused");
  console.log(JSON.stringify({ on: s.PUBLIC_ER, per: s.ENDPOINTS.devnet.per, v: s.tableValidator().toBase58(), token, url: s.perConnection(token === "refused" ? null : token).rpcEndpoint }));`;
const run = (env: Record<string, string>) => {
  const { CARDFLEX_PUBLIC_ER: _a, NEXT_PUBLIC_CARDFLEX_PUBLIC_ER: _b, CARDFLEX_VALIDATOR: _c, ...rest } = process.env;
  return JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", script], { env: { ...rest, ...env }, cwd: import.meta.dirname, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
};

test("default: MagicBlock's TEE, with a real login", () => {
  assert.deepEqual(run({}), { on: false, per: "https://devnet-tee.magicblock.app", v: "MTEWGuqxUpYZGFJQcp8tLN7x5v9BSeoFHYWQQ3n3xzo", token: "refused", url: "https://devnet-tee.magicblock.app" });
});
test("CARDFLEX_PUBLIC_ER=1: the public server, no login", () => {
  for (const k of ["CARDFLEX_PUBLIC_ER", "NEXT_PUBLIC_CARDFLEX_PUBLIC_ER"]) {
    assert.deepEqual(run({ [k]: "1" }), { on: true, per: "https://devnet-as.magicblock.app", v: "MAS1Dt9qreoRMQ14YQuhg8UTZMMzDdKhmkZMECCzk57", token: "", url: "https://devnet-as.magicblock.app" });
  }
});
