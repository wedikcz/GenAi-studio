import type { ProjectFile } from './types';

export const CLOUDFLARE_WORKER_FILES: ProjectFile[] = [
  {
    path: 'edge/cloudflare-worker/wrangler.toml',
    category: 'edge-tests',
    language: 'toml',
    description: 'Produkční Wrangler konfigurace pro Cloudflare Worker Edge Gateway (RS256 JWKS, Rate Limit bindings, SSE, WS, Webhook).',
    content: `name = "pavelai-nexus-edge"
main = "src/index.ts"
compatibility_date = "2025-12-01"
workers_dev = false

# Observability logs (never log Authorization headers, cookies, or secrets)
[observability]
enabled = true

[vars]
# Private backend reachable ONLY via Cloudflare Tunnel / Zero Trust or mTLS public front.
# NEVER hardcode private RFC1918 IPs, localhost in production, or raw credentials here.
# Set real BACKEND_ORIGIN via: npx wrangler secret put BACKEND_ORIGIN
ALLOWED_ORIGINS = "https://app.example.org"
JWT_ISSUER = "pavelai-nexus-v10"
JWT_AUDIENCE = "ship-v10"
JWKS_CACHE_TTL_SEC = "300"
MAX_BODY_BYTES = "2097152"
WEBHOOK_MAX_SKEW_SEC = "300"
# Fallback in-isolate sliding window limits (used in wrangler dev or if bindings omitted)
RL_AUTH_LIMIT = "20"
RL_WEBHOOK_LIMIT = "60"
RL_API_LIMIT = "120"
RL_WINDOW_SEC = "60"

# Production Cloudflare Rate Limiting bindings (uncomment after enabling in dashboard):
# [[unsafe.bindings]]
# name = "AUTH_RL"
# type = "ratelimit"
# namespace_id = "1001"
# simple = { limit = 20, period = 60 }
#
# [[unsafe.bindings]]
# name = "WEBHOOK_RL"
# type = "ratelimit"
# namespace_id = "1002"
# simple = { limit = 60, period = 60 }
#
# [[unsafe.bindings]]
# name = "API_RL"
# type = "ratelimit"
# namespace_id = "1003"
# simple = { limit = 120, period = 60 }

# Required secrets (configure via CLI — NEVER commit values):
# npx wrangler secret put BACKEND_ORIGIN
# npx wrangler secret put WEBHOOK_HMAC_SECRET
# Optional shared edge-to-origin token verified by Caddy/FastAPI:
# npx wrangler secret put EDGE_ORIGIN_SECRET

[env.local.vars]
BACKEND_ORIGIN = "http://127.0.0.1:8080"
ALLOWED_ORIGINS = "http://localhost:3000,http://127.0.0.1:3000"
JWT_ISSUER = "pavelai-nexus-v10"
JWT_AUDIENCE = "ship-v10"
`,
  },
  {
    path: 'edge/cloudflare-worker/package.json',
    category: 'edge-tests',
    language: 'json',
    description: 'Skripty pro lokální vývoj, typecheck a unit testy Cloudflare Worker brány (bez automatického nasazení).',
    content: `{
  "name": "pavelai-nexus-edge",
  "version": "10.0.0",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "wrangler dev --env local --port 8787",
    "typecheck": "tsc --noEmit",
    "test": "node --test tests/gateway.test.mjs",
    "dry-run": "wrangler deploy --dry-run --outdir=.dist"
  },
  "devDependencies": {
    "@cloudflare/workers-types": "^4.20251201.0",
    "typescript": "^5.9.0",
    "wrangler": "^4.0.0"
  }
}
`,
  },
  {
    path: 'edge/cloudflare-worker/tsconfig.json',
    category: 'edge-tests',
    language: 'json',
    description: 'Striktní TypeScript konfigurace pro Cloudflare Workers runtime.',
    content: `{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "lib": ["ES2022", "WebWorker"],
    "types": ["@cloudflare/workers-types"],
    "strict": true,
    "noEmit": true,
    "skipLibCheck": true,
    "isolatedModules": true
  },
  "include": ["src/**/*.ts"]
}
`,
  },
  {
    path: 'edge/cloudflare-worker/src/types.ts',
    category: 'edge-tests',
    language: 'typescript',
    description: 'Datové typy pro Worker prostředí, Rate Limiting bindings, JWKS, JWT claims a route policies.',
    content: `export interface RateLimitBinding {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

export interface Env {
  BACKEND_ORIGIN: string;
  ALLOWED_ORIGINS: string;
  JWT_ISSUER: string;
  JWT_AUDIENCE: string;
  JWKS_CACHE_TTL_SEC?: string;
  MAX_BODY_BYTES?: string;
  WEBHOOK_MAX_SKEW_SEC?: string;
  WEBHOOK_HMAC_SECRET?: string;
  EDGE_ORIGIN_SECRET?: string;
  RL_AUTH_LIMIT?: string;
  RL_WEBHOOK_LIMIT?: string;
  RL_API_LIMIT?: string;
  RL_WINDOW_SEC?: string;
  AUTH_RL?: RateLimitBinding;
  WEBHOOK_RL?: RateLimitBinding;
  API_RL?: RateLimitBinding;
}

export interface JwkKey {
  kty: string;
  kid?: string;
  alg?: string;
  use?: string;
  n: string;
  e: string;
}

export interface VerifiedClaims {
  sub?: string;
  uid?: string;
  roles?: string[];
  scopes?: string[];
  iss?: string;
  aud?: string | string[];
  exp?: number;
  nbf?: number;
  iat?: number;
  jti?: string;
}

export type RouteKind = "public" | "auth_public" | "protected" | "webhook" | "websocket" | "sse";
export type RateBucket = "auth" | "webhook" | "api";

export interface RoutePolicy {
  id: string;
  kind: RouteKind;
  methods: readonly string[];
  match: (path: string) => boolean;
  rateBucket: RateBucket;
  requiredRoles?: readonly string[];
  requiredScopes?: readonly string[];
  allowCookieAuth?: boolean;
}
`,
  },
  {
    path: 'edge/cloudflare-worker/src/security.ts',
    category: 'edge-tests',
    language: 'typescript',
    description: 'Bezpečnostní hlavičky (HSTS, CSP, nosniff, DENY), CORS allowlist, skrývání privátního originu a constant-time porovnání.',
    content: `import type { Env } from "./types";

const STRIPPED_REQUEST_HEADERS = [
  "x-user-id",
  "x-user-sub",
  "x-user-roles",
  "x-user-scopes",
  "x-forwarded-user",
  "x-authenticated",
  "x-edge-verified",
  "x-edge-origin-secret",
];

const STRIPPED_RESPONSE_HEADERS = [
  "server",
  "x-powered-by",
  "via",
  "x-aspnet-version",
  "x-backend-host",
  "x-upstream-addr",
];

export function b64UrlToBytes(input: string): Uint8Array {
  const padded = input
    .replace(/-/g, "+")
    .replace(/_/g, "/")
    .padEnd(Math.ceil(input.length / 4) * 4, "=");
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

export function constantTimeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ba = enc.encode(a);
  const bb = enc.encode(b);
  if (ba.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ba.length; i++) diff |= ba[i] ^ bb[i];
  return diff === 0;
}

export function getAllowedOrigins(env: Env): Set<string> {
  return new Set(
    (env.ALLOWED_ORIGINS || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
  );
}

export function resolveCorsOrigin(request: Request, env: Env): string {
  const origin = request.headers.get("Origin") || "";
  if (!origin) return "";
  return getAllowedOrigins(env).has(origin) ? origin : "";
}

export function applySecurityHeaders(headers: Headers, traceId: string, corsOrigin: string): void {
  headers.set("X-Trace-Id", traceId);
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("X-Frame-Options", "DENY");
  headers.set("Referrer-Policy", "no-referrer");
  headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()");
  headers.set("Strict-Transport-Security", "max-age=63072000; includeSubDomains; preload");
  headers.set("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'; base-uri 'none'");
  headers.set("Cross-Origin-Resource-Policy", "same-site");

  for (const name of STRIPPED_RESPONSE_HEADERS) {
    headers.delete(name);
  }

  if (corsOrigin) {
    headers.set("Access-Control-Allow-Origin", corsOrigin);
    headers.set("Access-Control-Allow-Credentials", "true");
    headers.set("Vary", "Origin");
  } else {
    headers.delete("Access-Control-Allow-Origin");
    headers.delete("Access-Control-Allow-Credentials");
  }
}

export function rewriteUpstreamLocation(headers: Headers, publicOrigin: string, backendOrigin: string): void {
  const loc = headers.get("Location");
  if (!loc) return;
  try {
    const backendUrl = new URL(backendOrigin);
    const locUrl = new URL(loc, backendOrigin);
    if (locUrl.origin === backendUrl.origin) {
      const pubUrl = new URL(publicOrigin);
      locUrl.protocol = pubUrl.protocol;
      locUrl.host = pubUrl.host;
      headers.set("Location", locUrl.toString());
    }
  } catch {
    headers.delete("Location");
  }
}

export function sanitizeForwardedHeaders(request: Request, env: Env, traceId: string): Headers {
  const fwd = new Headers(request.headers);
  for (const name of STRIPPED_REQUEST_HEADERS) {
    fwd.delete(name);
  }
  const clientIp = request.headers.get("CF-Connecting-IP") || "";
  if (clientIp) fwd.set("X-Real-IP", clientIp);
  fwd.set("X-Trace-Id", traceId);
  fwd.set("X-Forwarded-Proto", new URL(request.url).protocol.replace(":", ""));
  fwd.delete("Host");

  // Optional shared edge-to-origin proof secret (never sent by clients)
  if (env.EDGE_ORIGIN_SECRET) {
    fwd.set("X-Edge-Origin-Secret", env.EDGE_ORIGIN_SECRET);
  }
  return fwd;
}

export function jsonError(
  status: number,
  code: string,
  message: string,
  traceId: string,
  corsOrigin = "",
  extraHeaders: Record<string, string> = {}
): Response {
  const headers = new Headers({ "Content-Type": "application/json; charset=utf-8", ...extraHeaders });
  applySecurityHeaders(headers, traceId, corsOrigin);
  return new Response(JSON.stringify({ error: { code, message, trace_id: traceId } }), { status, headers });
}

export function handleCorsPreflight(request: Request, env: Env, traceId: string): Response {
  const corsOrigin = resolveCorsOrigin(request, env);
  const headers = new Headers();
  applySecurityHeaders(headers, traceId, corsOrigin);
  if (corsOrigin) {
    headers.set("Access-Control-Allow-Methods", "GET,POST,PUT,DELETE,OPTIONS");
    headers.set(
      "Access-Control-Allow-Headers",
      "Authorization,Content-Type,X-CSRF-Token,X-Requested-With,X-Trace-Id,X-Webhook-Signature,X-Webhook-Timestamp"
    );
    headers.set("Access-Control-Max-Age", "600");
  }
  return new Response(null, { status: corsOrigin ? 204 : 403, headers });
}

export function validateBackendOrigin(rawOrigin: string | undefined): URL {
  if (!rawOrigin || !rawOrigin.trim()) {
    throw new Error("BACKEND_ORIGIN secret is not configured.");
  }
  const parsed = new URL(rawOrigin.trim());
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error("BACKEND_ORIGIN must use http or https.");
  }
  return parsed;
}
`,
  },
  {
    path: 'edge/cloudflare-worker/src/jwt.ts',
    category: 'edge-tests',
    language: 'typescript',
    description: 'Web Crypto RS256 JWT ověřovací middleware s JWKS cachováním a automatickým refresh při rotaci klíče (kid).',
    content: `import { b64UrlToBytes } from "./security";
import type { Env, JwkKey, VerifiedClaims } from "./types";

interface CachedJwks {
  keys: JwkKey[];
  expiresAtMs: number;
  origin: string;
}

let jwksCache: CachedJwks | null = null;
const importedKeyCache = new Map<string, CryptoKey>();

export function clearJwksCache(): void {
  jwksCache = null;
  importedKeyCache.clear();
}

async function fetchJwks(env: Env, forceRefresh = false): Promise<JwkKey[]> {
  const nowMs = Date.now();
  const ttlSec = Math.max(10, Number(env.JWKS_CACHE_TTL_SEC || "300"));

  if (!forceRefresh && jwksCache && jwksCache.origin === env.BACKEND_ORIGIN && jwksCache.expiresAtMs > nowMs) {
    return jwksCache.keys;
  }

  const jwksUrl = new URL("/api/v10/auth/jwks.json", env.BACKEND_ORIGIN);
  const resp = await fetch(jwksUrl.toString(), {
    method: "GET",
    headers: { Accept: "application/json" },
    cf: { cacheTtl: forceRefresh ? 0 : ttlSec, cacheEverything: !forceRefresh },
  } as RequestInit);

  if (!resp.ok) {
    throw new Error("JWKS endpoint unavailable.");
  }

  const data = (await resp.json()) as { keys?: JwkKey[] };
  const keys = Array.isArray(data?.keys)
    ? data.keys.filter((k) => k && k.kty === "RSA" && typeof k.n === "string" && typeof k.e === "string")
    : [];

  if (keys.length === 0) {
    throw new Error("No valid RSA keys found in JWKS.");
  }

  jwksCache = {
    keys,
    expiresAtMs: nowMs + ttlSec * 1000,
    origin: env.BACKEND_ORIGIN,
  };
  return keys;
}

async function getCryptoKey(jwk: JwkKey): Promise<CryptoKey> {
  const cacheKey = \`\${jwk.kid || "nokid"}:\${jwk.n.slice(0, 24)}\`;
  const existing = importedKeyCache.get(cacheKey);
  if (existing) return existing;

  const key = await crypto.subtle.importKey(
    "jwk",
    { kty: "RSA", n: jwk.n, e: jwk.e, alg: "RS256", ext: true },
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["verify"]
  );
  importedKeyCache.set(cacheKey, key);
  return key;
}

export async function verifyRs256Jwt(
  token: string,
  env: Env,
  nowSec = Math.floor(Date.now() / 1000)
): Promise<VerifiedClaims> {
  const parts = token.trim().split(".");
  if (parts.length !== 3) {
    throw new Error("Malformed JWT.");
  }

  let header: { alg?: string; kid?: string };
  let payload: VerifiedClaims;
  try {
    header = JSON.parse(new TextDecoder().decode(b64UrlToBytes(parts[0]))) as { alg?: string; kid?: string };
    payload = JSON.parse(new TextDecoder().decode(b64UrlToBytes(parts[1]))) as VerifiedClaims;
  } catch {
    throw new Error("Invalid Base64URL JSON in JWT.");
  }

  if (header.alg !== "RS256") {
    throw new Error("Only RS256 algorithm is permitted.");
  }

  if (typeof payload.exp !== "number" || payload.exp <= nowSec) {
    throw new Error("JWT has expired.");
  }
  if (typeof payload.nbf === "number" && payload.nbf > nowSec + 30) {
    throw new Error("JWT is not yet valid.");
  }
  if (payload.iss !== env.JWT_ISSUER) {
    throw new Error("Invalid JWT issuer.");
  }
  const audMatch = Array.isArray(payload.aud)
    ? payload.aud.includes(env.JWT_AUDIENCE)
    : payload.aud === env.JWT_AUDIENCE;
  if (!audMatch) {
    throw new Error("Invalid JWT audience.");
  }

  let keys = await fetchJwks(env, false);
  let candidates = header.kid ? keys.filter((k) => k.kid === header.kid) : keys;

  // Automatic one-shot cache bypass on unknown kid to support seamless zero-downtime key rotation
  if (candidates.length === 0 && header.kid) {
    keys = await fetchJwks(env, true);
    candidates = keys.filter((k) => k.kid === header.kid);
  }
  if (candidates.length === 0) {
    throw new Error("Signing key kid not found in JWKS.");
  }

  const signingInput = new TextEncoder().encode(\`\${parts[0]}.\${parts[1]}\`);
  const signature = b64UrlToBytes(parts[2]);

  for (const jwk of candidates) {
    try {
      const cryptoKey = await getCryptoKey(jwk);
      const valid = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", cryptoKey, signature, signingInput);
      if (valid) return payload;
    } catch {
      // Try next matching key
    }
  }

  throw new Error("Invalid RS256 JWT signature.");
}
`,
  },
  {
    path: 'edge/cloudflare-worker/src/routes.ts',
    category: 'edge-tests',
    language: 'typescript',
    description: 'Fail-closed autorizační matice tras (veřejné, auth, webhook, WS, SSE, RBAC role & scopes, rate limit buckety).',
    content: `import type { RoutePolicy, VerifiedClaims } from "./types";

export const ROUTE_POLICIES: readonly RoutePolicy[] = [
  {
    id: "health",
    kind: "public",
    methods: ["GET", "HEAD"],
    match: (p) => p === "/health" || p === "/api/health",
    rateBucket: "api",
  },
  {
    id: "auth-public",
    kind: "auth_public",
    methods: ["GET", "POST"],
    match: (p) =>
      p === "/api/v10/auth/status" ||
      p === "/api/v10/auth/jwks.json" ||
      p === "/api/v10/auth/bootstrap" ||
      p === "/api/v10/auth/login" ||
      p === "/api/v10/auth/firebase-login" ||
      p === "/api/v10/auth/refresh" ||
      p === "/api/v10/auth/logout" ||
      p === "/api/v10/auth/verify",
    rateBucket: "auth",
  },
  {
    id: "webhooks",
    kind: "webhook",
    methods: ["POST"],
    match: (p) => p.startsWith("/api/v10/webhooks/"),
    rateBucket: "webhook",
  },
  {
    id: "websocket",
    kind: "websocket",
    methods: ["GET"],
    match: (p) => p === "/api/v10/ws" || p === "/api/v10/ws/duplex",
    rateBucket: "api",
  },
  {
    id: "sse-stream",
    kind: "sse",
    methods: ["GET", "POST"],
    match: (p) => p === "/api/v10/stream/sse" || p === "/api/v10/agents/run/stream",
    rateBucket: "api",
    requiredScopes: ["chat:write"],
    allowCookieAuth: true,
  },
  {
    id: "admin-key-rotate",
    kind: "protected",
    methods: ["POST"],
    match: (p) => p === "/api/v10/auth/keys/rotate" || p === "/api/v10/auth/maintenance/prune",
    rateBucket: "auth",
    requiredRoles: ["admin"],
  },
  {
    id: "admin-audit",
    kind: "protected",
    methods: ["GET"],
    match: (p) => p === "/api/v10/audit" || p.startsWith("/api/v10/watchdog/"),
    rateBucket: "api",
    requiredRoles: ["admin"],
  },
  {
    id: "admin-watchdog-post",
    kind: "protected",
    methods: ["POST"],
    match: (p) => p.startsWith("/api/v10/watchdog/"),
    rateBucket: "auth",
    requiredRoles: ["admin"],
  },
  {
    id: "mcp-read",
    kind: "protected",
    methods: ["GET"],
    match: (p) => p === "/api/v10/mcp/tools",
    rateBucket: "api",
    requiredScopes: ["chat:read"],
    allowCookieAuth: true,
  },
  {
    id: "mcp-call",
    kind: "protected",
    methods: ["POST"],
    match: (p) => p === "/api/v10/mcp/call",
    rateBucket: "api",
    requiredScopes: ["chat:write"],
    allowCookieAuth: true,
  },
  {
    id: "api-v10-default",
    kind: "protected",
    methods: ["GET", "POST", "PUT", "DELETE"],
    match: (p) => p.startsWith("/api/v10/"),
    rateBucket: "api",
    allowCookieAuth: true,
  },
];

export function matchRoutePolicy(pathname: string): RoutePolicy | null {
  for (const policy of ROUTE_POLICIES) {
    if (policy.match(pathname)) return policy;
  }
  return null;
}

export function authorizeClaims(
  claims: VerifiedClaims,
  policy: RoutePolicy
): { allowed: boolean; reason?: string } {
  const roles = new Set(Array.isArray(claims.roles) ? claims.roles : []);
  const scopes = new Set(Array.isArray(claims.scopes) ? claims.scopes : []);

  if (policy.requiredRoles && policy.requiredRoles.length > 0) {
    const hasRole = policy.requiredRoles.some((r) => roles.has(r));
    if (!hasRole) {
      return { allowed: false, reason: \`Missing required role (\${policy.requiredRoles.join(" or ")}).\` };
    }
  }

  if (policy.requiredScopes && policy.requiredScopes.length > 0 && !roles.has("admin")) {
    const missing = policy.requiredScopes.filter((s) => !scopes.has(s));
    if (missing.length > 0) {
      return { allowed: false, reason: \`Missing required scope(s): \${missing.join(", ")}.\` };
    }
  }

  return { allowed: true };
}
`,
  },
  {
    path: 'edge/cloudflare-worker/src/rateLimit.ts',
    category: 'edge-tests',
    language: 'typescript',
    description: 'Cloudflare Rate Limiting binding adaptér s per-isolate sliding-window fallbackem pro lokální wrangler dev.',
    content: `import type { Env, RateBucket, RateLimitBinding } from "./types";

interface BucketRecord {
  timestamps: number[];
}

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetSec: number;
  mode: "cf-binding" | "in-memory-fallback";
}

const memoryBuckets = new Map<string, BucketRecord>();

function getBucketLimit(env: Env, bucket: RateBucket): { limit: number; windowSec: number; binding?: RateLimitBinding } {
  const windowSec = Math.max(10, Number(env.RL_WINDOW_SEC || "60"));
  if (bucket === "auth") {
    return { limit: Math.max(1, Number(env.RL_AUTH_LIMIT || "20")), windowSec, binding: env.AUTH_RL };
  }
  if (bucket === "webhook") {
    return { limit: Math.max(1, Number(env.RL_WEBHOOK_LIMIT || "60")), windowSec, binding: env.WEBHOOK_RL };
  }
  return { limit: Math.max(1, Number(env.RL_API_LIMIT || "120")), windowSec, binding: env.API_RL };
}

export async function enforceRateLimit(
  env: Env,
  bucket: RateBucket,
  clientKey: string,
  nowMs = Date.now()
): Promise<RateLimitResult> {
  const { limit, windowSec, binding } = getBucketLimit(env, bucket);
  const key = \`\${bucket}:\${clientKey || "unknown"}\`;

  // Prefer native Cloudflare Rate Limiting binding when configured in production
  if (binding) {
    const outcome = await binding.limit({ key });
    return {
      allowed: outcome.success,
      limit,
      remaining: outcome.success ? Math.max(0, limit - 1) : 0,
      resetSec: windowSec,
      mode: "cf-binding",
    };
  }

  // Sliding-window in-isolate fallback (wrangler dev / unit tests)
  const cutoff = nowMs - windowSec * 1000;
  const record = memoryBuckets.get(key) ?? { timestamps: [] };
  const active = record.timestamps.filter((ts) => ts > cutoff);

  if (active.length >= limit) {
    memoryBuckets.set(key, { timestamps: active });
    const oldest = active[0] ?? nowMs;
    const resetSec = Math.max(1, Math.ceil((oldest + windowSec * 1000 - nowMs) / 1000));
    return { allowed: false, limit, remaining: 0, resetSec, mode: "in-memory-fallback" };
  }

  active.push(nowMs);
  memoryBuckets.set(key, { timestamps: active });

  // Simple bounded cleanup to prevent unbounded growth in long-lived isolates
  if (memoryBuckets.size > 5000) {
    const firstKey = memoryBuckets.keys().next().value;
    if (firstKey) memoryBuckets.delete(firstKey);
  }

  return {
    allowed: true,
    limit,
    remaining: Math.max(0, limit - active.length),
    resetSec: windowSec,
    mode: "in-memory-fallback",
  };
}

export function resetInMemoryRateLimits(): void {
  memoryBuckets.clear();
}
`,
  },
  {
    path: 'edge/cloudflare-worker/src/webhook.ts',
    category: 'edge-tests',
    language: 'typescript',
    description: 'Edge validace HMAC-SHA256 podpisu webhooků a časového okna (±300 s) před přeposláním do FastAPI anti-replay.',
    content: `import { constantTimeEqual } from "./security";

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function computeHmacSha256Hex(secret: string, timestampSec: number, rawBody: ArrayBuffer): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const prefix = enc.encode(\`\${timestampSec}.\`);
  const bodyBytes = new Uint8Array(rawBody);
  const signed = new Uint8Array(prefix.length + bodyBytes.length);
  signed.set(prefix, 0);
  signed.set(bodyBytes, prefix.length);
  const sig = await crypto.subtle.sign("HMAC", key, signed);
  return \`sha256=\${bytesToHex(new Uint8Array(sig))}\`;
}

export async function verifyWebhookAtEdge(
  secret: string | undefined,
  signatureHeader: string | null,
  timestampHeader: string | null,
  rawBody: ArrayBuffer,
  maxSkewSec = 300,
  nowSec = Math.floor(Date.now() / 1000)
): Promise<{ ok: boolean; status: number; code: string; message: string }> {
  if (!secret || secret.trim().length < 16) {
    return {
      ok: false,
      status: 503,
      code: "webhook_secret_missing",
      message: "Edge webhook verification secret is not configured.",
    };
  }
  if (!signatureHeader || !timestampHeader) {
    return {
      ok: false,
      status: 401,
      code: "missing_webhook_signature",
      message: "Missing X-Webhook-Signature or X-Webhook-Timestamp header.",
    };
  }

  const ts = Number(timestampHeader.trim());
  if (!Number.isFinite(ts) || !Number.isInteger(ts)) {
    return {
      ok: false,
      status: 401,
      code: "invalid_webhook_timestamp",
      message: "Invalid X-Webhook-Timestamp header.",
    };
  }
  if (Math.abs(nowSec - ts) > maxSkewSec) {
    return {
      ok: false,
      status: 401,
      code: "webhook_timestamp_expired",
      message: \`Webhook timestamp outside ±\${maxSkewSec}s tolerance window.\`,
    };
  }

  const expected = await computeHmacSha256Hex(secret.trim(), ts, rawBody);
  if (!constantTimeEqual(expected, signatureHeader.trim().toLowerCase())) {
    return {
      ok: false,
      status: 401,
      code: "invalid_webhook_signature",
      message: "Invalid HMAC-SHA256 webhook signature.",
    };
  }

  // Signature + timestamp valid at edge; FastAPI performs atomic nonce anti-replay (409 Conflict).
  return {
    ok: true,
    status: 200,
    code: "ok",
    message: "Webhook signature validated at edge.",
  };
}
`,
  },
  {
    path: 'edge/cloudflare-worker/src/index.ts',
    category: 'edge-tests',
    language: 'typescript',
    description: 'Hlavní Cloudflare Worker Edge Gateway: RS256/JWKS, RBAC routing, Rate Limit, HMAC Webhook, dual WS auth, SSE streaming a ochrana originu.',
    content: `import { verifyRs256Jwt } from "./jwt";
import { enforceRateLimit } from "./rateLimit";
import { authorizeClaims, matchRoutePolicy } from "./routes";
import {
  applySecurityHeaders,
  handleCorsPreflight,
  jsonError,
  resolveCorsOrigin,
  rewriteUpstreamLocation,
  sanitizeForwardedHeaders,
  validateBackendOrigin,
} from "./security";
import type { Env } from "./types";
import { verifyWebhookAtEdge } from "./webhook";

function extractBearerSubprotocol(header: string | null): string | null {
  if (!header) return null;
  for (const part of header.split(",")) {
    const trimmed = part.trim();
    if (trimmed.startsWith("bearer.") && trimmed.length > 7) {
      return trimmed.slice(7);
    }
  }
  return null;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const traceId = request.headers.get("X-Trace-Id") || crypto.randomUUID();
    const corsOrigin = resolveCorsOrigin(request, env);

    if (request.method === "OPTIONS") {
      return handleCorsPreflight(request, env, traceId);
    }

    let backendUrl: URL;
    try {
      backendUrl = validateBackendOrigin(env.BACKEND_ORIGIN);
    } catch {
      return jsonError(503, "gateway_misconfigured", "Edge gateway origin is not configured.", traceId, corsOrigin);
    }

    const url = new URL(request.url);
    const normalizedPath = url.pathname.replace(/\\/+$/, "") || "/";

    // 1. Fail-closed route table lookup & method check
    const policy = matchRoutePolicy(normalizedPath);
    if (!policy) {
      return jsonError(404, "route_not_found", "Unknown route blocked (fail-closed).", traceId, corsOrigin);
    }
    if (!policy.methods.includes(request.method)) {
      return jsonError(405, "method_not_allowed", "HTTP method is not allowed for this route.", traceId, corsOrigin);
    }

    // 2. Per-IP Rate Limiting (Cloudflare binding + sliding-window fallback)
    const clientIp = request.headers.get("CF-Connecting-IP") || request.headers.get("X-Real-IP") || "local";
    const rl = await enforceRateLimit(env, policy.rateBucket, clientIp);
    const rlHeaders: Record<string, string> = {
      "X-RateLimit-Limit": String(rl.limit),
      "X-RateLimit-Remaining": String(rl.remaining),
      "X-RateLimit-Reset": String(rl.resetSec),
    };
    if (!rl.allowed) {
      return jsonError(
        429,
        "rate_limit_exceeded",
        "Too many requests. Please slow down.",
        traceId,
        corsOrigin,
        { ...rlHeaders, "Retry-After": String(rl.resetSec) }
      );
    }

    // 3. Enforce request body size limit
    const maxBytes = Math.max(1024, Number(env.MAX_BODY_BYTES || "2097152"));
    const contentLength = Number(request.headers.get("Content-Length") || "0");
    if (contentLength > maxBytes) {
      return jsonError(413, "payload_too_large", "Request payload exceeds gateway limit.", traceId, corsOrigin, rlHeaders);
    }

    // 4. Strip untrusted client identity headers before forwarding
    const fwdHeaders = sanitizeForwardedHeaders(request, env, traceId);
    let forwardBody: BodyInit | null | undefined =
      request.method === "GET" || request.method === "HEAD" ? undefined : request.body;

    // 5. Route-specific security middleware
    if (policy.kind === "webhook") {
      const rawBody = await request.arrayBuffer();
      if (rawBody.byteLength > maxBytes) {
        return jsonError(413, "payload_too_large", "Webhook body exceeds gateway limit.", traceId, corsOrigin, rlHeaders);
      }
      const skew = Math.max(30, Number(env.WEBHOOK_MAX_SKEW_SEC || "300"));
      const check = await verifyWebhookAtEdge(
        env.WEBHOOK_HMAC_SECRET,
        request.headers.get("X-Webhook-Signature"),
        request.headers.get("X-Webhook-Timestamp"),
        rawBody,
        skew
      );
      if (!check.ok) {
        return jsonError(check.status, check.code, check.message, traceId, corsOrigin, rlHeaders);
      }
      // Forward untouched raw body so FastAPI independently re-verifies HMAC + atomic replay nonce (409)
      forwardBody = rawBody;
    } else if (policy.kind === "websocket") {
      if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
        return jsonError(426, "upgrade_required", "Expected WebSocket Upgrade request.", traceId, corsOrigin, rlHeaders);
      }
      // Explicitly block permanent JWTs in query parameters (?token= / ?access_token=)
      if (url.searchParams.has("token") || url.searchParams.has("access_token")) {
        return jsonError(
          401,
          "forbidden_query_token",
          "Pass either a one-time ?ticket= or Sec-WebSocket-Protocol: bearer.<jwt>.",
          traceId,
          corsOrigin,
          rlHeaders
        );
      }
      const wsTicket = url.searchParams.get("ticket");
      const subprotoJwt = extractBearerSubprotocol(request.headers.get("Sec-WebSocket-Protocol"));

      if (wsTicket) {
        if (wsTicket.length < 16 || wsTicket.length > 256) {
          return jsonError(401, "invalid_ws_ticket", "Malformed one-time WebSocket ticket.", traceId, corsOrigin, rlHeaders);
        }
        // Backend atomically consumes the single-use ticket (GETDEL / UPDATE ... RETURNING)
      } else if (subprotoJwt) {
        try {
          const claims = await verifyRs256Jwt(subprotoJwt, env);
          const authz = authorizeClaims(claims, policy);
          if (!authz.allowed) {
            return jsonError(403, "forbidden", authz.reason || "Insufficient privileges.", traceId, corsOrigin, rlHeaders);
          }
        } catch (err) {
          return jsonError(
            401,
            "invalid_ws_token",
            err instanceof Error ? err.message : "WebSocket JWT verification failed.",
            traceId,
            corsOrigin,
            rlHeaders
          );
        }
      } else {
        return jsonError(
          401,
          "missing_ws_auth",
          "Missing WebSocket auth (?ticket= or Sec-WebSocket-Protocol: bearer.<jwt>).",
          traceId,
          corsOrigin,
          rlHeaders
        );
      }
    } else if (policy.kind === "protected" || policy.kind === "sse") {
      const authHeader = request.headers.get("Authorization") || "";
      if (authHeader.startsWith("Bearer ")) {
        try {
          const claims = await verifyRs256Jwt(authHeader.slice(7), env);
          const authz = authorizeClaims(claims, policy);
          if (!authz.allowed) {
            return jsonError(403, "forbidden", authz.reason || "Access denied.", traceId, corsOrigin, rlHeaders);
          }
        } catch (err) {
          return jsonError(
            401,
            "invalid_token",
            err instanceof Error ? err.message : "JWT verification failed.",
            traceId,
            corsOrigin,
            rlHeaders
          );
        }
      } else if (!policy.allowCookieAuth || !request.headers.get("Cookie")) {
        return jsonError(401, "missing_auth", "Authentication required.", traceId, corsOrigin, rlHeaders);
      }
      // FastAPI independently verifies Bearer JWT, session cookies, and DB-backed roles/scopes.
    }

    // 6. Proxy request to private backend origin (never leak origin URL or errors to clients)
    const upstreamUrl = new URL(normalizedPath + url.search, backendUrl.origin);
    let upstreamResp: Response;
    try {
      upstreamResp = await fetch(upstreamUrl.toString(), {
        method: request.method,
        headers: fwdHeaders,
        body: forwardBody,
        redirect: "manual",
      });
    } catch {
      return jsonError(502, "upstream_unavailable", "Backend service is temporarily unavailable.", traceId, corsOrigin, rlHeaders);
    }

    // Pass WebSocket 101 Switching Protocols directly through
    if (upstreamResp.status === 101) {
      return upstreamResp;
    }

    const respHeaders = new Headers(upstreamResp.headers);
    applySecurityHeaders(respHeaders, traceId, corsOrigin);
    rewriteUpstreamLocation(respHeaders, url.origin, backendUrl.origin);
    for (const [k, v] of Object.entries(rlHeaders)) {
      respHeaders.set(k, v);
    }

    // Ensure unbuffered streaming for SSE endpoints
    const contentType = respHeaders.get("Content-Type") || "";
    if (policy.kind === "sse" || contentType.includes("text/event-stream")) {
      respHeaders.set("Cache-Control", "no-cache, no-transform");
      respHeaders.set("X-Accel-Buffering", "no");
    }

    return new Response(upstreamResp.body, {
      status: upstreamResp.status,
      statusText: upstreamResp.statusText,
      headers: respHeaders,
    });
  },
};
`,
  },
  {
    path: 'edge/cloudflare-worker/tests/gateway.test.mjs',
    category: 'edge-tests',
    language: 'text',
    description: 'Lokální unit testy pro HMAC podpis webhooku, časové okno a Web Crypto RS256 JWKS ověření (Node 22+).',
    content: `import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { describe, it } from "node:test";

const subtle = webcrypto.subtle;

function b64UrlEncode(buf) {
  return Buffer.from(buf).toString("base64url");
}

async function computeHmacHex(secret, ts, body) {
  const enc = new TextEncoder();
  const key = await subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const msg = enc.encode(\`\${ts}.\${body}\`);
  const mac = await subtle.sign("HMAC", key, msg);
  return "sha256=" + Buffer.from(mac).toString("hex");
}

describe("Cloudflare Worker Gateway Web Crypto primitives", () => {
  it("validates RS256 JWT signature and rejects tampered payloads", async () => {
    const pair = await subtle.generateKey(
      { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
      true,
      ["sign", "verify"]
    );
    const header = b64UrlEncode(JSON.stringify({ alg: "RS256", typ: "JWT", kid: "test-k1" }));
    const payload = b64UrlEncode(JSON.stringify({ sub: "captain", iss: "pavelai-nexus-v10", aud: "ship-v10", exp: Math.floor(Date.now() / 1000) + 300 }));
    const input = new TextEncoder().encode(\`\${header}.\${payload}\`);
    const sig = await subtle.sign("RSASSA-PKCS1-v1_5", pair.privateKey, input);

    assert.equal(await subtle.verify("RSASSA-PKCS1-v1_5", pair.publicKey, sig, input), true);

    const forged = b64UrlEncode(JSON.stringify({ sub: "captain", roles: ["superadmin"], exp: Math.floor(Date.now() / 1000) + 300 }));
    const badInput = new TextEncoder().encode(\`\${header}.\${forged}\`);
    assert.equal(await subtle.verify("RSASSA-PKCS1-v1_5", pair.publicKey, sig, badInput), false);
  });

  it("matches HMAC-SHA256 webhook signature format expected by FastAPI", async () => {
    const secret = "edge-webhook-secret-change-me-1234";
    const ts = Math.floor(Date.now() / 1000);
    const body = '{"alert":"osint","domain":"example.org"}';
    const sig1 = await computeHmacHex(secret, ts, body);
    const sig2 = await computeHmacHex(secret, ts, body);
    const badSig = await computeHmacHex(secret, ts, '{"alert":"tampered"}');

    assert.match(sig1, /^sha256=[0-9a-f]{64}$/);
    assert.equal(sig1, sig2);
    assert.notEqual(sig1, badSig);
  });
});
`,
  },
  {
    path: 'edge/cloudflare-worker/README.md',
    category: 'edge-tests',
    language: 'markdown',
    description: 'Kompletní dokumentace nasazení, zabezpečení originu, lokálního testování a secretů pro Cloudflare Worker bránu.',
    content: `# PAVELAI NEXUS V10 — Cloudflare Worker Edge Gateway

> **Upozornění:** Nenasazujte bez explicitní autorizace vlastníka. Tato konfigurace neobsahuje žádné soukromé adresy, klíče ani tajné tokeny.

## Architektura Zero-Trust (dvouvrstvé ověřování)
\`\`\`
Browser / Webhook / WS klient
          │  HTTPS / WSS
          ▼
Cloudflare Worker (pavelai-nexus-edge)
  • Fail-closed routovací tabulka + method check
  • Rate Limiting (CF binding + sliding-window fallback)
  • CORS allowlist, HSTS, CSP, nosniff, DENY
  • Maže klientské X-User-* / X-Edge-* hlavičky
  • RS256 / JWKS cache + auto-refresh při rotaci kid
  • Dual WS auth (?ticket= OR Sec-WebSocket-Protocol: bearer.<jwt>; blokuje ?token=)
  • Webhook HMAC-SHA256 + ±300 s timestamp check
  • Nebufferovaný SSE stream (no-cache, no-transform)
  • Skrytí originu (maže Server/Via/X-Powered-By, přepisuje Location)
          │  Cloudflare Tunnel (soukromý origin bez veřejné IP)
          ▼
Caddy / FastAPI V10 (nezávisle znovu ověřuje JWT, RBAC, session cookie a replay nonce 409!)
\`\`\`

## Lokální testování (bez nasazení do cloudu)

### 1. Instalace a testy v Node 22+
\`\`\`bash
cd edge/cloudflare-worker
npm install
npm run typecheck
npm test
\`\`\`

### 2. Lokální běh přes Wrangler
\`\`\`bash
# Nastavte lokální secret do .dev.vars (soubor .dev.vars nikdy necommitujte!):
printf "WEBHOOK_HMAC_SECRET=replace_with_32_char_random_hex\\n" > .dev.vars

# Spustí lokální Worker proti běžícímu FastAPI / Node backendu na 127.0.0.1:8080:
npm run dev
\`\`\`

### 3. Ověření bezpečnostních kontrol přes curl
\`\`\`bash
# Fail-closed blokace neznámé cesty -> 404
curl -i http://127.0.0.1:8787/internal/secret

# Chráněná cesta bez auth -> 401
curl -i http://127.0.0.1:8787/api/v10/audit

# Zákaz trvalého JWT v WS URL -> 401
curl -i -H "Upgrade: websocket" "http://127.0.0.1:8787/api/v10/ws?token=abc"

# Test SSE forwarding bez bufferování
curl -N -H "Authorization: Bearer <RS256_JWT>" \\
  -H "Content-Type: application/json" \\
  -d '{"prompt":"test"}' \\
  http://127.0.0.1:8787/api/v10/agents/run/stream
\`\`\`

## Příprava pro nasazení (až po schválení)

1. Vytvořte Cloudflare Tunnel pro privátní origin (backend nemá žádný otevřený veřejný port):
   \`\`\`bash
   cloudflared tunnel create pavelai-nexus-origin
   \`\`\`
2. Nastavte sekrety přes CLI (nikdy do \`wrangler.toml\`):
   \`\`\`bash
   npx wrangler secret put BACKEND_ORIGIN
   npx wrangler secret put WEBHOOK_HMAC_SECRET
   npx wrangler secret put EDGE_ORIGIN_SECRET
   \`\`\`
3. V \`wrangler.toml\` nastavte \`ALLOWED_ORIGINS\` na konkrétní HTTPS doménu, zkontrolujte shodu \`JWT_ISSUER\` (\`ship-agent-core\` pro FastAPI V10 + AgentGateway, nebo \`pavelai-nexus-v10\` pro Express \`/api/v10\`) a odkomentujte produkční \`[[unsafe.bindings]]\` pro Rate Limiting.
4. Ověřte sestavení nasucho:
   \`\`\`bash
   npm run dry-run
   \`\`\`
5. Teprve **po výslovném schválení** spusťte \`npx wrangler deploy\`.
`,
  },
];
