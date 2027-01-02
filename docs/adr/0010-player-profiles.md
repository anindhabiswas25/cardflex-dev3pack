# ADR 0010 — Player profiles

- **Status:** Accepted (CF-115)
- **Date:** 2027-01-02
- **Code:** `services/api/src/profiles.ts`, `apps/web/lib/profile.ts`, `apps/web/components/ProfileEditor.tsx`

## Context

Players want a name and a look on their rank card. A profile says nothing
about money or cards and isn't worth a transaction, but only the wallet's
owner may change it.

## Decision

- A profile is a **name** and an **avatar** (1–8), nothing else. Both are
  public. The card's frame comes from the level and can't be picked. Rank,
  points and level never depend on the profile.
- **Saving:** the wallet signs a plain text with every field and the time
  (`profileMessage`; the same text is built in `apps/web/lib/profile.ts`). The
  API checks the Ed25519 signature, takes it only within 10 minutes, and only
  if its time is newer than the last one used, so a signature works once.
  `POST /profiles` is the API's only write. Limits: 4 KB, 20 a minute per address.
- **Names:** 3–16 letters, digits, spaces or `_`. One owner per name, where
  look-alikes are the same name (case, spaces, `_`, 0/o, 1/i/l, 3/e, 4/a, 5/s,
  7/t). One change per 7 days; a name that was given up is held for its old
  owner for 30 days. Names that pass for us, for bots or for AI agents are
  reserved, and there is a list of bad words. The short wallet address is
  shown next to the name on cards, rows and the verify page; money steps never use names.
- **Storage:** `profiles.db` next to the hands database
  (`CARDFLEX_PROFILES_DB`). It can't be rebuilt from Solana, so the API writes
  a copy a day, one per weekday (`profiles.db.backup-<0-6>`). The copies are on
  the same disk: copy them elsewhere to survive losing it.
- **Taking a name away:** `CARDFLEX_PROFILES_DB=<file> pnpm --filter
  @card-flex/api profile-admin remove-name "<name>"` (on the server:
  `bin/profile-admin.mjs`). That name can never be used again; the player can
  pick another at once.
- **API offline:** the app shows short addresses, as before.

## Known limits

- The bad-word list is short and English. Expect to remove names by hand.
- Anyone can make many wallets, so many names can be taken. Names have no value.
- Two players at a table can pick the same avatar. Their names differ.
