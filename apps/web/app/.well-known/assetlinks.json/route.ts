// CF-110: Digital Asset Links for the Android TWA (ops/twa). Without them the
// app shows a browser URL bar. Values come from the environment at build
// time (TWA_PACKAGE, TWA_SHA256 = the signing key's SHA-256 fingerprint(s),
// comma-separated); unset = an empty list, so nothing is claimed.
export const dynamic = "force-static";

export function GET() {
  const pkg = process.env.TWA_PACKAGE;
  const prints = (process.env.TWA_SHA256 ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const body = pkg && prints.length
    ? [{ relation: ["delegate_permission/common.handle_all_urls"], target: { namespace: "android_app", package_name: pkg, sha256_cert_fingerprints: prints } }]
    : [];
  return Response.json(body);
}
