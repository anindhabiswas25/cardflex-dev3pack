"use client";

// A card over the page (edit profile, flex your rank). The page behind can't
// be used or tabbed to while it's open; Esc, ✕ or a click outside closes it.
import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";

export function Modal({ title, onClose, testid, wide, children }: { title: string; onClose: () => void; testid?: string; wide?: boolean; children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null), close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const back = document.activeElement as HTMLElement | null, behind = [...document.querySelectorAll<HTMLElement>(".stage, .cf-topbar")];
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") close.current(); };
    behind.forEach((x) => { x.inert = true; });
    addEventListener("keydown", key);
    box.current?.focus();
    return () => { behind.forEach((x) => { x.inert = false; }); removeEventListener("keydown", key); back?.focus(); };
  }, []);
  // Inside .cf-rot-in, so it turns with the page on phones held upright.
  return createPortal(
    <div className="md" role="dialog" aria-modal aria-label={title} data-testid={testid}>
      <button type="button" className="md-shade" aria-label="Close" tabIndex={-1} onClick={onClose} />
      <div ref={box} tabIndex={-1} className={`md-box ${wide ? "is-wide" : ""}`}>
        <header><h2>{title}</h2><button type="button" className="md-x" aria-label="Close" onClick={onClose}>✕</button></header>
        {children}
      </div>
      <style href="modal" precedence="default">{CSS}</style>
    </div>,
    document.querySelector(".cf-rot-in") ?? document.body,
  );
}

const CSS = `
.md{position:fixed;inset:0;z-index:80;display:grid;place-items:center;align-items:safe center;overflow-y:auto;padding:16px;font-family:var(--font-outfit),system-ui,sans-serif;color:#fff}
.md-shade{position:fixed;inset:0;border:0;background:rgba(6,1,16,.78);backdrop-filter:blur(6px);cursor:default}
.md-box{position:relative;display:grid;gap:16px;width:min(400px,100%);padding:22px 24px 24px;border-radius:30px;background:linear-gradient(170deg,#2a0b47,#120128);border:1px solid rgba(255,214,102,.4);box-shadow:0 40px 90px rgba(0,0,0,.6);outline:none}
.md-box.is-wide{width:min(640px,100%)}
.md-box > header{display:flex;align-items:center;justify-content:space-between}
.md-box h2{margin:0;font-size:24px;font-weight:600;letter-spacing:-.2px}
.md-box p{margin:0}
.md-x{width:44px;height:44px;margin:-6px -8px -6px 0;border-radius:50%;border:1px solid rgba(255,255,255,.15);background:rgba(255,255,255,.06);color:#fff;font-size:15px;cursor:pointer}
.md-x:hover{background:rgba(255,255,255,.14)}
.md-main{min-height:50px;border:0;border-radius:99px;background:#ffe800;color:#140f11;font:600 16px var(--font-outfit),sans-serif;cursor:pointer}
.md-main:hover:not(:disabled){background:#fff27a}
.md-main:disabled{cursor:default;opacity:.5}
.md :is(button,a):focus-visible{outline:3px solid #fff;outline-offset:2px}
html[data-land] .md-shade{background:rgba(6,1,16,.86)}
html[data-land] .md-box{width:min(560px,100%);gap:10px;padding:14px 20px 16px}
html[data-land] .md-main{min-height:44px}
`;
