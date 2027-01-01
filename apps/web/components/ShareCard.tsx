"use client";

// Share buttons for a rank card (CF-114): post on X, copy the link, save the
// card as a picture (made by the server, app/player/[wallet]/card.png).
import { useState } from "react";
import { short } from "@/lib/format";
import { playerPath, shareText } from "@/lib/rank";
import { X_ICON } from "./SiteNav";

export function ShareCard({ wallet, rank, mine }: { wallet: string; rank: number | null; mine: boolean }) {
  const [note, setNote] = useState("");
  // X keeps a link's preview for days. The rank in the link makes a post after a climb show the new card.
  const link = () => `${location.origin}${playerPath(wallet)}${rank ? `?rank=${rank}` : ""}`;
  return (
    <div className="sh">
      <button type="button" className="sh-btn is-main" data-testid="share-x" onClick={() => window.open(`https://x.com/intent/post?${new URLSearchParams({ text: shareText(wallet, rank, mine), url: link() })}`, "_blank", "noopener")}>
        <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden><path fill="currentColor" d={X_ICON} /></svg>Share on X
      </button>
      <button
        type="button" className="sh-btn" data-testid="share-copy"
        onClick={() => {
          const url = link();
          (navigator.clipboard?.writeText(url) ?? Promise.reject()).then(() => setNote("Link copied")).catch(() => setNote(`Copy this link: ${url}`));
          setTimeout(() => setNote(""), 6000);
        }}
      >
        Copy link
      </button>
      <a className="sh-btn" data-testid="share-png" href={`${playerPath(wallet)}/card.png`} download={`cardflex-${short(wallet).replace("…", "-")}.png`}>Download card</a>
      <p role="status">{note}</p>
      <style href="share-card" precedence="default">{CSS}</style>
    </div>
  );
}

const CSS = `
.sh{display:grid;grid-template-columns:1fr 1fr;gap:8px;width:100%;font-family:var(--font-outfit),system-ui,sans-serif}
.sh-btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:44px;padding:0 14px;border-radius:14px;border:1px solid rgba(255,255,255,.22);background:rgba(255,255,255,.07);color:#fff;font:600 14px var(--font-outfit),sans-serif;white-space:nowrap;cursor:pointer;transition:background .2s}
.sh-btn:hover{background:rgba(255,255,255,.15)}
.sh-btn.is-main{grid-column:1/-1;border:0;background:#fff;color:#1c0620}
.sh-btn.is-main:hover{background:#ffe9a3}
.sh-btn:focus-visible{outline:3px solid #ffc61a;outline-offset:2px}
.sh p{grid-column:1/-1;margin:0;font-size:13px;color:#ffe9a3;overflow-wrap:anywhere}
.sh p:empty{display:none}
`;
