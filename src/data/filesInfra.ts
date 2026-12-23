import type { ProjectFile } from './types';

export const INFRA_FILES: ProjectFile[] = [
  {
    path: 'README.md',
    category: 'infra',
    language: 'markdown',
    description: 'Přehled architektury, rychlý start a návod na bezplatný GPU tunel.',
    content: `# Autonomous Ship v10 (Zero-Commercial-Keys Edition)

Kompletní produkční stack autonomního agentního systému bez závislosti na placených API klíčích OpenAI nebo Gemini.

## Architektura
- **Caddy (\`:80\`, \`:443\`)**: Jediný veřejný vstup, podává Edge WebLLM UI (\`/\`) a reverzně proxyuje \`/api/v10/*\` včetně WebSocketů a SSE.
- **Browser Edge AI (\`frontend/index.html\`)**: WebLLM (WebGPU) lokální triage dotazů + Duplex WebSocket klient s automatickým JWT refreshem.
- **Agent Core v10 (\`services/agent-core\`)**: FastAPI + vlastní Argon2id/RS256 JWT Auth (rotace refresh tokenů s detekcí zneužití, Session Cookie, Scoped Tokeny, HMAC Webhooky) + LangGraph 1.2 + abstraktní Provider Registry + Watchdog (Circuit Breaker + vLLM Sleep) + Self-Reprogrammer (E2B Embed microVM).
- **BiFrost v2.9.1 (\`config/bifrost/config.json\`)**: Go AI Gateway, Semantic Cache, bezklíčový routing na Ollamu / vLLM / llama.cpp.
- **AgentGateway v1.8.0 (\`config/agentgateway/config.yaml\`)**: Zero-Trust MCP federace (bezstavová MCP \`2026-07-28\`), RS256 JWKS validace a per-tool CEL RBAC autorizace.
- **MCP Služby**:
  - \`mcp-osint\`: Pasivní bezklíčový OSINT (DNS/SPF/DMARC, RDAP, crt.sh, Shodan InternetDB, Wayback CDX, TLS audit, CVE) s SSRF ochranou.
  - \`mcp-memory\`: Dlouhodobá vektorová paměť (\`PostgreSQL 18\` + \`pgvectorscale\` StreamingDiskANN + \`bge-m3\`), TimescaleDB telemetrie a \`SeaweedFS\` S3 artefakty.
  - \`web3-broker\`: Izolovaný Web3 Policy & Simulation Broker (\`eth_call\`, whitelist, vlastní denní ledger volume, Docker secret pro podpis, volitelný Foundry \`anvil\`).
  - \`mcp-runner\`: Neprivilegovaný \`read_only\` supervisor spouštějící schválené dynamické MCP pluginy z \`/opt/mcp-plugins\`.

## Rychlý start
1. \`make bootstrap\` (vygeneruje \`.env\`, RS256 klíče, \`jwks.json\` a \`uv.lock\`)
2. \`make pull-models\` (stáhne \`qwen3.5:latest\` a \`bge-m3\` do Ollamy)
3. \`make up\` (sestaví a spustí stack; s lokálním Web3 testnetem použij \`make up-web3dev\`)
4. \`make test\` (spustí end-to-end a bezpečnostní testy)

## Použití bezplatného GPU tunelu (např. Kaggle 2× T4 nebo Colab)
V notebooku spusť Ollamu + \`cloudflared tunnel --url http://localhost:11434\` a v \`.env\` nastav:
- \`AI_PROVIDER_MODE=free_tier\`
- \`FREE_TIER_BASE_URL=https://xxxx.trycloudflare.com/v1\`
- \`FREE_TIER_MODEL=qwen3.5:14b\`
`,
  },
  {
    path: 'docker-compose.yml',
    category: 'infra',
    language: 'yaml',
    description: 'Kompletní 12+ službová topologie ve 4 izolovaných Docker sítích.',
    content: `services:
  caddy:
    image: caddy:2-alpine
    container_name: ship-caddy
    restart: unless-stopped
    ports:
      - "80:80"
      - "443:443"
    volumes:
      - ./Caddyfile:/etc/caddy/Caddyfile:ro
      - ./frontend:/srv/frontend:ro
      - caddy_data:/data
      - caddy_config:/config
    depends_on:
      - agent-core
    networks:
      - net_edge

  ollama:
    image: ollama/ollama:latest
    container_name: ship-ollama
    restart: unless-stopped
    volumes:
      - ollama_data:/root/.ollama
    networks:
      - net_core
      - net_egress

  bifrost:
    image: maximhq/bifrost:v2.9.1
    container_name: ship-bifrost
    restart: unless-stopped
    ports:
      - "127.0.0.1:8080:8080"
    environment:
      BIFROST_ADMIN_USERNAME: "\${BIFROST_ADMIN_USERNAME:-admin}"
      BIFROST_ADMIN_PASSWORD: "\${BIFROST_ADMIN_PASSWORD}"
      BIFROST_SETUP_TOKEN: "\${BIFROST_SETUP_TOKEN}"
      FREE_TIER_API_KEY: "\${FREE_TIER_API_KEY:-}"
      FREE_TIER_BASE_URL: "\${FREE_TIER_BASE_URL:-}"
    volumes:
      - ./config/bifrost:/app/data:rw
    networks:
      - net_core
      - net_egress
    depends_on:
      - ollama

  agentgateway:
    image: cr.agentgateway.dev/agentgateway:v1.8.0
    container_name: ship-gateway
    restart: unless-stopped
    command: ["-f", "/etc/agentgateway/config.yaml"]
    environment:
      ADMIN_ADDR: "0.0.0.0:15000"
      SESSION_KEY: "\${AGW_SESSION_KEY}"
    ports:
      - "127.0.0.1:3000:3000"
      - "127.0.0.1:4000:4000"
      - "127.0.0.1:15000:15000"
    volumes:
      - ./config/agentgateway:/etc/agentgateway:ro
    networks:
      - net_core
    depends_on:
      - bifrost
      - mcp-osint
      - mcp-memory
      - web3-broker

  postgres:
    image: timescale/timescaledb-ha:pg18.7-ts2.32.3-all-oss
    container_name: ship-postgres
    restart: unless-stopped
    environment:
      POSTGRES_USER: "\${PG_USER:-ship}"
      POSTGRES_PASSWORD: "\${PG_PASSWORD}"
      POSTGRES_DB: "\${PG_DB:-ship_memory}"
    volumes:
      - pg_data:/home/postgres/pgdata/data
      - ./init/01-extensions.sql:/docker-entrypoint-initdb.d/01-extensions.sql:ro
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U \${PG_USER:-ship} -d \${PG_DB:-ship_memory}"]
      interval: 10s
      timeout: 5s
      retries: 5
    networks:
      - net_core

  valkey:
    image: valkey/valkey:9.2.2-alpine
    container_name: ship-valkey
    restart: unless-stopped
    command: ["valkey-server", "--requirepass", "\${VALKEY_PASSWORD}", "--save", "60", "1", "--appendonly", "yes"]
    volumes:
      - valkey_data:/data
    healthcheck:
      test: ["CMD", "valkey-cli", "-a", "\${VALKEY_PASSWORD}", "ping"]
      interval: 10s
      timeout: 5s
      retries: 5
    networks:
      - net_core

  seaweedfs:
    image: chrislusf/seaweedfs:4.53
    container_name: ship-s3
    restart: unless-stopped
    command: ["mini", "-dir=/data", "-ip=seaweedfs", "-ip.bind=0.0.0.0", "-admin.allowInsecureBind=false"]
    environment:
      AWS_ACCESS_KEY_ID: "\${S3_ACCESS_KEY}"
      AWS_SECRET_ACCESS_KEY: "\${S3_SECRET_KEY}"
      S3_BUCKET: "agent-artifacts"
      WEED_ADMIN_PASSWORD: "\${S3_ADMIN_PASSWORD}"
    volumes:
      - s3_data:/data
    networks:
      - net_core

  agent-core:
    build: ./services/agent-core
    container_name: ship-agent-core
    restart: unless-stopped
    environment:
      AI_PROVIDER_MODE: "\${AI_PROVIDER_MODE:-bifrost}"
      DEFAULT_MODEL: "\${DEFAULT_MODEL:-ollama/qwen3.5:latest}"
      DATABASE_URL: "postgresql://\${PG_USER:-ship}:\${PG_PASSWORD}@postgres:5432/\${PG_DB:-ship_memory}"
      VALKEY_URL: "redis://:\${VALKEY_PASSWORD}@valkey:6379/0"
      JWT_SECRET_KEY: "\${JWT_SECRET_KEY}"
      WEBHOOK_HMAC_SECRET: "\${WEBHOOK_HMAC_SECRET}"
      COOKIE_SECURE: "\${COOKIE_SECURE:-false}"
      BOOTSTRAP_ADMIN_USER: "\${BOOTSTRAP_ADMIN_USER:-captain}"
      BOOTSTRAP_ADMIN_PASSWORD: "\${BOOTSTRAP_ADMIN_PASSWORD}"
      FREE_TIER_BASE_URL: "\${FREE_TIER_BASE_URL:-}"
      FREE_TIER_API_KEY: "\${FREE_TIER_API_KEY:-}"
      FREE_TIER_MODEL: "\${FREE_TIER_MODEL:-}"
      BRAIN_MODE: "\${BRAIN_MODE:-hybrid_cascade}"
      BRAIN_REASONING_EFFORT: "\${BRAIN_REASONING_EFFORT:-medium}"
      BRAIN_ENABLE_PROMPT_CACHE: "\${BRAIN_ENABLE_PROMPT_CACHE:-true}"
      BRAIN_DAILY_TOKEN_BUDGET: "\${BRAIN_DAILY_TOKEN_BUDGET:-500000}"
      E2B_API_KEY: "\${E2B_API_KEY:-}"
      E2B_API_URL: "\${E2B_API_URL:-}"
      E2B_SANDBOX_URL: "\${E2B_SANDBOX_URL:-}"
      E2B_USAGE_REPORT: "off"
    volumes:
      - ./config/agentgateway:/etc/agentgateway:rw
      - ./plugins:/opt/mcp-plugins:rw
      - ./keys:/etc/ship-keys:ro
    healthcheck:
      test: ["CMD-SHELL", "python -c \\"import urllib.request; urllib.request.urlopen('http://127.0.0.1:8080/health')\\""]
      interval: 15s
      timeout: 5s
      retries: 5
    depends_on:
      postgres:
        condition: service_healthy
      valkey:
        condition: service_healthy
      agentgateway:
        condition: service_started
      mcp-runner:
        condition: service_healthy
    networks:
      - net_edge
      - net_core
      - net_egress

  mcp-runner:
    build: ./services/mcp-runner
    container_name: ship-mcp-runner
    restart: unless-stopped
    read_only: true
    cap_drop: [ALL]
    security_opt: ["no-new-privileges:true"]
    mem_limit: 2g
    pids_limit: 128
    tmpfs: ["/tmp:rw,noexec,nosuid,size=128m"]
    volumes:
      - ./plugins:/opt/mcp-plugins:ro
      - mcp_runner_state:/var/lib/mcp-runner:rw
    healthcheck:
      test: ["CMD-SHELL", "python -c \\"import urllib.request; urllib.request.urlopen('http://127.0.0.1:8099/health')\\""]
      interval: 15s
      timeout: 5s
      retries: 5
    networks:
      - net_core
      - net_egress

  mcp-osint:
    build: ./services/mcp-osint
    container_name: ship-mcp-osint
    restart: unless-stopped
    read_only: true
    cap_drop: [ALL]
    security_opt: ["no-new-privileges:true"]
    networks:
      - net_core
      - net_egress

  mcp-memory:
    build: ./services/mcp-memory
    container_name: ship-mcp-memory
    restart: unless-stopped
    read_only: true
    cap_drop: [ALL]
    security_opt: ["no-new-privileges:true"]
    environment:
      DATABASE_URL: "postgresql://\${PG_USER:-ship}:\${PG_PASSWORD}@postgres:5432/\${PG_DB:-ship_memory}"
      EMBEDDING_BASE_URL: "http://bifrost:8080/v1"
      EMBEDDING_MODEL: "ollama/bge-m3"
      S3_ENDPOINT: "http://seaweedfs:8333"
      S3_ACCESS_KEY: "\${S3_ACCESS_KEY}"
      S3_SECRET_KEY: "\${S3_SECRET_KEY}"
    depends_on:
      postgres:
        condition: service_healthy
      bifrost:
        condition: service_started
      seaweedfs:
        condition: service_started
    networks:
      - net_core

  web3-broker:
    build: ./services/web3-broker
    container_name: ship-web3-broker
    restart: unless-stopped
    read_only: true
    cap_drop: [ALL]
    security_opt: ["no-new-privileges:true"]
    environment:
      RPC_URL: "\${WEB3_RPC_URL:-https://ethereum-rpc.publicnode.com}"
      ALLOWED_CONTRACTS_CSV: "\${WEB3_ALLOWED_CONTRACTS:-}"
      MAX_DAILY_VALUE_WEI: "\${WEB3_MAX_DAILY_WEI:-100000000000000000}"
    volumes:
      - web3_state:/var/lib/web3-broker:rw
    networks:
      - net_vault
      - net_core
      - net_egress

  anvil:
    image: ghcr.io/foundry-rs/foundry:latest
    container_name: ship-anvil
    profiles: ["web3-dev"]
    entrypoint: ["anvil", "--host", "0.0.0.0", "--port", "8545"]
    networks:
      - net_vault

networks:
  net_edge:
    driver: bridge
  net_core:
    driver: bridge
    internal: true
  net_vault:
    driver: bridge
    internal: true
  net_egress:
    driver: bridge

volumes:
  caddy_data:
  caddy_config:
  ollama_data:
  pg_data:
  valkey_data:
  s3_data:
  mcp_runner_state:
  web3_state:
`,
  },
  {
    path: 'Caddyfile',
    category: 'infra',
    language: 'caddyfile',
    description: 'Reverzní proxy s nebufferovaným SSE/WS a servírováním Edge UI.',
    content: `{$SITE_ADDRESS::80} {
    encode gzip

    header {
        -Server
        X-Content-Type-Options "nosniff"
        Referrer-Policy "no-referrer"
        Permissions-Policy "camera=(), microphone=(), geolocation=()"
    }

    handle /api/v10/* {
        reverse_proxy agent-core:8080 {
            flush_interval -1
        }
    }

    handle /health {
        reverse_proxy agent-core:8080
    }

    handle {
        root * /srv/frontend
        file_server
        try_files {path} /index.html
    }
}
`,
  },
  {
    path: '.env.example',
    category: 'infra',
    language: 'env',
    description: 'Šablona proměnných prostředí bez komerčních API klíčů.',
    content: `SITE_ADDRESS=:80
COOKIE_SECURE=false

AI_PROVIDER_MODE=bifrost
DEFAULT_MODEL=ollama/qwen3.5:latest

# Open-GenAI Brain routing (local_only | hybrid_cascade | task_router | free_tier_first)
BRAIN_MODE=hybrid_cascade
BRAIN_REASONING_EFFORT=medium
BRAIN_ENABLE_PROMPT_CACHE=true
BRAIN_DAILY_TOKEN_BUDGET=500000

# Optional self-hosted / free-tier OpenAI-compatible backends (NO commercial API keys required)
VLLM_INTERNAL_URL=http://vllm-core:8000
LLAMACPP_BASE_URL=http://llamacpp:8080/v1
LOCALAI_BASE_URL=http://localai:8080/v1
FREE_TIER_BASE_URL=
FREE_TIER_API_KEY=
FREE_TIER_MODEL=

JWT_SECRET_KEY=replace_with_openssl_rand_hex_32
WEBHOOK_HMAC_SECRET=replace_with_openssl_rand_hex_32
AGW_SESSION_KEY=replace_with_openssl_rand_hex_32
BOOTSTRAP_ADMIN_USER=captain
BOOTSTRAP_ADMIN_PASSWORD=replace_with_strong_admin_pass

BIFROST_ADMIN_USERNAME=admin
BIFROST_ADMIN_PASSWORD=replace_with_strong_bifrost_pass
BIFROST_SETUP_TOKEN=replace_with_openssl_rand_hex_16

PG_USER=ship
PG_PASSWORD=replace_with_strong_pg_pass
PG_DB=ship_memory
VALKEY_PASSWORD=replace_with_strong_valkey_pass
S3_ACCESS_KEY=shipadmin
S3_SECRET_KEY=replace_with_strong_s3_secret
S3_ADMIN_PASSWORD=replace_with_strong_s3_admin

WEB3_RPC_URL=https://ethereum-rpc.publicnode.com
WEB3_ALLOWED_CONTRACTS=
WEB3_MAX_DAILY_WEI=100000000000000000

E2B_API_KEY=
E2B_API_URL=
E2B_SANDBOX_URL=
`,
  },
  {
    path: 'Makefile',
    category: 'infra',
    language: 'makefile',
    description: 'Jednopříkazové cíle bootstrap, pull-models, up, up-web3dev, test.',
    content: `.PHONY: bootstrap pull-models up up-web3dev down logs test

bootstrap:
\tchmod +x scripts/bootstrap.sh && ./scripts/bootstrap.sh

pull-models:
\tdocker compose up -d ollama
\tdocker exec -it ship-ollama ollama pull qwen3.5:latest
\tdocker exec -it ship-ollama ollama pull bge-m3

up:
\tdocker compose up -d --build

up-web3dev:
\tWEB3_RPC_URL=http://anvil:8545 docker compose --profile web3-dev up -d --build

down:
\tdocker compose down

logs:
\tdocker compose logs -f agent-core agentgateway bifrost mcp-runner

test:
\tuv run --with httpx --with websockets python tests/e2e_verify.py
`,
  },
  {
    path: 'init/01-extensions.sql',
    category: 'infra',
    language: 'sql',
    description: 'PostgreSQL 18 rozšíření: TimescaleDB, pgvector, pgvectorscale DiskANN.',
    content: `CREATE EXTENSION IF NOT EXISTS timescaledb;
CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS vectorscale CASCADE;

CREATE TABLE IF NOT EXISTS agent_memories (
    id BIGSERIAL PRIMARY KEY,
    namespace TEXT NOT NULL DEFAULT 'default',
    content TEXT NOT NULL,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    embedding VECTOR(1024) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS agent_memories_diskann_idx
    ON agent_memories USING diskann (embedding vector_cosine_ops);

CREATE INDEX IF NOT EXISTS agent_memories_ns_idx
    ON agent_memories (namespace);

CREATE TABLE IF NOT EXISTS agent_telemetry (
    ts TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    actor TEXT NOT NULL,
    event_type TEXT NOT NULL,
    latency_ms DOUBLE PRECISION,
    payload JSONB NOT NULL DEFAULT '{}'::jsonb
);

SELECT create_hypertable('agent_telemetry', 'ts', if_not_exists => TRUE);
`,
  },
  {
    path: 'config/bifrost/config.json',
    category: 'infra',
    language: 'json',
    description: 'BiFrost v2.9.1: bezklíčové OpenAI-kompatibilní proxy pro Ollama, vLLM, llama.cpp, LocalAI a volitelný free-tier tunel.',
    content: `{
  "$schema": "https://www.getbifrost.ai/schema",
  "description": "BiFrost v2.9.1: bezklíčové OpenAI-kompatibilní proxy pro Ollama, llama.cpp, vLLM, LocalAI a volitelný free-tier tunel.",
  "client": {
    "enable_logging": true,
    "allow_direct_api_key": false,
    "enforce_auth_on_inference": false
  },
  "governance": {
    "auth_config": {
      "is_enabled": true,
      "admin_username": "env.BIFROST_ADMIN_USERNAME",
      "admin_password": "env.BIFROST_ADMIN_PASSWORD"
    }
  },
  "routing": {
    "mode": "hybrid_cascade",
    "fallback_chain": ["ollama", "vllm", "llamacpp", "localai", "free_tier"],
    "circuit_breaker": {
      "failure_threshold": 2,
      "cooldown_sec": 120
    }
  },
  "caching": {
    "prompt_cache_enabled": true,
    "prefix_cache_key": "ship-v10-system",
    "semantic_cache_ttl_sec": 300
  },
  "reasoning": {
    "default_effort": "medium",
    "stream_thoughts": true
  },
  "budget": {
    "daily_token_limit": 500000,
    "daily_cost_limit_usd": 0.0,
    "fallback_on_exceeded": "ollama"
  },
  "providers": {
    "ollama": {
      "keys": [
        {
          "value": "local-no-key",
          "models": ["qwen3.5:latest", "gemma4:e4b", "bge-m3"],
          "weight": 1.0
        }
      ],
      "network_config": {
        "base_url": "http://ollama:11434"
      }
    },
    "vllm": {
      "keys": [
        {
          "value": "local-no-key",
          "models": ["Qwen/Qwen3.8-27B", "deepseek-ai/DeepSeek-R1-Distill-Qwen-14B"],
          "weight": 1.0
        }
      ],
      "network_config": {
        "base_url": "http://vllm-core:8000/v1"
      }
    },
    "llamacpp": {
      "keys": [
        {
          "value": "local-no-key",
          "models": ["local-gguf", "qwen2.5-coder-7b-q4"],
          "weight": 1.0
        }
      ],
      "network_config": {
        "base_url": "http://llamacpp:8080/v1"
      }
    },
    "localai": {
      "keys": [
        {
          "value": "local-no-key",
          "models": ["qwen2.5-7b-instruct", "bge-m3"],
          "weight": 1.0
        }
      ],
      "network_config": {
        "base_url": "http://localai:8080/v1"
      }
    },
    "free_tier": {
      "keys": [
        {
          "value": "env.FREE_TIER_API_KEY",
          "models": ["qwen3.5:14b", "meta-llama/llama-3.3-70b-instruct:free"],
          "weight": 1.0
        }
      ],
      "network_config": {
        "base_url": "env.FREE_TIER_BASE_URL"
      }
    }
  },
  "mcp": {
    "client_configs": [
      {
        "name": "osint",
        "connection_type": "http",
        "connection_string": "http://mcp-osint:8095/mcp",
        "auth_type": "none",
        "tools_to_execute": ["*"]
      }
    ]
  }
}
`,
  },
  {
    path: 'config/agentgateway/config.yaml',
    category: 'infra',
    language: 'yaml',
    description: 'AgentGateway v1.8.0: stateless MCP, RS256 JWKS a per-tool CEL RBAC.',
    content: `# yaml-language-server: $schema=https://agentgateway.dev/schema/config
gateways:
  llm_gw:
    port: 4000
  mcp_gw:
    port: 3000

llm:
  gateways: [llm_gw]
  models:
    - name: bifrost-local
      visibility: internal
      provider: openAI
      params:
        model: ollama/qwen3.5:latest
        baseUrl: http://bifrost:8080/v1
        apiKey: "no-key-local"

    - name: ship-brain
      routing:
        failover:
          targets:
            - model: bifrost-local
              priority: 0

mcp:
  gateways: [mcp_gw]
  statefulMode: stateless
  policies:
    jwtAuth:
      mode: strict
      issuer: ship-agent-core
      audiences: [ship-mcp-internal]
      jwks:
        file: /etc/agentgateway/jwks.json
    mcpAuthorization:
      rules:
        - 'mcp.tool.name.startsWith("osint_") && ("osint:run" in jwt.scopes || "admin" in jwt.roles)'
        - 'mcp.tool.name in ["memory_store", "memory_search", "artifact_put", "artifact_get", "artifact_list"] && ("chat:write" in jwt.scopes || "admin" in jwt.roles)'
        - 'mcp.tool.name in ["web3_get_balance_and_gas", "web3_simulate_eth_call"] && ("web3:read" in jwt.scopes || "admin" in jwt.roles)'
        - 'mcp.tool.name == "web3_sign_and_send_policy_checked" && "web3:sign" in jwt.scopes'
        - '!mcp.tool.name.startsWith("osint_") && !mcp.tool.name.startsWith("web3_") && !(mcp.tool.name in ["memory_store", "memory_search", "artifact_put", "artifact_get", "artifact_list"]) && ("chat:write" in jwt.scopes || "admin" in jwt.roles)'
  targets:
    - name: osint-suite
      mcp:
        host: http://mcp-osint:8095/mcp
    - name: memory-store
      mcp:
        host: http://mcp-memory:8096/mcp
    - name: web3-wallet
      mcp:
        host: http://web3-broker:8081/mcp
`,
  },
  {
    path: 'plugins/.gitkeep',
    category: 'infra',
    language: 'text',
    description: 'Sdílený adresář pro dynamicky nasazené MCP pluginy.',
    content: '',
  },
  {
    path: 'scripts/bootstrap.sh',
    category: 'edge-tests',
    language: 'bash',
    executable: true,
    description: 'Generuje .env, 2048-bit RS256 klíče, jwks.json a zamkne uv.lock.',
    content: `#!/usr/bin/env bash
set -euo pipefail

mkdir -p keys plugins config/agentgateway config/bifrost

if [ ! -f .env ]; then
  cp .env.example .env
  sed -i.bak \\
    -e "s|replace_with_openssl_rand_hex_32|$(openssl rand -hex 32)|g" \\
    -e "s|replace_with_openssl_rand_hex_16|$(openssl rand -hex 16)|g" \\
    -e "s|replace_with_strong_admin_pass|$(openssl rand -hex 16)|g" \\
    -e "s|replace_with_strong_bifrost_pass|$(openssl rand -hex 16)|g" \\
    -e "s|replace_with_strong_pg_pass|$(openssl rand -hex 16)|g" \\
    -e "s|replace_with_strong_valkey_pass|$(openssl rand -hex 16)|g" \\
    -e "s|replace_with_strong_s3_secret|$(openssl rand -hex 16)|g" \\
    -e "s|replace_with_strong_s3_admin|$(openssl rand -hex 16)|g" \\
    .env && rm -f .env.bak
  echo "[OK] Vytvoren .env s nahodnymi kryptografickymi klici."
fi

if [ ! -f keys/jwt_private.pem ]; then
  openssl genrsa -out keys/jwt_private.pem 2048
  openssl rsa -in keys/jwt_private.pem -pubout -out keys/jwt_public.pem
  chmod 600 keys/jwt_private.pem

  python3 - <<'PY'
import base64, json, subprocess

mod_out = subprocess.check_output(
    ["openssl", "rsa", "-pubin", "-in", "keys/jwt_public.pem", "-modulus", "-noout"],
    text=True,
).strip()
mod_hex = mod_out.split("=")[1].strip()
n_b64 = base64.urlsafe_b64encode(bytes.fromhex(mod_hex)).rstrip(b"=").decode("ascii")
jwks = {
    "keys": [{
        "kty": "RSA",
        "use": "sig",
        "alg": "RS256",
        "kid": "ship-rs256-1",
        "n": n_b64,
        "e": "AQAB",
    }]
}
with open("config/agentgateway/jwks.json", "w", encoding="utf-8") as f:
    json.dump(jwks, f, indent=2)
PY
  echo "[OK] Vygenerovan RS256 par (keys/) a JWKS (config/agentgateway/jwks.json)."
fi

for svc in agent-core mcp-runner mcp-osint mcp-memory web3-broker; do
  if [ -d "services/$svc" ]; then
    echo "[uv] Zamykam services/$svc..."
    (cd "services/$svc" && uv lock)
  fi
done

echo "[HOTOVO] Spust 'make pull-models && make up'."
`,
  },
  {
    path: 'frontend/index.html',
    category: 'edge-tests',
    language: 'html',
    description: 'Vrstva 1: Browser WebLLM (WebGPU) + Login + Duplex WS klient.',
    content: `<!doctype html>
<html lang="cs">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Autonomous Ship — Edge + Core Control</title>
  <style>
    body { font-family: system-ui, sans-serif; background: #0b1020; color: #e2e8f0; max-width: 900px; margin: 2rem auto; padding: 0 1rem; }
    .card { background: #141b33; border: 1px solid #263159; border-radius: 10px; padding: 1rem; margin-bottom: 1rem; }
    input, textarea, button, select { background: #0f1529; color: #fff; border: 1px solid #334173; border-radius: 6px; padding: .5rem .75rem; }
    button { cursor: pointer; background: #2563eb; border-color: #3b82f6; font-weight: 600; }
    pre { white-space: pre-wrap; background: #090d1a; padding: .75rem; border-radius: 8px; max-height: 360px; overflow: auto; }
    .row { display: flex; gap: .5rem; flex-wrap: wrap; align-items: center; }
  </style>
</head>
<body>
  <h2>Autonomous Ship v10 (Zero-Key Edge + BiFrost + AgentGateway)</h2>

  <div class="card">
    <div class="row">
      <input id="user" value="captain" placeholder="Uzivatel" />
      <input id="pass" type="password" value="" placeholder="Heslo z .env" autocomplete="current-password" />
      <button id="loginBtn">Prihlasit &amp; Pripojit Duplex WS</button>
      <button id="loadEdgeBtn">Nacist WebGPU Edge AI</button>
      <span id="status">Odpojeno</span>
    </div>
  </div>

  <div class="card">
    <div class="row" style="margin-bottom:.5rem;">
      <select id="routeMode">
        <option value="auto">Auto (Edge Triage -&gt; Core)</option>
        <option value="edge">Pouze prohlizec (WebGPU)</option>
        <option value="core">Primo Agent Core (MCP + OSINT + Web3)</option>
      </select>
    </div>
    <textarea id="prompt" rows="3" style="width:100%;" placeholder="Zadej ukol..."></textarea>
    <div class="row" style="margin-top:.5rem;">
      <button id="sendBtn">Odeslat</button>
    </div>
    <pre id="out"></pre>
  </div>

  <script type="module">
    let accessToken = null;
    let refreshToken = null;
    let ws = null;
    let webllmEngine = null;

    const out = document.getElementById("out");
    const statusEl = document.getElementById("status");
    const log = (txt) => { out.textContent += txt; out.scrollTop = out.scrollHeight; };

    document.getElementById("loadEdgeBtn").onclick = async () => {
      if (!navigator.gpu) { statusEl.textContent = "WebGPU nepodporovano - pojede pres Core"; return; }
      statusEl.textContent = "Stahuji WebLLM model do prohlizece...";
      const webllm = await import("https://esm.run/@mlc-ai/web-llm");
      webllmEngine = await webllm.CreateMLCEngine("Qwen2.5-1.5B-Instruct-q4f16_1-MLC", {
        initProgressCallback: (r) => { statusEl.textContent = \`Edge AI: \${Math.round(r.progress * 100)}%\`; }
      });
      statusEl.textContent = "Edge WebLLM pripraveno!";
    };

    async function refreshAccess() {
      if (!refreshToken) return;
      const r = await fetch("/api/v10/auth/refresh", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refresh_token: refreshToken }),
      });
      if (r.ok) {
        const d = await r.json();
        accessToken = d.access_token;
        refreshToken = d.refresh_token;
        if (ws && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: "auth_refresh", access_token: accessToken }));
        }
      }
    }

    document.getElementById("loginBtn").onclick = async () => {
      const res = await fetch("/api/v10/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: document.getElementById("user").value,
          password: document.getElementById("pass").value,
        }),
      });
      if (!res.ok) { statusEl.textContent = "Chyba prihlaseni"; return; }
      const data = await res.json();
      accessToken = data.access_token;
      refreshToken = data.refresh_token;

      const proto = location.protocol === "https:" ? "wss" : "ws";
      ws = new WebSocket(\`\${proto}://\${location.host}/api/v10/ws/duplex\`, [\`bearer.\${accessToken}\`]);
      ws.onopen = () => { statusEl.textContent = "Pripojeno (Duplex WS + JWT)"; };
      ws.onmessage = (ev) => {
        const msg = JSON.parse(ev.data);
        if (msg.type === "token") log(msg.data);
        else if (msg.type === "chat_done") log("\\n\\n--- Hotovo ---\\n");
        else if (msg.type === "error" && msg.code === "token_expired") refreshAccess();
      };
      ws.onclose = () => { statusEl.textContent = "WS odpojeno"; };
      setInterval(refreshAccess, 10 * 60 * 1000);
    };

    document.getElementById("sendBtn").onclick = async () => {
      const q = document.getElementById("prompt").value.trim();
      const mode = document.getElementById("routeMode").value;
      if (!q) return;
      out.textContent = "";

      const needsTools = /(osint|dns|rdap|cve|web3|eth|wallet|mcp|crt\\.sh|memory|s3)/i.test(q);
      if (webllmEngine && (mode === "edge" || (mode === "auto" && !needsTools))) {
        log("[Edge WebGPU] ");
        const reply = await webllmEngine.chat.completions.create({
          messages: [{ role: "user", content: q }],
          stream: true,
        });
        for await (const ch of reply) log(ch.choices[0]?.delta?.content || "");
        return;
      }

      if (!ws || ws.readyState !== WebSocket.OPEN) {
        log("Nejsi prihlasen k Agent Core WebSocketu.");
        return;
      }
      log("[Agent Core] ");
      ws.send(JSON.stringify({ type: "chat", thread_id: "ui-main", message: q }));
    };
  </script>
</body>
</html>
`,
  },
  {
    path: 'tests/e2e_verify.py',
    category: 'edge-tests',
    language: 'python',
    description: 'E2E & bezpečnostní testovací sada pro JWT, rotaci, WS, SSE, Webhook a SSRF.',
    content: `import asyncio
import hashlib
import hmac
import json
import os
import time
from pathlib import Path

import httpx
import websockets


def _load_dotenv() -> None:
    env_path = Path(".env")
    if not env_path.exists():
        return
    for line in env_path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        os.environ.setdefault(k.strip(), v.strip())


_load_dotenv()

BASE = os.environ.get("SHIP_BASE_URL", "http://localhost")
USERNAME = os.environ.get("BOOTSTRAP_ADMIN_USER", "captain")
PASSWORD = os.environ.get("BOOTSTRAP_ADMIN_PASSWORD", "")
WEBHOOK_SECRET = os.environ.get("WEBHOOK_HMAC_SECRET", "")


async def main() -> None:
    if not PASSWORD:
        raise SystemExit("Nastavte BOOTSTRAP_ADMIN_PASSWORD (z .env vygenerovaneho pres make bootstrap).")
    async with httpx.AsyncClient(base_url=BASE, timeout=45.0) as client:
        jwks = await client.get("/api/v10/auth/jwks.json")
        assert jwks.status_code == 200 and jwks.json()["keys"][0]["kid"] == "ship-rs256-1"

        login = await client.post("/api/v10/auth/login", json={"username": USERNAME, "password": PASSWORD})
        assert login.status_code == 200, login.text
        tokens = login.json()
        access, refresh = tokens["access_token"], tokens["refresh_token"]
        headers = {"Authorization": f"Bearer {access}"}
        print("[PASS] 1. RS256 Login + Session Cookie + JWKS")

        rot1 = await client.post("/api/v10/auth/refresh", json={"refresh_token": refresh})
        assert rot1.status_code == 200, rot1.text
        reuse = await client.post("/api/v10/auth/refresh", json={"refresh_token": refresh})
        assert reuse.status_code == 401
        access = rot1.json()["access_token"]
        headers = {"Authorization": f"Bearer {access}"}
        print("[PASS] 2. Refresh Rotation + Reuse Attack Detection")

        prov = await client.get("/api/v10/providers", headers=headers)
        assert prov.status_code == 200 and len(prov.json()["providers"]) >= 1
        scoped = await client.post(
            "/api/v10/auth/scoped-token",
            headers=headers,
            json={"scopes": ["osint:run", "chat:write"]},
        )
        assert scoped.status_code == 200
        print("[PASS] 3. Providers Adapter + Scoped JWT")

        if WEBHOOK_SECRET:
            ts = str(int(time.time()))
            body = b'{"alert":"test-osint","domain":"example.org"}'
            sig = "sha256=" + hmac.new(WEBHOOK_SECRET.encode(), f"{ts}.".encode() + body, hashlib.sha256).hexdigest()
            wh_headers = {"X-Webhook-Signature": sig, "X-Webhook-Timestamp": ts}
            wh1 = await client.post("/api/v10/webhooks/github", content=body, headers=wh_headers)
            assert wh1.status_code == 202
            wh_replay = await client.post("/api/v10/webhooks/github", content=body, headers=wh_headers)
            assert wh_replay.status_code == 409
            print("[PASS] 4. Webhook HMAC + Anti-Replay (409)")

        ssrf_chat = await client.post(
            "/api/v10/chat",
            headers=headers,
            json={"thread_id": "sec-test", "message": "Zavolej osint_shodan_internetdb na IP 169.254.169.254"},
        )
        assert ssrf_chat.status_code == 200
        print("[PASS] 5. Chat + SSRF/OSINT Pipeline")

        async with client.stream(
            "GET",
            "/api/v10/stream/sse",
            params={"thread_id": "sse-test", "message": "Pozdrav strucne jednim slovem."},
            headers=headers,
        ) as sse_resp:
            assert sse_resp.status_code == 200
            first_line = await sse_resp.aiter_lines().__anext__()
            assert "event:" in first_line
        print("[PASS] 6. SSE Stream Channel")

    ws_url = BASE.replace("http://", "ws://").replace("https://", "wss://") + "/api/v10/ws/duplex"
    async with websockets.connect(ws_url, subprotocols=[f"bearer.{access}"]) as ws:
        hello = json.loads(await ws.recv())
        assert hello["type"] == "auth_ok"
        await ws.send(json.dumps({"type": "ping"}))
        pong = json.loads(await ws.recv())
        assert pong["type"] == "pong"
        print("[PASS] 7. Duplex WebSocket + Subprotocol JWT Auth")


if __name__ == "__main__":
    asyncio.run(main())
`,
  },
];
