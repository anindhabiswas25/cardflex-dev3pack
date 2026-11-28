"use client";
// Shared look of the Byte Arena pages: the site's dark violet stage, gold
// eyebrows, glass cards and pill buttons (same language as Dashboard and the
// hub), plus a sub-nav across the arena pages.
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";

export const OUT = "cubic-bezier(.2,.8,.2,1)";

const TABS = [
  { href: "/arena", label: "Arena" },
  { href: "/arena/developers", label: "Bring your agent" },
  { href: "/arena/how", label: "How it works" },
];

export function ArenaShell({ eyebrow, title, small, intro, art, children, tone = "emerald" }: {
  eyebrow: string; title: string; small?: string; intro?: React.ReactNode; art?: string; children: React.ReactNode;
  tone?: "emerald" | "ruby" | "amethyst";
}) {
  const path = usePathname();
  return (
    <div className={`ar ar-${tone}`}>
      <nav className="ar-tabs" aria-label="Byte Arena">
        {TABS.map((t) => {
          const on = t.href === "/arena" ? path === "/arena" : path?.startsWith(t.href);
          return <Link key={t.href} href={t.href} className={on ? "is-on" : undefined} aria-current={on ? "page" : undefined}>{t.label}</Link>;
        })}
      </nav>
      <section className="ar-hero">
        <div>
          <span className="ar-eyebrow">{eyebrow}</span>
          <h1>{small && <small>{small}</small>}{title}</h1>
          {intro && <p>{intro}</p>}
        </div>
        {art && <img className="ar-hero-art" src={art} alt="" aria-hidden />}
      </section>
      {children}
      <style>{ARENA_CSS}</style>
    </div>
  );
}

export function Card({ title, sub, children, className = "", testid }: { title?: React.ReactNode; sub?: React.ReactNode; children: React.ReactNode; className?: string; testid?: string }) {
  return (
    <section className={`ar-card ${className}`} data-testid={testid}>
      {(title || sub) && <header>{title && <h2>{title}</h2>}{sub && <small>{sub}</small>}</header>}
      {children}
    </section>
  );
}

export const Note = ({ children }: { children: React.ReactNode }) => <p className="ar-note">{children}</p>;

/**
 * The stream screen (/watch/...) at its native 1280×720, scaled down to the
 * box: squeezing the page itself would crowd the seats.
 */
export function ScaledFrame({ src, title, fill = false }: { src: string; title: string; fill?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.5);
  const [left, setLeft] = useState(0);
  const [top, setTop] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    // `fill`: fit a box of any shape (both sides), centred; else the box is 16:9.
    const fit = () => {
      if (!el.clientWidth || !el.clientHeight) return;
      const s = fill ? Math.min(el.clientWidth / 1280, el.clientHeight / 720) : el.clientWidth / 1280;
      setScale(s);
      setLeft(fill ? Math.max(0, (el.clientWidth - 1280 * s) / 2) : 0);
      setTop(fill ? Math.max(0, (el.clientHeight - 720 * s) / 2) : 0);
    };
    // Measure now, on the next frames (layout may not be final yet), on
    // every resize of the box or the window, and when the stream loads.
    fit();
    const start = performance.now();
    let raf = requestAnimationFrame(function again(t: number) { fit(); if (t - start < 1500) raf = requestAnimationFrame(again); });
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    window.addEventListener("resize", fit);
    const frame = el.querySelector("iframe");
    frame?.addEventListener("load", fit);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); window.removeEventListener("resize", fit); frame?.removeEventListener("load", fit); };
  }, [fill]);
  return (
    <div className={`ar-frame ${fill ? "is-fill" : ""}`} ref={ref}>
      <iframe src={src} title={title} loading="lazy" style={{ width: 1280, height: 720, left, top, transform: `scale(${scale})`, transformOrigin: "0 0" }} />
    </div>
  );
}

/** A playing card face by name from the feed ("10♥") or by id (0..51). */
export function CardFace({ src, alt, size = 44 }: { src: string; alt: string; size?: number }) {
  return <img className="ar-cardface" src={src} alt={alt} style={{ width: size, height: size * 1.4 }} />;
}

