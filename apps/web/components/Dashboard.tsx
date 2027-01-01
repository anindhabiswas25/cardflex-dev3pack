"use client";

import Link from "next/link";
import { TABLE_STATUS, cashOut, claimRefund, emergencyRefund, type SeatLedger } from "@card-flex/client-sdk";
import { useCallback, useEffect, useState } from "react";
import { api, type ApiCard, type ApiLeaderboard, type ApiPlayer } from "@/lib/api";
import { base, loadTables, myLedgers, sendWithWallet, type TableSnapshot } from "@/lib/chain";
import { errorText, short, sol } from "@/lib/format";
import { metaFor } from "@/lib/lobby";
import { useWallet } from "@/lib/wallet";
import { WalletMenu } from "./SiteNav";
import { Gloss } from "./Gloss";
import { HandList, LevelProgress, PANEL_CSS, PlayerStats, cardData } from "./PlayerPanels";
import { EmptyRankCard, RankCard, RankHead, RankRow } from "./RankCard";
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
  const [near, setNear] = useState<ApiLeaderboard | null>(null);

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
    // The two players above and below; the top of the board until there's a rank.
    setNear(c ? await api.leaderboard(5, Math.max(0, (c.rank ?? 1) - 3)) : null);
  }, [wallet]);
  useEffect(() => {
    setSeats(null);
    setPlayer(undefined);
    setCard(undefined);
    setNear(null);
    load();
    const id = setInterval(load, 10_000);
    return () => clearInterval(id);
  }, [load]);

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
        <Title />
        <section className="db-empty">
          <EmptyRankCard />
          <div>
            <h2>Your wallet. Your rank.</h2>
            <p>Connect a wallet to see your card, your seats and every hand you&apos;ve played.</p>
            <WalletMenu open={walletOpen} setOpen={setWalletOpen} />
            <Link href="/leaderboard" className="db-link">See who&apos;s on top</Link>
          </div>
        </section>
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
            Seat {s.seat + 1} · stack <i><Sol /> {sol(s.synced_stack)}</i> (last synced)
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
            : card?.verifiedHands ? <RankCard card={cardData(card)} you />
            : card ? <EmptyRankCard wallet={me} />
            : <div className="db-card-wait" role="status"><b>Your rank card can&apos;t be reached</b>The hand history server is offline. Your money and seats come straight from Solana.</div>}
          {card && (
            <div className="db-me-side">
              <LevelProgress card={card} />
              <ShareCard wallet={me} rank={card.rank} mine />
            </div>
          )}
        </section>

        <div className="db-main">
          <section className="pp-panel" id="seats">
            <dl className="db-money">
              {/* `.db-stat b` = the wallet balance (read by e2e/refund.mjs) */}
              <div className="db-stat"><dt>Wallet</dt><dd><b><Sol /> {balance === null ? "…" : sol(balance)}</b><span>devnet SOL</span></dd></div>
              <div className="db-stat"><dt>At tables</dt><dd><b><Sol /> {seats ? sol(atTables) : "…"}</b><span>{seats ? `${seats.length} seat${seats.length === 1 ? "" : "s"} · last synced` : "reading…"}</span></dd></div>
            </dl>
            {seats === null && <p className="pp-note">Reading your seats from Solana…</p>}
            {seats && !seats.length && (
              <p className="pp-note">
                You have no seat right now. <Link href="/tables">Find a table</Link>
              </p>
            )}
            {!!others.length && <ul className="db-seats" aria-label="My seats">{others.map(seatItem)}</ul>}
            {!!seats?.length && (
              <p className="db-fine">Leaving takes effect after the current hand. Your stack goes to {short(wallet.publicKey)} once the hand is synced to Solana.</p>
            )}
          </section>

          <section className="pp-panel">
            <header><h2>My game</h2><small>All verified hands</small></header>
            <PlayerStats card={card} net={player ? BigInt(player.net) : null} />
          </section>

          <section className="pp-panel" id="hands">
            <header><h2>My hands</h2><small>Anyone can verify every hand</small></header>
            {player === undefined && <p className="pp-note">Loading…</p>}
            {player === null && <p className="pp-note">The hand history can&apos;t be reached. Your money and seats are read straight from Solana.</p>}
            {player && !player.recent.length && (
              <p className="pp-note">
                No finished hands yet. <Link href="/tables">Find a table</Link>
              </p>
            )}
            {!!player?.recent.length && <HandList hands={player.recent} self={me} />}
          </section>

          <section className="pp-panel rank-box" data-testid="near-me">
            <header><h2>{card?.rank ? "Players near you" : "Leaderboard"}</h2><Link href="/leaderboard">See the full leaderboard</Link></header>
            {near?.rows.length ? (
              <table className="rank-table"><RankHead /><tbody>{near.rows.map((r) => <RankRow key={r.wallet} card={r} you={r.wallet === me} />)}</tbody></table>
            ) : <p className="pp-note">{card === undefined ? "Loading…" : card === null ? "Ranks can't be reached right now." : "Nobody is ranked yet. Play one hand against a person and the first spot is yours."}</p>}
          </section>
        </div>
      </div>
      <style>{PANEL_CSS + CSS}</style>
    </div>
  );
}

