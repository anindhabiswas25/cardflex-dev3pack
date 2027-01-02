"use client";

import Link from "next/link";
import { TABLE_STATUS, cashOut, claimRefund, emergencyRefund, type SeatLedger } from "@card-flex/client-sdk";
import { useCallback, useEffect, useState } from "react";
import { api, type ApiCard, type ApiPlayer } from "@/lib/api";
import { base, loadTables, myLedgers, sendWithWallet, type TableSnapshot } from "@/lib/chain";
import { errorText, short, sol } from "@/lib/format";
import { metaFor } from "@/lib/lobby";
import { cardData } from "@/lib/cardData";
import { useWallet } from "@/lib/wallet";
import { WalletMenu } from "./SiteNav";
import { Leaderboard } from "./Leaderboard";
import { ProfileEditor } from "./ProfileEditor";
import { HandList, LevelProgress, PANEL_CSS, PlayerStats } from "./PlayerPanels";
import { EmptyRankCard, RankCard } from "./RankCard";
import { ShareCard } from "./ShareCard";
import { Sol } from "./Sol";

type Seat = SeatLedger & { address: import("@solana/web3.js").PublicKey; snap: TableSnapshot | null; state: "playing" | "joining" | "leaving" | "syncing" | "cashout" | "refund" | "stalled" | "closed" };
const bit = (m: number, s: number) => ((m >> s) & 1) === 1;

function seatState(l: SeatLedger, s: TableSnapshot | null): Seat["state"] {
  if (!s) return "closed";
  if (s.cfg.status === TABLE_STATUS.REFUNDED) return "refund";
  if (l.left) return "cashout";
  // No sync for the whole refund timeout: the table's rollup stalled, and
  // anyone may switch it to refunds (ADR 0004).
  if (s.live && BigInt(Math.floor(Date.now() / 1000)) >= BigInt(s.cfg.last_sync_time) + BigInt(s.cfg.refund_timeout_secs)) return "stalled";
  const rt = s.rt;
  if (rt && bit(rt.departed, l.seat) && rt.seat_epoch[l.seat] === l.epoch) return "syncing";
  if (rt && bit(rt.leaving, l.seat)) return "leaving";
  if (rt && bit(rt.occupied, l.seat) && rt.seat_epoch[l.seat] === l.epoch) return "playing";
  return "joining";
}