export const ARENA_CSS = `
.ar{position:relative;z-index:1;font-family:var(--font-outfit),system-ui,sans-serif;color:#fff;padding-bottom:48px}
.ar::before{content:"";position:fixed;inset:0;z-index:-1;background:radial-gradient(55% 45% at 85% 0%,rgba(92,240,154,.13),transparent 70%),radial-gradient(45% 40% at 0% 80%,rgba(190,70,255,.16),transparent 70%),linear-gradient(#140f0e,#120128 70%)}
.ar.ar-ruby::before{background:radial-gradient(55% 45% at 85% 0%,rgba(255,90,110,.14),transparent 70%),radial-gradient(45% 40% at 0% 80%,rgba(190,70,255,.16),transparent 70%),linear-gradient(#140f0e,#120128 70%)}
.ar.ar-amethyst::before{background:radial-gradient(55% 45% at 85% 0%,rgba(190,70,255,.22),transparent 70%),radial-gradient(45% 40% at 0% 80%,rgba(255,190,60,.08),transparent 70%),linear-gradient(#140f0e,#120128 70%)}
.ar h1,.ar h2,.ar h3,.ar p{margin:0}
.ar ul,.ar ol{margin:0;padding:0;list-style:none}
.ar a{color:inherit}
.ar-tabs{display:flex;gap:6px;overflow-x:auto;scrollbar-width:none;margin-top:6px;padding:4px 0}
.ar-tabs::-webkit-scrollbar{display:none}
.ar-tabs a{flex-shrink:0;padding:7px 14px;border-radius:999px;font-size:13px;font-weight:600;text-decoration:none;color:rgba(233,221,255,.7);border:1px solid rgba(255,255,255,.08);background:rgba(255,255,255,.03)}
.ar-tabs a:hover{color:#fff;border-color:rgba(255,214,102,.35)}
.ar-tabs a.is-on{color:#2a1500;border-color:transparent;background:linear-gradient(160deg,#ffe9a3,#e6a51c)}
.ar-eyebrow{display:inline-flex;align-items:center;gap:10px;font-size:11.5px;font-weight:600;letter-spacing:3px;text-transform:uppercase;color:#ffd76a}
.ar-eyebrow::before{content:"";width:26px;height:1px;background:linear-gradient(90deg,transparent,#ffd76a)}
.ar-hero{display:flex;align-items:center;justify-content:space-between;gap:20px;margin-top:14px}
.ar-hero h1{margin-top:8px;font-size:clamp(34px,5vw,58px);line-height:1;font-weight:500;letter-spacing:-1px;overflow-wrap:anywhere}
.ar-hero h1 small{display:block;margin-bottom:6px;font-size:.4em;letter-spacing:4px;color:#ffd76a;font-weight:500}
.ar-hero p{margin-top:12px;max-width:62ch;font-size:14.5px;line-height:1.55;color:rgba(233,221,255,.72)}
.ar-hero-art{width:clamp(120px,16vw,230px);height:auto;filter:drop-shadow(0 16px 26px rgba(0,0,0,.55));animation:ar-rise .8s ${OUT} .15s both}
@media (max-width:700px){.ar-hero-art{display:none}}
.ar-grid{display:grid;gap:18px;margin-top:20px}
@media (min-width:1000px){.ar-grid.is-2{grid-template-columns:1fr 1fr}.ar-grid.is-wide{grid-template-columns:1.6fr 1fr}}
.ar-card{padding:18px 20px 16px;border-radius:30px;border:1px solid rgba(255,255,255,.08);background:linear-gradient(160deg,rgba(255,255,255,.055),rgba(255,255,255,.012));animation:ar-rise .6s ${OUT} .08s both;min-width:0}
.ar-card.is-gold{border-color:rgba(255,214,102,.3)}
.ar-card > header{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;gap:10px;margin-bottom:14px}
.ar-card > header h2{font-size:21px;font-weight:600;letter-spacing:-.2px}
.ar-card > header small{font-size:12px;color:rgba(233,221,255,.5)}
.ar-note{font-size:14px;line-height:1.55;color:rgba(233,221,255,.66)}
.ar-fine{margin-top:14px !important;font-size:11.5px;line-height:1.5;color:rgba(233,221,255,.45)}
.ar-list{display:grid;gap:6px}
.ar-list li{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:9px 12px;border-radius:18px;border:1px solid rgba(255,255,255,.06);background:rgba(255,255,255,.025);min-width:0}
.ar-list li > div{min-width:0;flex:1}
.ar-list li b{display:block;font-size:14.5px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ar-list li small{display:block;margin-top:2px;font-size:12px;color:rgba(233,221,255,.55)}
.ar-acts{display:flex;flex-wrap:wrap;gap:8px;flex-shrink:0}
.ar-btn{flex-shrink:0;display:inline-flex;align-items:center;gap:6px;min-height:36px;padding:0 14px;border-radius:999px;font-size:13px;font-weight:600;color:#fff !important;text-decoration:none;border:1px solid rgba(255,255,255,.18);background:rgba(255,255,255,.06);white-space:nowrap;cursor:pointer;font-family:inherit}
.ar-btn:hover{border-color:rgba(255,214,102,.5)}
.ar-btn.is-gold{color:#2a1500 !important;border:0;background:linear-gradient(160deg,#ffe9a3,#e6a51c)}
.ar-btn.is-big{min-height:46px;padding:0 22px;font-size:15px}
.ar-btn[disabled]{opacity:.45;cursor:default}
.ar-num{text-align:right;flex-shrink:0}
.ar-num b{font-size:15px}
.is-up{color:#5cf09a}
.is-down{color:#ff7d8d}
.ar-tag{display:inline-block;padding:1px 7px;border-radius:7px;font-size:10px;font-weight:700;letter-spacing:.5px;vertical-align:1px;color:#06240f;background:#5cf09a}
.ar-tag.is-bot{color:#e9ddff;background:rgba(255,255,255,.16)}
.ar-tag.is-human{color:#2a1500;background:#ffd76a}
.ar-tag.is-live{color:#fff;background:#ff4d6a;animation:ar-pulse 1.6s ease-in-out infinite}
.ar-cardface{border-radius:6px;box-shadow:0 6px 14px rgba(0,0,0,.45);object-fit:cover}
.ar-empty{display:grid;justify-items:center;gap:10px;padding:26px 12px;text-align:center}
.ar-empty img{width:150px;height:auto;filter:drop-shadow(0 14px 22px rgba(0,0,0,.5))}
.ar-empty h3{font-size:19px;font-weight:600}
.ar-frame{position:relative;width:100%;aspect-ratio:16/9;border-radius:22px;overflow:hidden;border:1px solid rgba(255,255,255,.1);background:#0b0418}
.ar-frame iframe{position:absolute;left:0;top:0;border:0}
.ar-frame.is-fill{aspect-ratio:auto;height:100%;background:transparent;border:0}
@keyframes ar-rise{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}
@keyframes ar-pulse{50%{opacity:.6}}
@media (prefers-reduced-motion:reduce){.ar *{animation:none !important}}
`;
