export type RateBucket = 'auth' | 'webhook' | 'api';

export type EdgeAuthMode =
  | 'none'
  | 'bearer_jwt'
  | 'session_cookie'
  | 'webhook_hmac'
  | 'ws_ticket'
  | 'ws_subprotocol_jwt'
  | 'ws_query_token_blocked';

export interface EdgeRoutePolicy {
  id: string;
  kind: 'public' | 'auth_public' | 'webhook' | 'websocket' | 'sse' | 'protected';
  methods: string[];
  rateBucket: RateBucket;
  requiredRoles?: string[];
  requiredScopes?: string[];
  allowCookieAuth?: boolean;
  match: (pathname: string) => boolean;
}

export interface EdgeSimulationInput {
  method: string;
  rawPath: string;
  authMode: EdgeAuthMode;
  roles: string[];
  scopes: string[];
  hmacValid?: boolean;
  hmacTimestampSkewSec?: number;
  replayDetectedByBackend?: boolean;
  tokenExpired?: boolean;
  edgeOriginSecretConfigured?: boolean;
  clientInjectedHeaders?: string[];
  upstreamHeaders?: string[];
}

export interface EdgeSimulationResult {
  status: number;
  stage: 'method_guard' | 'route_policy' | 'ws_auth' | 'webhook_hmac' | 'jwt_auth' | 'rbac' | 'origin_replay' | 'forward';
  policyId: string | null;
  rateBucket: RateBucket | null;
  allowed: boolean;
  reason: string;
  appliedResponseHeaders: Record<string, string>;
  strippedRequestHeaders: string[];
  strippedResponseHeaders: string[];
  backendIndependentCheck: string;
}

export const EDGE_SECURITY_HEADERS: Record<string, string> = {
  'Strict-Transport-Security': 'max-age=63072000; includeSubDomains; preload',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Cross-Origin-Resource-Policy': 'same-site',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
};

export const EDGE_SSE_HEADERS: Record<string, string> = {
  'Cache-Control': 'no-cache, no-transform',
  'X-Accel-Buffering': 'no',
};

export const EDGE_STRIPPED_REQUEST_HEADERS = [
  'X-User-Id',
  'X-User-Roles',
  'X-User-Scopes',
  'X-User-Email',
  'X-Auth-Verified',
  'X-Edge-Origin-Secret',
];

export const EDGE_STRIPPED_RESPONSE_HEADERS = ['Server', 'X-Powered-By', 'Via', 'X-AspNet-Version'];