export function Dashboard() {
  const { wallet, balance, refreshBalance } = useWallet();
  const [walletOpen, setWalletOpen] = useState(false);
  const [seats, setSeats] = useState<Seat[] | null>(null);
  const [player, setPlayer] = useState<ApiPlayer | null | undefined>(undefined);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [card, setCard] = useState<ApiCard | null | undefined>(undefined);
  const [editing, setEditing] = useState(false);

  const load = useCallback(async () => {
    if (!wallet) return;
    try {
      const ls = await myLedgers(wallet.publicKey);
      const snaps = await loadTables(ls.map((l) => l.config));
      // claim_refund zeroes the stack but keeps the ledger: a claimed seat on a
      // refunded table has nothing left to do, so it isn't "my seat" any more.
      setSeats(ls.map((l, i) => ({ ...l, snap: snaps[i], state: seatState(l, snaps[i]) })).filter((s) => !(s.state === "refund" && s.synced_stack === 0n)));
    } catch {
      setMsg("Couldn't read your seats from Solana. Retrying…");
    }
    const me = wallet.publicKey.toBase58();
    const [p, c] = await Promise.all([api.player(me, 30), api.card(me)]);
    setPlayer(p);
    setCard(c);
  }, [wallet]);
  useEffect(() => {
    setSeats(null);
    setPlayer(undefined);
    setCard(undefined);
    setEditing(false);
    load();
    const id = setInterval(load, 10_000);
    return () => clearInterval(id);
  }, [load]);
  // "/dashboard?edit" (link on the player page) opens the editor once the card is here.
  useEffect(() => {
    if (!card || new URLSearchParams(location.search).get("edit") === null) return;
    history.replaceState(null, "", location.pathname);
    setEditing(true);
  }, [card]);

  async function pay(l: Seat, kind: "cashout" | "refund" | "stalled") {
    if (!wallet) return;
    setBusy(l.config.toBase58());
    setMsg(null);
    try {
      const p = { payer: wallet.publicKey, config: l.config, seat: l.seat, wallet: wallet.publicKey };
      try {
        // A stalled table: switch it to refunds and claim in one transaction.
        const ixs = kind === "cashout" ? [cashOut(p)] : kind === "stalled" ? [emergencyRefund({ payer: wallet.publicKey, config: l.config }), claimRefund(p)] : [claimRefund(p)];
        await sendWithWallet(wallet, ixs);
      } catch (e) {
        // The keeper may have paid it a moment earlier (cash-out closes the ledger).
        if (kind !== "cashout" || (await base.getAccountInfo(l.address).catch(() => undefined)) !== null) throw e;
      }
      setMsg(`${sol(l.synced_stack)} SOL sent to your wallet.`);
    } catch (e) {
      setMsg(errorText(e));
    } finally {
      setBusy(null);
      refreshBalance();
      load();
    }
  }

  if (!wallet) {
    return (
      <div className="db">
        <section className="db-empty">
          <EmptyRankCard />
          <div>
            <p className="stage-eyebrow">Dashboard</p>
            <h1 className="stage-h1"><small>Your wallet.</small>Your rank.</h1>
            <p>Connect to see your card, seats and hands.</p>
            <WalletMenu open={walletOpen} setOpen={setWalletOpen} />
          </div>
        </section>
        <Leaderboard />
        <style>{PANEL_CSS + CSS}</style>
      </div>
    );
  }

  const me = wallet.publicKey.toBase58();
  const atTables = (seats ?? []).filter((s) => s.state !== "closed").reduce((t, s) => t + s.synced_stack, 0n);
  const waiting = (seats ?? []).filter((s) => MONEY_STATES.has(s.state));
  const others = (seats ?? []).filter((s) => !MONEY_STATES.has(s.state));

  const seatItem = (s: Seat) => {
    const id = s.config.toBase58();
    return (
      <li key={id} className={`is-${s.state}`}>
        <div className="db-seat-what">
          <b>{metaFor(id).name}</b>
          <span className="db-state">{STATE_TEXT[s.state]}</span>
          <small>
            Seat {s.seat + 1} · <i title="Your stack when the table last synced to Solana"><Sol /> {sol(s.synced_stack)}</i>
          </small>
        </div>
        {(s.state === "playing" || s.state === "joining" || s.state === "leaving" || s.state === "syncing") && (
          <Link href={`/table/${id}`} className="db-btn">
            <span className="db-btn-ico">▶</span>Back to the table
          </Link>
        )}
        {s.state === "cashout" && (
          <button className="db-btn" disabled={busy === id} onClick={() => pay(s, "cashout")} data-testid="cash-out">
            <span className="db-btn-ico"><Sol size="15px" /></span>Cash out <Sol /> {sol(s.synced_stack)}
          </button>
        )}
        {s.state === "stalled" && (
          <button className="db-btn" disabled={busy === id || s.synced_stack === 0n} onClick={() => pay(s, "stalled")} data-testid="start-refund">
            <span className="db-btn-ico">↺</span>Start refund &amp; claim <Sol /> {sol(s.synced_stack)}
          </button>
        )}
        {s.state === "refund" && (
          <button className="db-btn" disabled={busy === id || s.synced_stack === 0n} onClick={() => pay(s, "refund")}>
            <span className="db-btn-ico">↺</span>Claim refund <Sol /> {sol(s.synced_stack)}
          </button>
        )}
      </li>
    );
  };

  return (
    <div className="db">
      {!!waiting.length && (
        <section className="db-waiting" aria-labelledby="db-waiting" data-testid="money-waiting">
          <h2 id="db-waiting">Money waiting for you</h2>
          <ul>{waiting.map(seatItem)}</ul>
        </section>
      )}
      {msg && (
        <p className="db-msg" role="status">
          {msg}
        </p>
      )}
      <Title />

      <div className="db-grid">
        <section className="db-me" aria-label="My rank card">
          {card === undefined ? <div className="db-card-wait" role="status">Loading your card…</div>
            : card && (card.verifiedHands || card.profile) ? <RankCard card={cardData(card)} size="small" you />
            : card ? <EmptyRankCard wallet={me} size="small" />
            : <div className="db-card-wait" role="status"><b>Your rank card can&apos;t be reached</b>The hand history server is offline. Your money and seats come straight from Solana.</div>}
          {card && (
            <div className="db-me-side">
              <LevelProgress card={card} />
              <button type="button" className="db-edit" onClick={() => setEditing(true)} data-testid="edit-profile">Edit profile</button>
              <ShareCard card={card} />
            </div>
          )}
        </section>

        <div className="db-main">
          <section className="pp-panel" id="seats">
            <dl className="db-money">
              {/* `.db-stat b` = the wallet balance (read by e2e/refund.mjs) */}
              <div className="db-stat"><dt>Wallet (Devnet)</dt><dd><b><Sol /> {balance === null ? "…" : sol(balance)}</b></dd></div>
              <div className="db-stat"><dt>At tables</dt><dd><b title="When the tables last synced to Solana"><Sol /> {seats ? sol(atTables) : "…"}</b></dd></div>
            </dl>
            {seats === null && <p className="pp-note">Reading your seats from Solana…</p>}
            {seats && !seats.length && (
              <p className="pp-note">
                No seat right now. <Link href="/tables">Find a table</Link>
              </p>
            )}
            {!!others.length && <ul className="db-seats" aria-label="My seats">{others.map(seatItem)}</ul>}
            {!!seats?.some((s) => s.state === "leaving") && (
              <p className="db-fine">Your stack goes to {short(wallet.publicKey)} after this hand.</p>
            )}
          </section>

          <section className="pp-panel">
            <header><h2>My game</h2></header>
            <PlayerStats card={card} net={player ? BigInt(player.net) : null} />
          </section>
          <Leaderboard me={me} card={card} />
          <section className="pp-panel" id="hands">
            {!player && <header><h2>My hands</h2></header>}
            {player === undefined && <p className="pp-note">Loading…</p>}
            {player === null && <p className="pp-note">The hand history can&apos;t be reached.</p>}
            {player && <HandList hands={player.recent} self={me} title="My hands" slots empty={<>No finished hands yet. <Link href="/tables">Find a table</Link></>} />}
          </section>
        </div>
      </div>
      {editing && card && (
        <ProfileEditor wallet={wallet} saved={card.profile ?? null} onClose={() => setEditing(false)}
          onSaved={(profile) => { setCard({ ...card, profile }); setEditing(false); setMsg("Profile saved."); load(); }} />
      )}
      <style>{PANEL_CSS + CSS}</style>
    </div>
  );
}

