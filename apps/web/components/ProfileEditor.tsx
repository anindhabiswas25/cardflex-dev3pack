"use client";

// Edit profile (CF-115): a card over the dashboard with the two things a
// player can change, name and avatar. Both are public and signed.
import { useState } from "react";
import { AVATAR_TOTAL, Avatar } from "./Avatar";
import { Modal } from "./Modal";
import { CHARACTERS, characterOf } from "@/lib/rank";
import { errorText } from "@/lib/format";
import { saveProfile, type Look } from "@/lib/profile";
import type { ApiProfile } from "@/lib/api";
import type { CfWallet } from "@/lib/wallet";

export function ProfileEditor({ wallet, saved, onSaved, onClose }: { wallet: CfWallet; saved: ApiProfile | null; onSaved: (p: ApiProfile) => void; onClose: () => void }) {
  const [name, setName] = useState(saved?.name ?? "");
  const [avatar, setAvatar] = useState(saved?.avatar ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const typed = name.trim(), bad = typed !== "" && !/^(?=.*[A-Za-z])[A-Za-z0-9_]+( [A-Za-z0-9_]+)*$/.test(typed);
  const look: Look = { name: typed || null, avatar };
  const same = look.name === (saved?.name ?? null) && avatar === (saved?.avatar ?? null);
  const shown = avatar ?? characterOf(wallet.publicKey.toBase58()).index + 1;

  return (
    <Modal title="Edit profile" testid="profile-editor" onClose={onClose}>
      <form className="pe" onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError("");
        try { onSaved(await saveProfile(wallet, look)); } catch (x) { setError(errorText(x)); setBusy(false); }
      }}>
        <label className="pe-name">Name
          <input value={name} maxLength={16} placeholder="Pick a name" autoComplete="off" spellCheck={false} aria-invalid={bad} aria-describedby="pe-name-help" onChange={(e) => { setError(""); setName(e.target.value); }} data-testid="name-input" />
        </label>
        <p id="pe-name-help" className={`pe-help ${bad ? "is-bad" : ""}`}>3 to 16 letters or numbers. One change a week.</p>
        <fieldset><legend>Avatar</legend>
          <div className="pe-avatars">
            {Array.from({ length: AVATAR_TOTAL }, (_, i) => (
              <label key={i} title={CHARACTERS[i].name}>
                <input type="radio" name="avatar" className="sr-only" checked={shown === i + 1} onChange={() => { setError(""); setAvatar(i + 1); }} />
                <Avatar name={CHARACTERS[i].name} index={i} size={72} />
              </label>
            ))}
          </div>
        </fieldset>
        {error && <p className="pe-error" role="alert">{error}</p>}
        <button type="submit" className="md-main" disabled={busy || bad || same || (typed.length > 0 && typed.length < 3)} data-testid="profile-save">{busy ? "Waiting for your wallet…" : "Save"}</button>
      </form>
      <style>{CSS}</style>
    </Modal>
  );
}

const CSS = `
.pe{display:grid;gap:14px}
.pe fieldset{min-width:0;margin:0;padding:0;border:0}
.pe legend,.pe-name{padding:0;font-size:15px;font-weight:600}
.pe legend{margin-bottom:10px}
.pe-name{display:grid;gap:8px}
.pe-name input{width:100%;height:50px;padding:0 18px;border:1px solid rgba(255,214,102,.3);border-radius:18px;background:rgba(6,2,16,.55);color:#fff;font:600 17px var(--font-outfit),sans-serif}
.pe-name input::placeholder{color:#a892c4}
.pe-name input:focus{outline:none;border-color:#ffd76a;box-shadow:0 0 0 4px rgba(255,214,102,.2)}
.pe-help{margin-top:-6px !important;font-size:13px;color:#e0d2f0}
.pe-help.is-bad,.pe-error{color:#ffb3bd}
.pe-error{font-size:15px;font-weight:600}
.pe-avatars{display:grid;grid-template-columns:repeat(4,minmax(0,68px));justify-content:space-between;gap:16px 14px;padding:6px 6px 8px}
.pe-avatars img{width:100% !important;height:auto !important;aspect-ratio:1}
.pe-avatars label{display:block;border-radius:50%;cursor:pointer}
.pe-avatars label:hover{filter:brightness(1.12)}
.pe-avatars label:has(:checked){box-shadow:0 0 0 3px #1c0836,0 0 0 6px #ffe800}
.pe-avatars label:has(:focus-visible){outline:3px solid #fff;outline-offset:7px}
/* phones in landscape: one wide row per part, so it fits the short screen */
html[data-land] .pe{gap:10px}
html[data-land] .pe-avatars{grid-template-columns:repeat(8,44px);gap:8px;padding:4px 4px 6px}
html[data-land] .pe-name input{height:44px}
`;
