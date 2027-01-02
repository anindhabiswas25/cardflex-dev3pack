"use client";

// "Flex your rank" (CF-114, CF-115): opens the picture X shows for the link
// (made by the server, app/player/[wallet]/share.png) with post, copy and save.
import { useState } from "react";
import { short } from "@/lib/format";
import type { ApiCard } from "@/lib/api";
import { playerPath, shareImagePath, shareText, standing } from "@/lib/rank";
import { Modal } from "./Modal";
import { X_ICON } from "./SiteNav";

export function ShareCard({ card }: { card: ApiCard }) {
  const { wallet } = card, { rank } = standing(card), title = rank ? "Flex your rank" : "Share your card";
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  // X keeps a link's preview for days. The rank in the link makes a post after a climb show the new card.
  const link = () => `${location.origin}${playerPath(wallet)}${rank ? `?rank=${rank}` : ""}`;
  return (
    <>
      <button type="button" className="sh-open" data-testid="flex" onClick={() => { setNote(""); setOpen(true); }}>{title}</button>
      {open && (
        <Modal title={title} testid="flex-card" wide onClose={() => setOpen(false)}>
          <img className="sh-pic" src={shareImagePath(card)} width={1200} height={630} alt={rank ? `Share card: rank #${rank}` : "Share card"} />
          <div className="sh">
            <button type="button" className="md-main" data-testid="share-x" onClick={() => window.open(`https://x.com/intent/post?${new URLSearchParams({ text: shareText(card), url: link() })}`, "_blank", "noopener")}>
              <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden><path fill="currentColor" d={X_ICON} /></svg>Post on X
            </button>
            <button
              type="button" className="sh-btn" data-testid="share-copy"
              onClick={() => {
                const url = link();
                (navigator.clipboard?.writeText(url) ?? Promise.reject()).then(() => setNote("Link copied")).catch(() => setNote(`Copy this link: ${url}`));
              }}
            >
              Copy link
            </button>
            <a className="sh-btn" data-testid="share-png" href={shareImagePath(card)} download={`cardflex-${(card.profile?.name ?? short(wallet)).replace(/[^A-Za-z0-9_]+/g, "-")}.png`}>Download</a>
            <p role="status">{note}</p>
          </div>
        </Modal>
      )}
      <style href="share-card" precedence="default">{CSS}</style>
    </>
  );
}

const CSS = `
.sh-open{width:100%;min-height:46px;padding:0 14px;border:0;border-radius:99px;background:#fff;color:#140f11;font:600 15px var(--font-outfit),sans-serif;cursor:pointer}
.sh-open:hover{background:#ffe9a3}
.sh-open:focus-visible{outline:3px solid #ffc61a;outline-offset:2px}
.sh-pic{display:block;width:100%;height:auto;aspect-ratio:1200/630;border-radius:16px;background:rgba(6,2,16,.55)}
.sh{display:grid;grid-template-columns:2fr 1fr 1fr;gap:10px}
.sh .md-main,.sh-btn{display:inline-flex;align-items:center;justify-content:center;gap:9px;white-space:nowrap}
.sh-btn{min-height:50px;padding:0 14px;border-radius:99px;border:1px solid rgba(255,255,255,.18);background:rgba(255,255,255,.06);color:#fff;font:600 15px var(--font-outfit),sans-serif;cursor:pointer}
.sh-btn:hover{background:rgba(255,255,255,.14)}
.sh p{grid-column:1/-1;font-size:14px;color:#ffe9a3;overflow-wrap:anywhere}
.sh p:empty{display:none}
@media (max-width:560px){.sh{grid-template-columns:1fr 1fr}.sh .md-main{grid-column:1/-1}}
html[data-land] .sh{grid-template-columns:2fr 1fr 1fr}
html[data-land] .sh-btn{min-height:44px}
html[data-land] .sh-pic{width:min(100%,calc((100 * var(--vh) - 170px) * 1.9));margin:0 auto}
`;