export const EDGE_ROUTE_POLICIES: readonly EdgeRoutePolicy[] = [
  {
    id: 'health',
    kind: 'public',
    methods: ['GET', 'HEAD'],
    match: (p) => p === '/health' || p === '/api/health',
    rateBucket: 'api',
  },
  {
    id: 'auth-public',
    kind: 'auth_public',
    methods: ['GET', 'POST'],
    match: (p) =>
      p === '/api/v10/auth/status' ||
      p === '/api/v10/auth/jwks.json' ||
      p === '/api/v10/auth/bootstrap' ||
      p === '/api/v10/auth/login' ||
      p === '/api/v10/auth/firebase-login' ||
      p === '/api/v10/auth/refresh' ||
      p === '/api/v10/auth/logout' ||
      p === '/api/v10/auth/verify',
    rateBucket: 'auth',
  },
  {
    id: 'webhooks',
    kind: 'webhook',
    methods: ['POST'],
    match: (p) => p.startsWith('/api/v10/webhooks/'),
    rateBucket: 'webhook',
  },
  {
    id: 'websocket',
    kind: 'websocket',
    methods: ['GET'],
    match: (p) => p === '/api/v10/ws' || p === '/api/v10/ws/duplex',
    rateBucket: 'api',
  },
  {
    id: 'sse-stream',
    kind: 'sse',
    methods: ['GET', 'POST'],
    match: (p) => p === '/api/v10/stream/sse' || p === '/api/v10/agents/run/stream',
    rateBucket: 'api',
    requiredScopes: ['chat:write'],
    allowCookieAuth: true,
  },
  {
    id: 'admin-key-rotate',
    kind: 'protected',
    methods: ['POST'],
    match: (p) => p === '/api/v10/auth/keys/rotate' || p === '/api/v10/auth/maintenance/prune',
    rateBucket: 'auth',
    requiredRoles: ['admin'],
  },
  {
    id: 'admin-audit',
    kind: 'protected',
    methods: ['GET'],
    match: (p) => p === '/api/v10/audit' || p.startsWith('/api/v10/watchdog/'),
    rateBucket: 'api',
    requiredRoles: ['admin'],
  },
  {
    id: 'admin-watchdog-post',
    kind: 'protected',
    methods: ['POST'],
    match: (p) => p.startsWith('/api/v10/watchdog/'),
    rateBucket: 'auth',
    requiredRoles: ['admin'],
  },
  {
    id: 'mcp-read',
    kind: 'protected',
    methods: ['GET'],
    match: (p) => p === '/api/v10/mcp/tools',
    rateBucket: 'api',
    requiredScopes: ['chat:read'],
    allowCookieAuth: true,
  },
  {
    id: 'mcp-call',
    kind: 'protected',
    methods: ['POST'],
    match: (p) => p === '/api/v10/mcp/call',
    rateBucket: 'api',
    requiredScopes: ['chat:write'],
    allowCookieAuth: true,
  },
  {
    id: 'api-v10-default',
    kind: 'protected',
    methods: ['GET', 'POST', 'PUT', 'DELETE'],
    match: (p) => p.startsWith('/api/v10/'),
    rateBucket: 'api',
    allowCookieAuth: true,
  },
];

export const DEFAULT_RATE_LIMITS: Record<RateBucket, { limit: number; windowSec: number }> = {
  auth: { limit: 20, windowSec: 60 },
  webhook: { limit: 60, windowSec: 60 },
  api: { limit: 120, windowSec: 60 },
};

export function matchEdgePolicy(rawPath: string): { pathname: string; query: URLSearchParams; policy: EdgeRoutePolicy | null } {
  const [pathPart, queryPart = ''] = rawPath.split('?');
  const pathname = (pathPart || '/').replace(/\/+$/, '') || '/';
  const query = new URLSearchParams(queryPart);
  const policy = EDGE_ROUTE_POLICIES.find((p) => p.match(pathname)) ?? null;
  return { pathname, query, policy };
}

function authorizeClaims(
  roles: string[],
  scopes: string[],
  policy: EdgeRoutePolicy
): { allowed: boolean; reason?: string } {
  if (roles.includes('admin')) return { allowed: true };
  if (policy.requiredRoles && policy.requiredRoles.length > 0) {
    const hasRole = policy.requiredRoles.some((r) => roles.includes(r));
    if (!hasRole) {
      return { allowed: false, reason: `Chybí role: ${policy.requiredRoles.join(', ')}` };
    }
  }
  if (policy.requiredScopes && policy.requiredScopes.length > 0) {
    const missing = policy.requiredScopes.filter((s) => !scopes.includes(s));
    if (missing.length > 0) {
      return { allowed: false, reason: `Chybí scope: ${missing.join(', ')}` };
    }
  }
  return { allowed: true };
}