/** Seats with money the player can take out now: always at the very top. */
const MONEY_STATES = new Set<Seat["state"]>(["cashout", "refund", "stalled"]);

const Title = () => <h1 className="db-title"><Gloss>Your</Gloss> <Gloss tone="blue">dashboard</Gloss></h1>;

const STATE_TEXT: Record<Seat["state"], string> = {
  playing: "playing",
  joining: "waiting to be seated",
  leaving: "leaving after this hand",
  syncing: "left · syncing final stack",
  cashout: "ready to cash out",
  refund: "table refunded · claim your stack",
  stalled: "table stalled (no sync for its refund timeout) · refund available",
  closed: "table not found",
};

const CSS = `
.db{position:relative;z-index:1;container-type:inline-size;padding:14px 0 48px;font-family:var(--font-outfit),system-ui,sans-serif;color:#fff}
.db h1,.db h2,.db p{margin:0}
.db ul{margin:0;padding:0;list-style:none}
.db-title{padding:6px 10px 20px;font-size:clamp(30px,6.2cqw,54px);text-transform:uppercase}
.db-title .gloss + .gloss{margin-left:.12em}

/* money waiting: first thing on the page */
.db-waiting{margin-bottom:18px;padding:16px 18px;border-radius:24px;background:linear-gradient(180deg,#ffdc5e,#ffb81f);color:#1c0620;box-shadow:0 0 0 4px #1c0620,0 14px 34px rgba(5,0,18,.4)}
.db-waiting h2{font-size:20px;font-weight:800}
.db-waiting li{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px 18px;margin-top:10px}
.db-waiting li + li{padding-top:10px;border-top:1px solid rgba(28,6,32,.25)}
.db-waiting .db-btn{background:#1c0620;color:#fff !important;box-shadow:none}
.db-waiting .db-btn:hover:not(:disabled){background:#3b1a63}
.db-waiting .db-btn:disabled{background:rgba(28,6,32,.25);color:#1c0620 !important}
.db-msg{margin-bottom:16px !important;padding:12px 18px;border-radius:16px;background:#14041f;box-shadow:inset 0 0 0 1px rgba(255,210,77,.5);font-size:15px;color:#ffe9a3}

/* card on the left (stays in view), everything else on the right */
.db-grid{display:grid;gap:20px}
.db-me{display:grid;justify-items:center;align-content:start;gap:22px;padding:10px 8px 4px}
.db-me-side{display:grid;gap:18px;width:min(100%,340px)}
.db-main{display:grid;gap:18px;min-width:0}
.db-me .rc{--rc-w:min(300px,calc(100cqw - 32px))}
.db-card-wait{display:grid;place-content:center;gap:8px;width:min(300px,100%);min-height:220px;padding:24px;border-radius:24px;border:3px dashed rgba(255,255,255,.28);text-align:center;font-size:14.5px;line-height:1.5;color:#d9c9ea}
.db-card-wait b{font-size:18px;font-weight:600;color:#fff}
@container (min-width:600px){
  .db-me{grid-template-columns:auto minmax(0,1fr);align-items:center;justify-items:start;gap:34px}
  .db-me .rc{--rc-w:264px}
  .db-me-side{width:min(100%,420px)}
}
@container (min-width:980px){
  .db-grid{grid-template-columns:312px minmax(0,1fr);gap:30px;align-items:start}
  .db-me{position:sticky;top:18px;grid-template-columns:1fr;justify-items:center;gap:20px}
  .db-me .rc{--rc-w:min(292px,calc(46 * var(--vh)))}
}

.db-money{display:grid;grid-template-columns:1fr 1fr;margin:0 0 14px}
.db-stat + .db-stat{padding-left:18px;border-left:1px solid rgba(255,255,255,.13)}
.db-stat dt{font-size:13.5px;color:#e0d2f0}
.db-stat dd{margin:2px 0 0}
.db-stat b{display:block;font-size:clamp(24px,6cqw,32px);font-weight:600;line-height:1.15;white-space:nowrap;font-variant-numeric:tabular-nums}
.db-stat span{font-size:12.5px;color:#bda9d6}
.db-seats{display:grid;gap:8px}
.db-seats li{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px 16px;padding:12px 14px;border-radius:16px;background:rgba(255,255,255,.06)}
.db-seat-what{display:flex;flex-wrap:wrap;align-items:center;gap:3px 10px;min-width:0;flex:1 1 220px}
.db-seat-what b{font-size:16px;font-weight:600}
.db-seat-what small{flex-basis:100%;font-size:13px;color:#e0d2f0}
.db-seat-what small i{font-style:normal;font-weight:600;color:#fff}
.db-waiting .db-seat-what small,.db-waiting .db-seat-what small i{color:#1c0620}
.db-state{padding:3px 10px;border-radius:99px;background:rgba(255,255,255,.13);font-size:12.5px;line-height:1.35}
.is-playing .db-state{background:#0f5e38;color:#c9ffdf}
.db-waiting .db-state{background:rgba(28,6,32,.13)}
.db-fine{margin-top:12px !important;font-size:12.5px;line-height:1.5;color:#bda9d6}
.db-btn{display:inline-flex;align-items:center;justify-content:center;gap:10px;min-height:46px;padding:0 20px 0 8px;border:0;border-radius:15px;cursor:pointer;background:linear-gradient(180deg,#ffe066,#ffb81f);color:#1c0620 !important;font:600 15px var(--font-outfit),sans-serif;box-shadow:inset 0 1px 0 rgba(255,255,255,.6),inset 0 -2px 0 rgba(150,80,0,.3);transition:filter .2s,background .2s}
.db-btn:hover:not(:disabled){filter:brightness(1.07)}
.db-btn:disabled{cursor:default;opacity:.7}
.db-btn-ico{display:grid;place-items:center;width:32px;height:32px;border-radius:10px;background:#1c0620;color:#ffc61a;font-size:12px}
.db-waiting .db-btn-ico{background:rgba(255,255,255,.14)}
.db a:focus-visible,.db button:focus-visible{outline:3px solid #fff;outline-offset:2px}
.db-waiting button:focus-visible{outline-color:#1c0620}

/* not connected */
.db-empty{display:grid;justify-items:center;gap:30px;padding:14px 0 30px;text-align:center}
.db-empty .rc{--rc-w:min(290px,calc(100cqw - 40px))}
.db-empty > div{display:grid;justify-items:center;gap:14px;max-width:400px}
.db-empty h2{text-wrap:balance;font-size:clamp(28px,6cqw,40px);font-weight:600;line-height:1.1}
.db-empty > div > p{font-size:17px;line-height:1.5;color:#d9c9ea}
.db-empty .hc-pop{left:50%;right:auto;transform:translateX(-50%);text-align:left;animation:none}
.db-link{display:inline-flex;align-items:center;min-height:44px;color:#ffd24d;font-weight:600}
.db-link:hover{text-decoration:underline}
@container (min-width:640px){
  .db-empty{grid-template-columns:auto auto;justify-content:center;align-items:center;gap:clamp(40px,8cqw,90px);text-align:left}
  .db-empty > div{justify-items:start}
  .db-empty .hc-pop{left:0;transform:none}
}
/* phones in landscape: a card that fits the short screen */
html[data-land] .db-title{padding-bottom:12px;font-size:30px}
html[data-land] .db-me .rc,html[data-land] .db-empty .rc{--rc-w:200px}
html[data-land] .db-me{position:static}
`;
