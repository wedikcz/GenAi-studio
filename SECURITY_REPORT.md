# SECURITY_REPORT — PAVELAI NEXUS V10

**Datum auditu:** 2026-12-23
**Celkový stav:** **Opraveno vše opravitelné v tomto prostředí; 1 tranzitivní dev-only závislostní upozornění a externí nasazovací kroky čekají na uzavření**

## Opravené nálezy

| Závažnost | Oblast | Soubor | Popis a oprava | Stav |
|---|---|---|---|---|
| **Vysoká** | Zápis cest v ZIP archivu (Zip Slip) | `src/utils/archive.ts`, `server.ts` | `POST /api/archive.zip` předával neověřené cesty z `extraFiles` a `overrides` přímo do JSZip. Přidána funkce `assertSafeArchivePath` blokující `..`, absolutní cesty, zpětná lomítka, drive prefixy, null byty a prázdné segmenty (limit 50 dodatečných souborů, vrací `HTTP 400`). | **Opraveno & ověřeno** |
| **Vysoká** | Výchozí hesla v šablonách a skriptech ZIPu | `.env.example`, `scripts/bootstrap.sh`, `services/agent-core/app/config.py`, `auth.py`, `frontend/index.html`, `tests/e2e_verify.py` | Odstraněna pevná výchozí hesla pro správce i BiFrost. `bootstrap.sh` nově generuje náhodná hesla přes `openssl rand -hex 16`, FastAPI se chová fail-closed bez nastaveného hesla, HTML formulář nemá předvyplněné heslo a E2E test vyžaduje proměnnou prostředí. | **Opraveno & ověřeno** |
| **Střední** | Chybějící HTTP bezpečnostní hlavičky | `server.ts`, `Caddyfile` | Vypnuto `X-Powered-By` a přidány hlavičky `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Permissions-Policy` a `Cross-Origin-Resource-Policy: same-site`. `Caddyfile` nově skrývá `-Server` a přidává stejné hlavičky. | **Opraveno & ověřeno** |
| **Střední** | Fail-open kontrola smazaných relací | `src/server/authRoutes.ts` | Ověření Bearer JWT kontrolovalo jen existující revokovanou relaci (`sess.length > 0 && sess[0].revoked`). Změněno na fail-closed (`sess.length === 0 || sess[0].revoked`). | **Opraveno** |
| **Střední** | Chybějící IP rate limiting | `src/server/rateLimiter.ts`, `server.ts` | Přidán sliding-window rate limiter pro `/api/v10/auth/*` (40/min), `/api/archive.zip` (30/min) a `/api/think` (20/min) s hlavičkami `X-RateLimit-*` a `Retry-After`. | **Opraveno & ověřeno** |
| **Střední** | Souběžné první přihlášení přes Firebase | `src/server/authRoutes.ts` | Povýšení prvního uživatele na roli `admin` v `/auth/firebase-login` bylo zabaleno do databázové transakce `db.transaction`. | **Opraveno** |
| **Střední** | CSRF na cookie logout + timing na login | `src/server/authRoutes.ts` | `POST /auth/logout` nově kontroluje `Origin` / `X-Requested-With` při použití cookie a neexistující uživatel v `/auth/login` spouští porovnání přes `scrypt`, aby se srovnala doba odpovědi. | **Opraveno** |
| **Střední** | Neomezené čtení odpovědi a chybějící timeout | `src/server/nexusRoutes.ts` | `osint_robots_and_security_txt` nově čte z validovaného `origin` a omezuje čtení těla na 16 KiB (`readBoundedText`); upstream `fetch` v `/agents/run/stream` dostal 30s `AbortController` timeout. | **Opraveno** |
| **Střední** | JWT v query parametru na SSE / WS | `services/agent-core/app/auth.py`, `src/server/wsServer.ts` | Odstraněn fallback `?token=` z FastAPI `/stream/sse` (pouze `Authorization: Bearer` nebo `HttpOnly` cookie) a živý WebSocket server výslovně blokuje `?token=` i `?access_token=` s `HTTP 401`. | **Opraveno & ověřeno** |

## Audit závislostí (`bun audit`)

- Přímý balíček `esbuild` byl povýšen na `^0.28.2` (nejnovější verze).
- **Zbývající nález (1× střední, dev-only, tranzitivní):** `drizzle-kit@0.31.11` (nejnovější stabilní verze) přenáší `@esbuild-kit/esm-loader > esbuild@0.18.20` (`GHSA-67mh-4wv8-2f99`, týká se pouze lokálního dev serveru esbuild `<=0.24.2`, nikoli produkčního serveru Express/Vite). Trvalé odstranění vyžaduje budoucí stabilní verzi `drizzle-kit` bez `@esbuild-kit`.

## Konfigurační body k manuálnímu uzavření před produkcí

- V `docker-compose.yml` zafixovat verze/digesty obrazů `ollama/ollama:latest` a `ghcr.io/foundry-rs/foundry:latest`.
- Přepnout `COOKIE_SECURE=true` a nastavit vlastní HTTPS `SITE_ADDRESS`.
- Nastavit `BACKEND_ORIGIN`, `WEBHOOK_HMAC_SECRET`, volitelně `EDGE_ORIGIN_SECRET` přes `wrangler secret put` (nikdy do `wrangler.toml`) a sladit `JWT_ISSUER` (`ship-agent-core` pro FastAPI/AgentGateway).
- Pokud není nastaven `ADMIN_PASSCODE` v prostředí, dokončit první zabezpečení administrátora přes bootstrap endpoint před sdílením aplikace.

## Ověřené bezpečnostní pilíře

- Privátní klíče a databázové údaje zůstávají výhradně na serveru; veřejný `/api/v10/auth/jwks.json` neobsahuje privátní pole `d`.
- Všechny SQL dotazy používají parametrizovaný Drizzle ORM.
- Žádné `dangerouslySetInnerHTML`, `innerHTML`, `eval` ani pevně zakódované komerční API klíče v produkčním kódu.
- Veřejné výstupy OSINT nástrojů i endpoint probe mají blokaci privátních, loopback a metadata IP adres.
