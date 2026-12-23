# TEST_RESULTS — PAVELAI NEXUS V10

**Datum běhu:** 2026-12-23
**Režim E2E:** Read-only Playwright UI kontroly (bez mutací PostgreSQL databáze dle zadání)

## Souhrn výsledků

| Kategorie | Příkaz / nástroj | Výsledek | Detaily |
|---|---|---|---|
| Jednotkové a bezpečnostní testy (TS) | `npx tsx --test src/utils/*.test.ts src/server/*.test.ts` | **PASS (39 / 39)** | 0 chyb; pokrývá `cryptoAuth`, `rateLimiter`, `archive` (vč. Zip Slip a nulových default hesel), `authLab`, `brain`, `edgeGateway`, `workbench` |
| Testy Cloudflare Workeru | `node --test edge/cloudflare-worker/tests/gateway.test.mjs` | **PASS (2 / 2)** | RS256 podpis + tamper rejection, HMAC-SHA256 webhook formát shodný s FastAPI |
| Python AST kontrola | `python3 ast.parse` | **PASS (18 / 18)** | Všechny zabalené `.py` soubory syntakticky platné |
| Shell syntaxe | `bash -n scripts/bootstrap.sh` | **PASS (1 / 1)** | Bez syntaktických chyb |
| JSON konfigurace | `JSON.parse` | **PASS (3 / 3)** | `config/bifrost/config.json`, `edge/cloudflare-worker/package.json`, `tsconfig.json` |
| Validátor projektu | `validateProjectFiles` | **PASS (0 nálezů)** | 0 chyb, 0 varování napříč soubory archivu |
| Typová kontrola | `tsc --noEmit` (`lint_applet`) | **PASS** | 0 chyb |
| Produkční build | `vite build` (`compile_applet`) | **PASS** | Sestavení úspěšné |
| Bundling Workeru | `esbuild --bundle --format=esm --platform=neutral` | **PASS** | `22 787 B` bez chyb |
| Audit závislostí | `bun audit` | **1 MODERATE (dev-only)** | Tranzitivní `drizzle-kit > esbuild@0.18.20` (`GHSA-67mh-4wv8-2f99`); přímý `esbuild` aktualizován na `^0.28.2` |
| Živé HTTP sondy (read-only) | `http://127.0.0.1:3000` | **PASS** | `/api/health` 200, hlavičky OK, `X-Powered-By` skryto, Zip Slip `extraFiles`/`overrides` oba `400`, `/api/v10/auth/me` `401`, `/api/v10/audit` `401`, `/api/v10/auth/jwks.json` `200` (2 klíče, bez `d`), rate-limit hlavičky `40/37`, WS `?token=` `401` |
| Playwright UI E2E (read-only) | `playwright-cli` (Chromium `1440×900`) | **PASS (7 / 7 záložek)** | Přehled, Soubory, Architektura, Brain, Auth Lab, Nasazení (+ Cloudflare Edge Gateway Lab), Architekt AI — všechny `scrollW === 1440`, 0 JS runtime chyb. *(Očekávané `401` na `/api/v10/auth/refresh` při nepřihlášeném otevření Auth Labu je standardní bez-session stav.)* |

## Netestované oblasti (vyžadují externí prostředí)

- Živé mutační testy PostgreSQL 18 / Valkey 9.2 (rotace refresh tokenů v Docker stacku, account lockout, replay nonce `409` pod paralelní zátěží) — záměrně přeskočeno dle požadavku bez DB mutací.
- `tests/e2e_verify.py` proti běžícímu kontejnerovému stacku (Caddy + FastAPI + AgentGateway + BiFrost + Ollama + MCP služby).
- `npx wrangler dev` / `npm run dry-run` s reálným Cloudflare účtem a Tunelem.
- Zátěžové testy a test obnovy ze záloh.
