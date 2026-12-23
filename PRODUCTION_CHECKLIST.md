# PRODUCTION_CHECKLIST — PAVELAI NEXUS V10

> **Poznámka:** Produkční připravenost nelze vyhlásit, dokud nejsou odškrtnuty všechny povinné body níže.

## 1. Tajemství a identita
- [ ] Spustit `make bootstrap` a ověřit, že `.env` neobsahuje žádné hodnoty `replace_with_*`.
- [ ] Nastavit `ADMIN_PASSCODE` / `ADMIN_USERNAME` (nebo dokončit první jednorázový bootstrap správce před zpřístupněním).
- [ ] Nastavit `COOKIE_SECURE=true` za HTTPS (Caddy TLS / Cloudflare Tunnel).
- [ ] Ověřit práva `600` na `keys/jwt_private.pem` a nikdy necommitovat `.env`, `.dev.vars` ani privátní klíče.

## 2. Cloudflare Worker & síťová hranice
- [ ] Vytvořit soukromý Cloudflare Tunnel (`cloudflared tunnel create`) bez otevřeného veřejného portu backendu.
- [ ] Nastavit `BACKEND_ORIGIN`, `WEBHOOK_HMAC_SECRET` a volitelně `EDGE_ORIGIN_SECRET` přes `npx wrangler secret put`.
- [ ] Nastavit konkrétní produkční `ALLOWED_ORIGINS` v `edge/cloudflare-worker/wrangler.toml` a ověřit `workers_dev = false`.
- [ ] Sladit `JWT_ISSUER` (`ship-agent-core` pro FastAPI + AgentGateway, `pavelai-nexus-v10` pro Express `/api/v10`).
- [ ] Odkomentovat a aktivovat produkční Rate Limiting bindings (`AUTH_RL`, `WEBHOOK_RL`, `API_RL`).
- [ ] Spustit `npm run dry-run`, a teprve **po výslovném schválení** nasadit přes `npx wrangler deploy`.

## 3. Kontejnery, závislosti a zálohy
- [ ] Nahradit `:latest` tagy v `docker-compose.yml` (`ollama/ollama:latest`, `ghcr.io/foundry-rs/foundry:latest`) konkrétní verzí nebo SHA256 digestem.
- [ ] Sledovat vydání stabilní verze `drizzle-kit` bez tranzitivního dev-only `esbuild@0.18.20` (`GHSA-67mh-4wv8-2f99`).
- [ ] Spustit `make pull-models && make up && make test` (`tests/e2e_verify.py` s `BOOTSTRAP_ADMIN_PASSWORD` načteným z `.env`).
- [ ] Ověřit zálohu a obnovu PostgreSQL (`pg_data`), SeaweedFS S3 (`s3_data`) a `web3_state`.
- [ ] Pro `web3-broker` bez externího Docker secretu potvrdit běh v read-only / simulačním režimu.
