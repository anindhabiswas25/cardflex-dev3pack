# dev3pack deployment (Byte Arena)

Public: https://dev3pack.189-72-154-215.sslip.io — the Hostinger VPS, next to
(and separate from) the live Card Flex site. It runs the DEVELOPMENT program
`Efaf8cwnToJk5RTPtNq5tjMkJs9UL7bhSy6BshRZcEPB` and its tables; the live site,
its program and lobby tables are never touched.

| service | user | port (127.0.0.1) | reads |
| --- | --- | --- | --- |
| cfarena-web | cfarena | 3140 | — |
| cfarena-api | cfarena | 4140 (`/api/`) | stack.env, public records |
| cfarena-keeper | cfarena | 9540 (health) | stack.env, keeper + operator keys |
| cfarena-arena | cfarena-gw | 4340 (`/arena/v1/`, `/arena/health`) | arena.env, arena faucet |
| cfarena-bots | cfarena-bots | 4342 (internal) | bots.env, bots faucet |

- Code: `/opt/cfarena/{bin,wasm,web}` (root-owned, ~58 MB: minified esbuild
  bundles + Next standalone). Node: the shared `/opt/node/bin/node`.
- State: `/var/lib/cfarena` (hand index), `/var/lib/cfarena-gw` (run keys +
  pool, 0700), `/var/lib/cfarena-bots` (0700), `/var/lib/cfarena-records`
  (public projection for the API, setgid group cfarena).
- Secrets: `/etc/cfarena/*.env` and `/etc/cfarena/keys/*.json`, each 0640
  root:<the one user that needs it>. Never in the repo.
- nginx: `/etc/nginx/sites-available/cfarena` (from `nginx.conf`, certbot
  added TLS). `/arena` itself is the web hub page, so only `/arena/v1/` and
  `/arena/health` go to the gateway.
- ONE keeper per table: don't run `pnpm stack:dev` locally while
  cfarena-keeper runs.

Redeploy: `bash scripts/deploy-dev3pack.sh` (or `--web-only` /
`--services-only`). Logs: `journalctl -u cfarena-arena -f`.

Byte documents for this host:
`ARENA_START_KEY=… node scripts/byte-document.mjs arena https://dev3pack.189-72-154-215.sslip.io/arena`
(see `docs/runbooks/byte-arena.md`).
