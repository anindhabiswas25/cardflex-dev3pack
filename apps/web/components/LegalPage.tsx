// Terms of service and privacy policy (needed for the Solana dApp Store listing):
// one plain, readable layout for both. Content is in app/terms and app/privacy.
import { TopBar } from "./TopBar";

export const LEGAL_UPDATED = "29 November 2026";
export const CONTACT_URL = "https://github.com/anindhabiswas25/cardflex-dev3pack/issues";

export function LegalPage({ title, updated = LEGAL_UPDATED, children }: { title: string; updated?: string; children: React.ReactNode }) {
  return (
    <>
      <TopBar />
      <main className="lg">
        <article className="lg-card">
          <h1>{title}</h1>
          <p className="lg-updated">Last updated {updated}</p>
          {children}
        </article>
      </main>
      <style>{LEGAL_CSS}</style>
    </>
  );
}

const LEGAL_CSS = `
.lg{min-height:calc(100 * var(--dvh, 1dvh));padding:96px 16px 64px;display:flex;justify-content:center;background:radial-gradient(1200px 600px at 50% -10%,rgba(124,58,237,.25),transparent 60%),var(--color-night)}
.lg-card{width:min(760px,100%);padding:36px clamp(18px,4vw,44px);border-radius:24px;background:rgba(18,10,36,.78);border:1px solid rgba(255,255,255,.08);line-height:1.65;font-size:15.5px;color:rgba(240,232,255,.92)}
.lg-card h1{font-size:clamp(28px,4vw,38px);font-weight:700;margin:0 0 4px;color:#fff}
.lg-card h2{font-size:19px;font-weight:700;margin:28px 0 8px;color:#ffe08a}
.lg-card p,.lg-card li{margin:0 0 10px}
.lg-card ul{padding-left:20px;margin:0 0 10px;list-style:disc}
.lg-card a{color:#ffd76a;text-decoration:underline}
.lg-updated{font-size:13px;color:rgba(233,221,255,.6);margin-bottom:22px !important}
`;