export function simulateEdgeRequest(input: EdgeSimulationInput): EdgeSimulationResult {
  const method = input.method.toUpperCase();
  const strippedReq = (input.clientInjectedHeaders ?? []).filter((h) =>
    EDGE_STRIPPED_REQUEST_HEADERS.some((s) => s.toLowerCase() === h.toLowerCase())
  );
  const strippedResp = (input.upstreamHeaders ?? []).filter((h) =>
    EDGE_STRIPPED_RESPONSE_HEADERS.some((s) => s.toLowerCase() === h.toLowerCase())
  );
  const originSuffix = input.edgeOriginSecretConfigured
    ? ' + X-Edge-Origin-Secret ověřeno'
    : '';

  if (!['GET', 'HEAD', 'POST', 'PUT', 'DELETE', 'OPTIONS'].includes(method)) {
    return {
      status: 405,
      stage: 'method_guard',
      policyId: null,
      rateBucket: null,
      allowed: false,
      reason: `HTTP metoda ${method} není povolena.`,
      appliedResponseHeaders: { ...EDGE_SECURITY_HEADERS },
      strippedRequestHeaders: strippedReq,
      strippedResponseHeaders: strippedResp,
      backendIndependentCheck: 'Požadavek zastaven na edge bráně.',
    };
  }

  const { query, policy } = matchEdgePolicy(input.rawPath);
  if (!policy) {
    return {
      status: 404,
      stage: 'route_policy',
      policyId: null,
      rateBucket: null,
      allowed: false,
      reason: 'Neznámá cesta zablokována (fail-closed policy).',
      appliedResponseHeaders: { ...EDGE_SECURITY_HEADERS },
      strippedRequestHeaders: strippedReq,
      strippedResponseHeaders: strippedResp,
      backendIndependentCheck: 'FastAPI nezatěžováno (fail-closed).',
    };
  }

  if (method !== 'OPTIONS' && !policy.methods.includes(method)) {
    return {
      status: 405,
      stage: 'method_guard',
      policyId: policy.id,
      rateBucket: policy.rateBucket,
      allowed: false,
      reason: `Metoda ${method} není pro politiku ${policy.id} povolena.`,
      appliedResponseHeaders: { ...EDGE_SECURITY_HEADERS },
      strippedRequestHeaders: strippedReq,
      strippedResponseHeaders: strippedResp,
      backendIndependentCheck: 'Zastaveno na edge před proxy.',
    };
  }

  if (policy.kind === 'public' || policy.kind === 'auth_public') {
    return {
      status: 200,
      stage: 'forward',
      policyId: policy.id,
      rateBucket: policy.rateBucket,
      allowed: true,
      reason: 'Veřejná nebo auth bootstrap cesta přeposlána na origin.',
      appliedResponseHeaders: { ...EDGE_SECURITY_HEADERS },
      strippedRequestHeaders: strippedReq,
      strippedResponseHeaders: strippedResp,
      backendIndependentCheck: `Backend aplikuje vlastní login/lockout/Argon2id/JWKS logiku${originSuffix}.`,
    };
  }

  if (policy.kind === 'webhook') {
    const skew = Math.abs(input.hmacTimestampSkewSec ?? 0);
    if (input.authMode !== 'webhook_hmac') {
      return {
        status: 401,
        stage: 'webhook_hmac',
        policyId: policy.id,
        rateBucket: policy.rateBucket,
        allowed: false,
        reason: 'Chybí X-Webhook-Signature nebo X-Webhook-Timestamp.',
        appliedResponseHeaders: { ...EDGE_SECURITY_HEADERS },
        strippedRequestHeaders: strippedReq,
        strippedResponseHeaders: strippedResp,
        backendIndependentCheck: 'Zastaveno na edge před originem.',
      };
    }
    if (skew > 300) {
      return {
        status: 401,
        stage: 'webhook_hmac',
        policyId: policy.id,
        rateBucket: policy.rateBucket,
        allowed: false,
        reason: `Timestamp mimo okno ±300 s (odchylka ${skew} s).`,
        appliedResponseHeaders: { ...EDGE_SECURITY_HEADERS },
        strippedRequestHeaders: strippedReq,
        strippedResponseHeaders: strippedResp,
        backendIndependentCheck: 'Zastaveno na edge (replay/stale ochrana).',
      };
    }
    if (input.hmacValid === false) {
      return {
        status: 401,
        stage: 'webhook_hmac',
        policyId: policy.id,
        rateBucket: policy.rateBucket,
        allowed: false,
        reason: 'Neplatný HMAC-SHA256 podpis webhooku.',
        appliedResponseHeaders: { ...EDGE_SECURITY_HEADERS },
        strippedRequestHeaders: strippedReq,
        strippedResponseHeaders: strippedResp,
        backendIndependentCheck: 'Zastaveno na edge.',
      };
    }
    if (input.replayDetectedByBackend) {
      return {
        status: 409,
        stage: 'origin_replay',
        policyId: policy.id,
        rateBucket: policy.rateBucket,
        allowed: false,
        reason: 'Edge HMAC OK, ale FastAPI zamítlo duplicitní nonce (409 Conflict replay).',
        appliedResponseHeaders: { ...EDGE_SECURITY_HEADERS },
        strippedRequestHeaders: strippedReq,
        strippedResponseHeaders: strippedResp,
        backendIndependentCheck: `FastAPI znovu ověřilo HMAC + anti-replay nonce ve Valkey/PostgreSQL${originSuffix}.`,
      };
    }
    return {
      status: 202,
      stage: 'forward',
      policyId: policy.id,
      rateBucket: policy.rateBucket,
      allowed: true,
      reason: 'HMAC-SHA256 podpis a časové okno ověřeny na edge, raw body přeposláno.',
      appliedResponseHeaders: { ...EDGE_SECURITY_HEADERS },
      strippedRequestHeaders: strippedReq,
      strippedResponseHeaders: strippedResp,
      backendIndependentCheck: `FastAPI nezávisle znovu ověří HMAC a uloží anti-replay nonce${originSuffix}.`,
    };
  }

  if (policy.kind === 'websocket') {
    const hasBlockedQueryToken =
      input.authMode === 'ws_query_token_blocked' ||
      query.has('token') ||
      query.has('access_token');
    if (hasBlockedQueryToken) {
      return {
        status: 401,
        stage: 'ws_auth',
        policyId: policy.id,
        rateBucket: policy.rateBucket,
        allowed: false,
        reason: 'Trvalé JWT v query parametru (?token= / ?access_token=) je zakázáno.',
        appliedResponseHeaders: { ...EDGE_SECURITY_HEADERS },
        strippedRequestHeaders: strippedReq,
        strippedResponseHeaders: strippedResp,
        backendIndependentCheck: 'Blokováno na edge i na backendu.',
      };
    }
    if (input.authMode === 'ws_ticket' || (query.has('ticket') && query.get('ticket'))) {
      return {
        status: 101,
        stage: 'forward',
        policyId: policy.id,
        rateBucket: policy.rateBucket,
        allowed: true,
        reason: 'WebSocket upgrade povolen pomocí jednorázového ?ticket= (GETDEL na originu).',
        appliedResponseHeaders: { ...EDGE_SECURITY_HEADERS },
        strippedRequestHeaders: strippedReq,
        strippedResponseHeaders: strippedResp,
        backendIndependentCheck: `Origin atomicky spotřebuje ticket (30 s TTL) a ověří scopes${originSuffix}.`,
      };
    }
    if (input.authMode === 'ws_subprotocol_jwt') {
      if (input.tokenExpired) {
        return {
          status: 401,
          stage: 'ws_auth',
          policyId: policy.id,
          rateBucket: policy.rateBucket,
          allowed: false,
          reason: 'RS256 JWT v Sec-WebSocket-Protocol vypršel.',
          appliedResponseHeaders: { ...EDGE_SECURITY_HEADERS },
          strippedRequestHeaders: strippedReq,
          strippedResponseHeaders: strippedResp,
          backendIndependentCheck: 'Zastaveno na edge.',
        };
      }
      return {
        status: 101,
        stage: 'forward',
        policyId: policy.id,
        rateBucket: policy.rateBucket,
        allowed: true,
        reason: 'WebSocket upgrade povolen pomocí Sec-WebSocket-Protocol: bearer.<jwt>.',
        appliedResponseHeaders: { ...EDGE_SECURITY_HEADERS },
        strippedRequestHeaders: strippedReq,
        strippedResponseHeaders: strippedResp,
        backendIndependentCheck: `Origin nezávisle ověří RS256 JWKS, exp a scopes${originSuffix}.`,
      };
    }
    return {
      status: 401,
      stage: 'ws_auth',
      policyId: policy.id,
      rateBucket: policy.rateBucket,
      allowed: false,
      reason: 'Chybí ?ticket= nebo Sec-WebSocket-Protocol: bearer.<jwt>.',
      appliedResponseHeaders: { ...EDGE_SECURITY_HEADERS },
      strippedRequestHeaders: strippedReq,
      strippedResponseHeaders: strippedResp,
      backendIndependentCheck: 'Zastaveno na edge.',
    };
  }

  // Protected & SSE routes
  if (input.authMode === 'none' || input.authMode === 'webhook_hmac' || input.authMode === 'ws_ticket' || input.authMode === 'ws_query_token_blocked') {
    return {
      status: 401,
      stage: 'jwt_auth',
      policyId: policy.id,
      rateBucket: policy.rateBucket,
      allowed: false,
      reason: 'Chybí Authorization: Bearer <RS256 JWT> nebo povolená Session cookie.',
      appliedResponseHeaders: { ...EDGE_SECURITY_HEADERS },
      strippedRequestHeaders: strippedReq,
      strippedResponseHeaders: strippedResp,
      backendIndependentCheck: 'Zastaveno na edge.',
    };
  }

  if (input.authMode === 'session_cookie' && !policy.allowCookieAuth) {
    return {
      status: 401,
      stage: 'jwt_auth',
      policyId: policy.id,
      rateBucket: policy.rateBucket,
      allowed: false,
      reason: 'Tento citlivý endpoint vyžaduje explicitní Bearer RS256 JWT.',
      appliedResponseHeaders: { ...EDGE_SECURITY_HEADERS },
      strippedRequestHeaders: strippedReq,
      strippedResponseHeaders: strippedResp,
      backendIndependentCheck: 'Zastaveno na edge.',
    };
  }

  if (input.authMode === 'bearer_jwt' || input.authMode === 'ws_subprotocol_jwt') {
    if (input.tokenExpired) {
      return {
        status: 401,
        stage: 'jwt_auth',
        policyId: policy.id,
        rateBucket: policy.rateBucket,
        allowed: false,
        reason: 'RS256 JWT expiroval (ověření exp na edge).',
        appliedResponseHeaders: { ...EDGE_SECURITY_HEADERS },
        strippedRequestHeaders: strippedReq,
        strippedResponseHeaders: strippedResp,
        backendIndependentCheck: 'Zastaveno na edge.',
      };
    }
    const authz = authorizeClaims(input.roles, input.scopes, policy);
    if (!authz.allowed) {
      return {
        status: 403,
        stage: 'rbac',
        policyId: policy.id,
        rateBucket: policy.rateBucket,
        allowed: false,
        reason: authz.reason || 'Nedostatečná oprávnění.',
        appliedResponseHeaders: { ...EDGE_SECURITY_HEADERS },
        strippedRequestHeaders: strippedReq,
        strippedResponseHeaders: strippedResp,
        backendIndependentCheck: 'Zastaveno na edge (RBAC/scopes).',
      };
    }
  }

  const headers: Record<string, string> =
    policy.kind === 'sse'
      ? { ...EDGE_SECURITY_HEADERS, ...EDGE_SSE_HEADERS }
      : { ...EDGE_SECURITY_HEADERS };

  return {
    status: 200,
    stage: 'forward',
    policyId: policy.id,
    rateBucket: policy.rateBucket,
    allowed: true,
    reason:
      policy.kind === 'sse'
        ? 'SSE stream přeposlán bez bufferování (no-cache, no-transform).'
        : input.authMode === 'session_cookie'
          ? 'Session cookie přeposlána k nezávislému ověření v FastAPI.'
          : 'RS256 JWT a RBAC/scopes ověřeny na edge, požadavek přeposlán.',
    appliedResponseHeaders: headers,
    strippedRequestHeaders: strippedReq,
    strippedResponseHeaders: strippedResp,
    backendIndependentCheck: `FastAPI nezávisle znovu ověří ${
      input.authMode === 'session_cookie' ? 'session cookie + CSRF' : 'RS256 JWT + RBAC'
    }${originSuffix}.`,
  };
}