/** Seats with money the player can take out now: always at the very top. */
const MONEY_STATES = new Set<Seat["state"]>(["cashout", "refund", "stalled"]);

const Title = () => (
  <header className="db-title"><p className="stage-eyebrow">Dashboard</p><h1 className="stage-h1">Your game</h1></header>
);

const STATE_TEXT: Record<Seat["state"], string> = {
  playing: "playing",
  joining: "joining",
  leaving: "leaving",
  syncing: "left, syncing",
  cashout: "ready to cash out",
  refund: "table refunded",
  stalled: "table stalled, refund available",
  closed: "table not found",
};

const CSS = `
.db{position:relative;z-index:1;container-type:inline-size;padding:14px 0 48px;font-family:var(--font-outfit),system-ui,sans-serif;color:#fff}
.db h1,.db h2,.db p{margin:0}
.db ul{margin:0;padding:0;list-style:none}
.db-title{padding:6px 4px 20px}
.db-title h1{margin-top:10px;font-size:clamp(30px,4.2cqw,44px)}

/* money waiting: first thing on the page */
.db-waiting{margin-bottom:18px;padding:16px 18px;border-radius:30px;background:linear-gradient(160deg,#ffe9a3,#e6a51c);color:#1c0620;box-shadow:0 14px 34px rgba(5,0,18,.4)}
.db-waiting h2{font-size:21px;font-weight:600;letter-spacing:-.2px}
.db-waiting li{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px 18px;margin-top:10px}
.db-waiting li + li{padding-top:10px;border-top:1px solid rgba(28,6,32,.25)}
.db-waiting .db-btn{background:#1c0620;color:#fff !important;box-shadow:none}
.db-waiting .db-btn:hover:not(:disabled){background:#341257}
.db-waiting .db-btn:disabled{background:rgba(28,6,32,.25);color:#1c0620 !important}
.db-msg{margin-bottom:16px !important;padding:12px 18px;border-radius:18px;background:rgba(6,2,16,.55);box-shadow:inset 0 0 0 1px rgba(255,214,102,.4);font-size:15px;color:#ffe9a3}

/* card on the left (stays in view), everything else on the right */
.db-grid{display:grid;gap:20px}
.db-me{display:grid;grid-template-columns:auto minmax(0,1fr);align-items:center;gap:20px;padding:8px 4px 2px 8px}
.db-me-side{display:grid;gap:12px;width:100%;max-width:340px}
@container (max-width:380px){.db-me{gap:16px}.db-me .pp-level :is(p b,.pp-place){font-size:13.5px}}
.db-main{display:grid;gap:18px;min-width:0}
.db-me .rc{--rc-w:150px}
.db-edit{min-height:46px;border:0;border-radius:99px;background:#ffe800;color:#140f11;font:600 15px var(--font-outfit),sans-serif;cursor:pointer}
.db-edit:hover{background:#fff27a}
.db-card-wait{display:grid;place-content:center;gap:8px;width:min(300px,100%);min-height:220px;padding:24px;border-radius:30px;border:1px dashed rgba(255,255,255,.3);text-align:center;font-size:14.5px;line-height:1.5;color:#d9c9ea}
.db-card-wait b{font-size:18px;font-weight:600;color:#fff}
@container (min-width:600px){
  .db-me{gap:30px}
  .db-me .rc{--rc-w:190px}
}
@container (min-width:980px){
  .db-grid{grid-template-columns:232px minmax(0,1fr);gap:28px;align-items:start}
  .db-me{position:sticky;top:18px;grid-template-columns:1fr;justify-items:center;gap:18px;padding-right:0}
  .db-me .rc{--rc-w:212px}
}

.db-money{display:grid;grid-template-columns:1fr 1fr;margin:0}
.db-money + *{margin-top:14px !important}
.db-stat + .db-stat{padding-left:18px;border-left:1px solid rgba(255,255,255,.13)}
.db-stat dt{font-size:13.5px;color:#e0d2f0}
.db-stat dd{margin:2px 0 0}
.db-stat b{display:block;font-size:clamp(22px,5cqw,28px);font-weight:600;line-height:1.15;white-space:nowrap;font-variant-numeric:tabular-nums}
.db-seats{display:grid;gap:8px}
.db-seats li{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px 16px;padding:12px 14px;border-radius:18px;border:1px solid rgba(255,255,255,.06);background:rgba(255,255,255,.025)}
.db-seat-what{display:flex;flex-wrap:wrap;align-items:center;gap:3px 10px;min-width:0;flex:1 1 220px}
.db-seat-what b{font-size:16px;font-weight:600}
.db-seat-what small{flex-basis:100%;font-size:13px;color:#e0d2f0}
.db-seat-what small i{font-style:normal;font-weight:600;color:#fff}
.db-waiting .db-seat-what small,.db-waiting .db-seat-what small i{color:#1c0620}
.db-state{padding:3px 10px;border-radius:99px;background:rgba(255,255,255,.13);font-size:12.5px;line-height:1.35}
.is-playing .db-state{background:#0f5e38;color:#c9ffdf}
.db-waiting .db-state{background:rgba(28,6,32,.13)}
.db-fine{margin-top:12px !important;font-size:12.5px;line-height:1.5;color:#bda9d6}
.db-btn{display:inline-flex;align-items:center;justify-content:center;gap:10px;min-height:46px;padding:0 20px 0 8px;border:0;border-radius:99px;cursor:pointer;background:#ffe800;color:#140f11 !important;font:600 15px var(--font-outfit),sans-serif;transition:filter .2s,background .2s}
.db-btn:hover:not(:disabled){filter:brightness(1.07)}
.db-btn:disabled{cursor:default;opacity:.7}
.db-btn-ico{display:grid;place-items:center;width:32px;height:32px;border-radius:50%;background:#fff;color:#140f11;font-size:12px}
.db-waiting .db-btn-ico{background:rgba(255,255,255,.14)}
.db a:focus-visible,.db button:focus-visible{outline:3px solid #fff;outline-offset:2px}
.db-waiting button:focus-visible{outline-color:#1c0620}

/* not connected */
/* framed like the hero of the rules page */
.db-empty{display:grid;justify-items:center;gap:30px;margin:8px 0 22px;padding:34px 20px;border:6px solid #1d3743;border-radius:44px;text-align:center}
.db-empty .rc{--rc-w:min(230px,calc(100cqw - 90px))}
.db-empty > div{display:grid;justify-items:center;gap:14px;max-width:400px}
.db-empty h1{font-size:clamp(40px,6cqw,66px)}
.db-empty > div > p:not(.stage-eyebrow){font-size:17px;line-height:1.5;color:rgba(255,255,255,.75)}
.db-empty .hc-pop{left:50%;right:auto;transform:translateX(-50%);text-align:left;animation:none}
@container (min-width:640px){
  .db-empty{padding:48px 40px;border-width:8px;border-radius:64px;grid-template-columns:auto auto;justify-content:center;align-items:center;gap:clamp(40px,8cqw,90px);text-align:left}
  .db-empty > div{justify-items:start}
  .db-empty .hc-pop{left:0;transform:none}
}
/* phones in landscape: a card that fits the short screen */
html[data-land] .db-title{padding-bottom:14px}
html[data-land] .db-title h1{margin-top:8px;font-size:30px}
html[data-land] .db-me .rc,html[data-land] .db-empty .rc{--rc-w:180px}
html[data-land] .db-me{position:static}
`;
