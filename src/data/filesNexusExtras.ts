import { CLOUDFLARE_WORKER_FILES } from './filesCloudflareWorker';
import type { ProjectFile } from './types';

export const NEXUS_EXTRA_FILES: ProjectFile[] = [
  ...CLOUDFLARE_WORKER_FILES,
  {
    path: 'PROJECT_STATUS.md',
    category: 'infra',
    language: 'markdown',
    description: 'Poctivý stav projektu PAVELAI NEXUS V10 (co je hotovo a co vyžaduje cílový server).',
    content: `# PROJECT_STATUS — PAVELAI NEXUS V10

**Stav systému:** NOT YET PRODUCTION READY (vyžaduje cílové spuštění Docker Compose, PostgreSQL, Valkey, Ollama a bezpečnostní testy na hostitelském stroji).

## Ověřeno v AI Studio / Node.js workbenchu
- TypeScript kompilace (\`npm run build\`, \`tsc --noEmit\`) a jednotkové testy (\`node:test\`)
- Syntaktická kontrola všech zabalených Python souborů (\`ast.parse\`), JSON konfigurací a \`scripts/bootstrap.sh\`
- Generátor ZIP archivu včetně \`overrides\` a dynamických MCP pluginů
- Reálné Web Crypto RS256 / JWKS / HMAC-SHA256 ověřování v záložce Auth Lab
- Klientské WebGPU WebLLM a přímé bezklíčové OpenAI-kompatibilní endpointy

## Čeká na ověření na cílovém serveru
- \`make bootstrap && make pull-models && make up\`
- \`uv lock && pytest / tests/e2e_verify.py\` proti běžícímu PostgreSQL 18, Valkey 9.2, BiFrost, AgentGateway a Ollama
- Nasazení Cloudflare Worker brány přes \`wrangler deploy\`
`,
  },
  {
    path: 'SECURITY_FINDINGS.md',
    category: 'infra',
    language: 'markdown',
    description: 'Bezpečnostní nálezy, obrany a zbývající kroky před produkčním provozem.',
    content: `# SECURITY_FINDINGS

## Implementované obrany
- RS256 JWT + JWKS publikace + rotace refresh tokenů s detekcí znovupoužití (family revocation)
- Jednorázové WebSocket autentizační tickety (\`auth:ws_ticket:*\`, atomické \`GETDEL\`, 30s TTL)
- Account lockout po opakovaných chybných přihlášeních a double-submit CSRF helper
- HMAC-SHA256 Webhooky s timestamp validací (±300 s) a Valkey anti-replay nonce cache
- SSRF ochrana ve všech 13 nástrojích \`mcp-osint\` (blokace privátních, loopback, link-local a metadata IP)
- Cloudflare Worker (\`edge/cloudflare-worker/src/{index,routes,jwt,rateLimit,webhook,security}.ts\`) maže klientské hlavičky \`X-User-*\` / \`X-Edge-*\`, skrývá hlavičky originu (\`Server\`, \`Via\`, \`X-Powered-By\`), přepisuje \`Location\`, vynucuje fail-closed routing, rate limiting (CF binding + sliding-window fallback), HMAC-SHA256 + ±300 s timestamp na edge (replay 409 řeší FastAPI) a duální WS auth (\`?ticket=\` nebo \`Sec-WebSocket-Protocol: bearer.<jwt>\`; trvalý \`?token=\` blokuje)

## Před nasazením do produkce doplnit
- Přepnout \`COOKIE_SECURE=true\` za HTTPS (Caddy TLS / Cloudflare Tunnel)
- Vygenerovat silná náhodná hesla a RS256 klíče přes \`make bootstrap\`
- Nastavit \`BACKEND_ORIGIN\`, \`WEBHOOK_HMAC_SECRET\` a volitelně \`EDGE_ORIGIN_SECRET\` přes \`wrangler secret put\` (nikdy do \`wrangler.toml\`)
- Nastavit \`ALLOWED_ORIGINS\` na konkrétní doménu v \`wrangler.toml\` a ověřit shodu \`JWT_ISSUER\` (\`ship-agent-core\` pro FastAPI/AgentGateway)
- Pro web3 podpis připojit externí Docker secret; jinak zůstává \`web3-broker\` v read-only režimu
`,
  },
  {
    path: 'DEPLOYMENT_CHECKLIST.md',
    category: 'infra',
    language: 'markdown',
    description: 'Kontrolní seznam nasazení pro lokální PC, Oracle ARM, Kaggle tunel a Cloudflare.',
    content: `# DEPLOYMENT_CHECKLIST

1. [ ] Spustit \`make bootstrap\` (vygeneruje \`.env\`, RS256 pár a \`jwks.json\`)
2. [ ] Ověřit, že v \`.env\` nezůstaly žádné hodnoty \`replace_with_*\`
3. [ ] Spustit \`make pull-models\` (nebo nastavit \`FREE_TIER_BASE_URL\` na Kaggle/Colab tunel)
4. [ ] Spustit \`make up\` a ověřit \`/health\` na Caddy i Agent Core
5. [ ] Spustit \`make test\` a zkontrolovat průchod všech 7 bezpečnostních scénářů
6. [ ] (Volitelně) Nasadit \`edge/cloudflare-worker\` přes \`npx wrangler deploy\`
`,
  },
  {
    path: 'KNOWN_LIMITATIONS.md',
    category: 'infra',
    language: 'markdown',
    description: 'Známá omezení a hranice ověření bez živého Docker hostitele.',
    content: `# KNOWN_LIMITATIONS

- WebLLM (WebGPU) v prohlížeči vyžaduje podporovaný moderní prohlížeč s WebGPU (Chrome/Edge/Safari Technology Preview).
- Přímé volání lokální Ollamy z prohlížeče vyžaduje nastavení \`OLLAMA_ORIGINS\` v prostředí hostitele.
- Komerční cloudové API klíče (Gemini, OpenAI, Anthropic) nejsou vyžadovány a nejsou v tomto profilu aktivní.
- Self-Reprogramming v \`agent-core\` je záměrně **fail-closed**, dokud není nastaven E2B sandbox (\`E2B_API_URL\` / \`E2B_API_KEY\`).
- E2E testy závisí na běžících kontejnerech PostgreSQL, Valkey, BiFrost, AgentGateway a Ollama.
`,
  },
];