export interface SlidingWindowState {
  hits: Record<RateBucket, number[]>;
}

export function createSlidingWindowState(): SlidingWindowState {
  return { hits: { auth: [], webhook: [], api: [] } };
}

export function consumeSlidingWindow(
  state: SlidingWindowState,
  bucket: RateBucket,
  nowMs: number,
  overrideLimit?: number,
  overrideWindowSec?: number
): { allowed: boolean; limit: number; remaining: number; resetSec: number; retryAfterSec: number; nextState: SlidingWindowState } {
  const cfg = DEFAULT_RATE_LIMITS[bucket];
  const limit = overrideLimit ?? cfg.limit;
  const windowMs = (overrideWindowSec ?? cfg.windowSec) * 1000;
  const cutoff = nowMs - windowMs;
  const recent = state.hits[bucket].filter((ts) => ts > cutoff);

  if (recent.length >= limit) {
    const oldest = recent[0];
    const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - nowMs) / 1000));
    return {
      allowed: false,
      limit,
      remaining: 0,
      resetSec: retryAfterSec,
      retryAfterSec,
      nextState: { hits: { ...state.hits, [bucket]: recent } },
    };
  }

  const updated = [...recent, nowMs];
  const resetSec = Math.max(1, Math.ceil((updated[0] + windowMs - nowMs) / 1000));
  return {
    allowed: true,
    limit,
    remaining: Math.max(0, limit - updated.length),
    resetSec,
    retryAfterSec: 0,
    nextState: { hits: { ...state.hits, [bucket]: updated } },
  };
}

export async function signWebhookHmacHex(
  secret: string,
  timestampSec: number,
  rawBody: string
): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(`${timestampSec}.${rawBody}`));
  return (
    'sha256=' +
    Array.from(new Uint8Array(sig))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
  );
}

export async function verifyWebhookHmacEdge(
  secret: string,
  timestampSec: number,
  rawBody: string,
  signatureHeader: string,
  nowSec = Math.floor(Date.now() / 1000),
  maxSkewSec = 300
): Promise<{ valid: boolean; reason: string; skewSec: number }> {
  const skewSec = Math.abs(nowSec - timestampSec);
  if (!Number.isFinite(timestampSec) || skewSec > maxSkewSec) {
    return { valid: false, reason: `Timestamp mimo okno ±${maxSkewSec} s (${skewSec} s).`, skewSec };
  }
  const expected = await signWebhookHmacHex(secret, timestampSec, rawBody);
  if (expected.length !== signatureHeader.length) {
    return { valid: false, reason: 'Neplatný formát nebo délka HMAC podpisu.', skewSec };
  }
  let diff = 0;
  for (let i = 0; i < expected.length; i++) {
    diff |= expected.charCodeAt(i) ^ signatureHeader.charCodeAt(i);
  }
  return diff === 0
    ? { valid: true, reason: 'HMAC-SHA256 podpis i timestamp jsou platné.', skewSec }
    : { valid: false, reason: 'HMAC-SHA256 podpis nesouhlasí (tělo nebo podpis bylo změněno).', skewSec };
}
