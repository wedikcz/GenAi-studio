import { Check, Copy, ExternalLink, RotateCcw, Shield, ShieldAlert, ShieldCheck, Zap } from 'lucide-react';
import { useMemo, useState } from 'react';
import { CLOUDFLARE_WORKER_FILES } from '../data/filesCloudflareWorker';
import {
  consumeSlidingWindow,
  createSlidingWindowState,
  DEFAULT_RATE_LIMITS,
  signWebhookHmacHex,
  simulateEdgeRequest,
  verifyWebhookHmacEdge,
  type EdgeAuthMode,
  type RateBucket,
} from '../utils/edgeGateway';

interface EdgeGatewayViewProps {
  onOpenFile?: (path: string) => void;
}

interface SimPreset {
  id: string;
  label: string;
  method: string;
  path: string;
  authMode: EdgeAuthMode;
  roles: string[];
  scopes: string[];
  tokenExpired?: boolean;
  hmacValid?: boolean;
  hmacSkew?: number;
  replay?: boolean;
}

const SIM_PRESETS: SimPreset[] = [
  {
    id: 'audit-op',
    label: 'Audit (operator → 403)',
    method: 'GET',
    path: '/api/v10/audit',
    authMode: 'bearer_jwt',
    roles: ['operator'],
    scopes: ['chat:read', 'chat:write'],
  },
  {
    id: 'audit-admin',
    label: 'Audit (admin → 200)',
    method: 'GET',
    path: '/api/v10/audit',
    authMode: 'bearer_jwt',
    roles: ['admin'],
    scopes: ['chat:read', 'chat:write'],
  },
  {
    id: 'unknown',
    label: 'Neznámá cesta (404)',
    method: 'GET',
    path: '/internal/secret',
    authMode: 'bearer_jwt',
    roles: ['admin'],
    scopes: ['chat:read'],
  },
  {
    id: 'ws-token',
    label: 'WS ?token= (401)',
    method: 'GET',
    path: '/api/v10/ws?token=abc',
    authMode: 'ws_query_token_blocked',
    roles: ['operator'],
    scopes: ['chat:read'],
  },
  {
    id: 'ws-ticket',
    label: 'WS ?ticket= (101)',
    method: 'GET',
    path: '/api/v10/ws?ticket=one-time-demo',
    authMode: 'ws_ticket',
    roles: ['operator'],
    scopes: ['chat:read'],
  },
  {
    id: 'ws-proto',
    label: 'WS bearer.<jwt> (101)',
    method: 'GET',
    path: '/api/v10/ws/duplex',
    authMode: 'ws_subprotocol_jwt',
    roles: ['operator'],
    scopes: ['chat:read', 'chat:write'],
  },
  {
    id: 'sse-ok',
    label: 'SSE stream (200)',
    method: 'POST',
    path: '/api/v10/agents/run/stream',
    authMode: 'bearer_jwt',
    roles: ['operator'],
    scopes: ['chat:write'],
  },
  {
    id: 'wh-replay',
    label: 'Webhook replay (409)',
    method: 'POST',
    path: '/api/v10/webhooks/github',
    authMode: 'webhook_hmac',
    roles: [],
    scopes: [],
    hmacValid: true,
    hmacSkew: 8,
    replay: true,
  },
];

const LOCAL_TEST_COMMANDS = `cd edge/cloudflare-worker
npm install
npm run typecheck
npm test

# Lokální secret (nikdy necommitujte .dev.vars):
printf "WEBHOOK_HMAC_SECRET=<nahodny-32-znakovy-hex>\\n" > .dev.vars

# Spuštění lokálního Workeru (bez nasazení do cloudu):
npm run dev

# Rychlá kontrola přes curl:
curl -i http://127.0.0.1:8787/internal/secret
curl -i -H "Upgrade: websocket" "http://127.0.0.1:8787/api/v10/ws?token=abc"
# Nasazení spouštějte až po výslovném schválení: npm run dry-run && npx wrangler deploy`;

function createDemoWebhookSecret(): string {
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
    return Array.from(bytes)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  return 'local-demo-hmac-placeholder';
}

export function EdgeGatewayView({ onOpenFile }: EdgeGatewayViewProps) {
  // Route simulator state
  const [method, setMethod] = useState('GET');
  const [rawPath, setRawPath] = useState('/api/v10/audit');
  const [authMode, setAuthMode] = useState<EdgeAuthMode>('bearer_jwt');
  const [roles, setRoles] = useState<string[]>(['operator']);
  const [scopes, setScopes] = useState<string[]>(['chat:read', 'chat:write']);
  const [tokenExpired, setTokenExpired] = useState(false);
  const [hmacValid, setHmacValid] = useState(true);
  const [hmacSkewSec, setHmacSkewSec] = useState(8);
  const [replayDetected, setReplayDetected] = useState(false);
  const [originSecretEnabled, setOriginSecretEnabled] = useState(true);

  // Rate limiter tester state
  const [rlBucket, setRlBucket] = useState<RateBucket>('auth');
  const [rlDemoLimit, setRlDemoLimit] = useState(5);
  const [rlState, setRlState] = useState(() => createSlidingWindowState());
  const [rlLog, setRlLog] = useState<
    Array<{ id: number; status: number; remaining: number; retryAfterSec: number; bucket: RateBucket }>
  >([]);
  const [rlSeq, setRlSeq] = useState(1);

  // HMAC webhook tester state
  const [whSecret, setWhSecret] = useState(() => createDemoWebhookSecret());
  const [whBody, setWhBody] = useState('{"event":"deploy","env":"staging"}');
  const [whTimestamp, setWhTimestamp] = useState(() => Math.floor(Date.now() / 1000));
  const [whSignature, setWhSignature] = useState('');
  const [whResult, setWhResult] = useState<{ valid: boolean; reason: string; skewSec: number } | null>(null);
  const [copiedCmds, setCopiedCmds] = useState(false);

  const simResult = useMemo(
    () =>
      simulateEdgeRequest({
        method,
        rawPath,
        authMode,
        roles,
        scopes,
        tokenExpired,
        hmacValid,
        hmacTimestampSkewSec: hmacSkewSec,
        replayDetectedByBackend: replayDetected,
        edgeOriginSecretConfigured: originSecretEnabled,
        clientInjectedHeaders: ['X-User-Id', 'X-User-Roles', 'X-Edge-Origin-Secret'],
        upstreamHeaders: ['Server', 'X-Powered-By', 'Via'],
      }),
    [method, rawPath, authMode, roles, scopes, tokenExpired, hmacValid, hmacSkewSec, replayDetected, originSecretEnabled]
  );

  const applyPreset = (p: SimPreset) => {
    setMethod(p.method);
    setRawPath(p.path);
    setAuthMode(p.authMode);
    setRoles(p.roles);
    setScopes(p.scopes);
    setTokenExpired(Boolean(p.tokenExpired));
    setHmacValid(p.hmacValid ?? true);
    setHmacSkewSec(p.hmacSkew ?? 8);
    setReplayDetected(Boolean(p.replay));
  };

  const toggleItem = (list: string[], value: string, setter: (next: string[]) => void) => {
    setter(list.includes(value) ? list.filter((x) => x !== value) : [...list, value]);
  };

  const fireRateLimit = (count: number) => {
    let next = rlState;
    let seq = rlSeq;
    const entries: typeof rlLog = [];
    const now = Date.now();
    for (let i = 0; i < count; i++) {
      const check = consumeSlidingWindow(next, rlBucket, now + i * 5, rlDemoLimit, 20);
      next = check.nextState;
      entries.push({
        id: seq++,
        status: check.allowed ? 200 : 429,
        remaining: check.remaining,
        retryAfterSec: check.retryAfterSec,
        bucket: rlBucket,
      });
    }
    setRlState(next);
    setRlSeq(seq);
    setRlLog((prev) => [...entries.reverse(), ...prev].slice(0, 12));
  };

  const handleSignWebhook = async (tsOverride?: number) => {
    const ts = tsOverride ?? Math.floor(Date.now() / 1000);
    setWhTimestamp(ts);
    const sig = await signWebhookHmacHex(whSecret, ts, whBody);
    setWhSignature(sig);
    setWhResult(null);
  };

  const handleVerifyWebhook = async () => {
    const check = await verifyWebhookHmacEdge(whSecret, whTimestamp, whBody, whSignature);
    setWhResult(check);
  };

  const handleCopyCommands = async () => {
    try {
      await navigator.clipboard.writeText(LOCAL_TEST_COMMANDS);
      setCopiedCmds(true);
      window.setTimeout(() => setCopiedCmds(false), 1800);
    } catch {
      // Clipboard blocked
    }
  };

  const statusTone =
    simResult.status === 101 || (simResult.status >= 200 && simResult.status < 300)
      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
      : simResult.status === 409
        ? 'bg-amber-50 border-amber-200 text-amber-900'
        : 'bg-rose-50 border-rose-200 text-rose-900';

  return (
    <div className="space-y-5 min-w-0 max-w-full">
      {/* Header banner */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-lg sm:text-xl font-bold tracking-tight text-slate-900">
              Cloudflare Worker Edge Gateway Lab
            </h1>
            <span className="inline-flex items-center px-2 py-0.5 text-[10px] font-semibold bg-amber-50 text-amber-900 border border-amber-200 rounded">
              Nenasazeno · lokální simulace &amp; ZIP
            </span>
          </div>
          <p className="text-xs text-slate-600 mt-1">
            Modulární edge brána ({CLOUDFLARE_WORKER_FILES.length} souborů v <code className="font-mono text-[11px] bg-slate-100 px-1 rounded">edge/cloudflare-worker/</code>):
            RS256/JWKS s auto-refresh při rotaci <code className="font-mono text-[11px]">kid</code>, rate limiting, duální WS auth,
            HMAC-SHA256 webhooky a skrytí privátního originu. FastAPI vždy nezávisle znovu ověřuje auth, RBAC i replay nonce.
          </p>
        </div>
      </div>

      {/* 1. Interactive route & RBAC simulator */}
      <section className="bg-white border border-slate-200 rounded-lg p-4 space-y-3 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Shield className="w-4 h-4 text-blue-700 shrink-0" />
            <h2 className="text-sm font-semibold text-slate-900">
              Simulátor tras, JWT/RBAC, WebSocket a hlaviček
            </h2>
          </div>
          <span className="text-[11px] font-mono text-slate-500">fail-closed policy engine</span>
        </div>

        {/* Presets */}
        <div className="flex flex-wrap gap-1.5">
          {SIM_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => applyPreset(p)}
              className="px-2 py-1 text-[11px] font-medium bg-slate-50 hover:bg-blue-50 text-slate-700 hover:text-blue-800 border border-slate-200 rounded transition-colors"
            >
              {p.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start pt-1">
          {/* Request builder */}
          <div className="lg:col-span-6 space-y-3 min-w-0">
            <div className="flex gap-2 min-w-0">
              <select
                aria-label="HTTP metoda"
                value={method}
                onChange={(e) => setMethod(e.target.value)}
                className="w-24 shrink-0 px-2 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                {['GET', 'POST', 'PUT', 'DELETE', 'PATCH'].map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
              <input
                aria-label="Cesta požadavku"
                type="text"
                value={rawPath}
                onChange={(e) => setRawPath(e.target.value)}
                className="flex-1 min-w-0 max-w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div className="min-w-0">
              <label htmlFor="edge-auth-mode" className="block text-[11px] font-medium text-slate-700 mb-1">
                Režim autentizace na edge
              </label>
              <select
                id="edge-auth-mode"
                value={authMode}
                onChange={(e) => setAuthMode(e.target.value as EdgeAuthMode)}
                className="w-full min-w-0 max-w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value="bearer_jwt">Authorization: Bearer &lt;RS256 JWT&gt;</option>
                <option value="session_cookie">Session Cookie (nezávisle ověří FastAPI)</option>
                <option value="ws_ticket">WebSocket ?ticket=&lt;one-time&gt; (povoleno)</option>
                <option value="ws_subprotocol_jwt">Sec-WebSocket-Protocol: bearer.&lt;jwt&gt; (povoleno)</option>
                <option value="ws_query_token_blocked">WebSocket ?token=&lt;jwt&gt; (zakázáno)</option>
                <option value="webhook_hmac">Webhook X-Webhook-Signature + Timestamp</option>
                <option value="none">Bez autentizace</option>
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[11px]">
              <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-md space-y-1.5">
                <div className="font-semibold text-slate-700">Role v JWT</div>
                <div className="flex flex-wrap gap-2">
                  {['operator', 'admin'].map((r) => (
                    <label key={r} className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={roles.includes(r)}
                        onChange={() => toggleItem(roles, r, setRoles)}
                        className="w-3.5 h-3.5 rounded border-slate-300 text-blue-700"
                      />
                      <span className="font-mono">{r}</span>
                    </label>
                  ))}
                </div>
              </div>
              <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-md space-y-1.5">
                <div className="font-semibold text-slate-700">Scopes v JWT</div>
                <div className="flex flex-wrap gap-2">
                  {['chat:read', 'chat:write', 'osint:run'].map((s) => (
                    <label key={s} className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={scopes.includes(s)}
                        onChange={() => toggleItem(scopes, s, setScopes)}
                        className="w-3.5 h-3.5 rounded border-slate-300 text-blue-700"
                      />
                      <span className="font-mono">{s}</span>
                    </label>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-[11px] text-slate-700">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={originSecretEnabled}
                  onChange={(e) => setOriginSecretEnabled(e.target.checked)}
                  className="w-3.5 h-3.5 rounded border-slate-300 text-blue-700"
                />
                <span>EDGE_ORIGIN_SECRET aktivní</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={tokenExpired}
                  onChange={(e) => setTokenExpired(e.target.checked)}
                  className="w-3.5 h-3.5 rounded border-slate-300 text-blue-700"
                />
                <span>Expirovaný JWT</span>
              </label>
              {authMode === 'webhook_hmac' && (
                <>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={hmacValid}
                      onChange={(e) => setHmacValid(e.target.checked)}
                      className="w-3.5 h-3.5 rounded border-slate-300 text-blue-700"
                    />
                    <span>Platný HMAC</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={replayDetected}
                      onChange={(e) => setReplayDetected(e.target.checked)}
                      className="w-3.5 h-3.5 rounded border-slate-300 text-blue-700"
                    />
                    <span>Replay na backendu (409)</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5">
                    <span>Skew (s):</span>
                    <input
                      type="number"
                      value={hmacSkewSec}
                      onChange={(e) => setHmacSkewSec(Number(e.target.value) || 0)}
                      className="w-16 px-1.5 py-0.5 font-mono text-[11px] border border-slate-300 rounded"
                    />
                  </label>
                </>
              )}
            </div>
          </div>

          {/* Decision output */}
          <div className="lg:col-span-6 space-y-2.5 min-w-0">
            <div className={`border rounded-md p-3 space-y-1.5 ${statusTone}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex items-center gap-1.5 font-mono text-sm font-bold">
                  {simResult.allowed ? (
                    <ShieldCheck className="w-4 h-4 shrink-0" />
                  ) : (
                    <ShieldAlert className="w-4 h-4 shrink-0" />
                  )}
                  HTTP {simResult.status} · {simResult.stage}
                </div>
                <div className="text-[11px] font-mono">
                  policy: {simResult.policyId ?? 'none'} · bucket: {simResult.rateBucket ?? '—'}
                </div>
              </div>
              <p className="text-xs leading-snug">{simResult.reason}</p>
              <p className="text-[11px] opacity-90">
                <strong>FastAPI origin:</strong> {simResult.backendIndependentCheck}
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
              <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-md min-w-0">
                <div className="font-semibold text-slate-700 mb-1">Smazané klientské hlavičky</div>
                <div className="font-mono text-[10px] text-rose-700 break-all">
                  {simResult.strippedRequestHeaders.join(', ') || '—'}
                </div>
              </div>
              <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-md min-w-0">
                <div className="font-semibold text-slate-700 mb-1">Skryté origin hlavičky</div>
                <div className="font-mono text-[10px] text-slate-700 break-all">
                  {simResult.strippedResponseHeaders.join(', ') || '—'}
                </div>
              </div>
            </div>

            <div className="bg-slate-950 text-slate-100 rounded-md p-2.5 font-mono text-[10px] leading-4 overflow-x-auto">
              {Object.entries(simResult.appliedResponseHeaders).map(([k, v]) => (
                <div key={k} className="break-all">
                  <span className="text-sky-300">{k}:</span> {v}
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* 2. Rate limiter & 3. HMAC Webhook tester */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch min-w-0">
        {/* Sliding-window rate limit tester */}
        <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3 flex flex-col min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Zap className="w-4 h-4 text-blue-700 shrink-0" />
              <h2 className="text-sm font-semibold text-slate-900">
                Rate Limiter (CF binding + fallback)
              </h2>
            </div>
            <button
              type="button"
              onClick={() => {
                setRlState(createSlidingWindowState());
                setRlLog([]);
              }}
              className="inline-flex items-center gap-1 px-2 py-1 text-[10px] font-medium text-slate-600 bg-white border border-slate-200 hover:bg-slate-50 rounded"
            >
              <RotateCcw className="w-3 h-3" />
              Reset okna
            </button>
          </div>
          <p className="text-[11px] text-slate-600">
            Produkční limity: <code className="font-mono">auth {DEFAULT_RATE_LIMITS.auth.limit}/60s</code>,{' '}
            <code className="font-mono">webhook {DEFAULT_RATE_LIMITS.webhook.limit}/60s</code>,{' '}
            <code className="font-mono">api {DEFAULT_RATE_LIMITS.api.limit}/60s</code>. Zde testujete lokální sliding-window fallback (demo strop {rlDemoLimit} req / 20 s).
          </p>

          <div className="flex flex-wrap items-center gap-2">
            {(['auth', 'webhook', 'api'] as const).map((b) => (
              <button
                key={b}
                type="button"
                onClick={() => setRlBucket(b)}
                className={`px-2.5 py-1 text-[11px] font-mono rounded border ${
                  rlBucket === b
                    ? 'bg-blue-700 text-white border-blue-700'
                    : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                }`}
              >
                {b}
              </button>
            ))}
            <label className="inline-flex items-center gap-1 text-[11px] text-slate-600 ml-auto">
              <span>Demo limit:</span>
              <input
                type="number"
                min={1}
                max={20}
                value={rlDemoLimit}
                onChange={(e) => setRlDemoLimit(Math.max(1, Math.min(20, Number(e.target.value) || 5)))}
                className="w-12 px-1.5 py-0.5 text-[11px] font-mono border border-slate-300 rounded"
              />
            </label>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => fireRateLimit(1)}
              className="px-3 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-md"
            >
              Odeslat +1
            </button>
            <button
              type="button"
              onClick={() => fireRateLimit(rlDemoLimit + 1)}
              className="px-3 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-md"
            >
              Burst +{rlDemoLimit + 1} (vyvolat 429)
            </button>
          </div>

          <div className="bg-slate-950 rounded-md p-2.5 font-mono text-[11px] text-slate-200 flex-1 min-h-[140px] max-h-[210px] overflow-auto workbench-scroll space-y-1">
            {rlLog.length === 0 ? (
              <div className="text-slate-400">Klikněte na „Odeslat +1“ nebo „Burst“ pro simulaci Rate Limiteru.</div>
            ) : (
              rlLog.map((entry) => (
                <div key={entry.id} className="flex items-center justify-between gap-2">
                  <span className={entry.status === 429 ? 'text-rose-400 font-semibold' : 'text-emerald-400'}>
                    #{entry.id} [{entry.bucket}] → HTTP {entry.status}
                  </span>
                  <span className="text-slate-400 text-[10px]">
                    {entry.status === 429 ? `Retry-After: ${entry.retryAfterSec}s` : `remaining: ${entry.remaining}`}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Real Web Crypto HMAC webhook tester */}
        <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3 flex flex-col min-w-0">
          <h2 className="text-sm font-semibold text-slate-900">
            HMAC-SHA256 Webhook verifier (Web Crypto)
          </h2>
          <p className="text-[11px] text-slate-600">
            Worker ověřuje podpis a okno ±300 s. Surové tělo předává dál a FastAPI nezávisle kontroluje replay nonce (409 Conflict).
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div className="min-w-0">
              <label htmlFor="wh-secret" className="block text-[10px] font-medium text-slate-600 mb-0.5">
                Lokální demo secret (dočasný)
              </label>
              <input
                id="wh-secret"
                type="text"
                value={whSecret}
                onChange={(e) => setWhSecret(e.target.value)}
                className="w-full min-w-0 px-2 py-1 text-[11px] font-mono border border-slate-300 rounded"
              />
            </div>
            <div className="min-w-0">
              <label htmlFor="wh-ts" className="block text-[10px] font-medium text-slate-600 mb-0.5">
                X-Webhook-Timestamp (UNIX s)
              </label>
              <input
                id="wh-ts"
                type="number"
                value={whTimestamp}
                onChange={(e) => setWhTimestamp(Number(e.target.value) || 0)}
                className="w-full min-w-0 px-2 py-1 text-[11px] font-mono border border-slate-300 rounded"
              />
            </div>
          </div>

          <textarea
            aria-label="Tělo webhooku"
            rows={2}
            value={whBody}
            onChange={(e) => setWhBody(e.target.value)}
            className="w-full px-2 py-1.5 text-[11px] font-mono border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-600"
          />

          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => void handleSignWebhook()}
              className="px-2.5 py-1 text-[11px] font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded"
            >
              Podepsat (teď)
            </button>
            <button
              type="button"
              onClick={() => void handleSignWebhook(Math.floor(Date.now() / 1000) - 450)}
              className="px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded"
            >
              Starý timestamp (-450 s)
            </button>
            <button
              type="button"
              onClick={() => void handleVerifyWebhook()}
              className="px-2.5 py-1 text-[11px] font-medium text-slate-800 bg-slate-100 border border-slate-300 hover:bg-slate-200 rounded"
            >
              Ověřit na edge
            </button>
          </div>

          <div className="text-[10px] font-mono bg-slate-50 border border-slate-200 rounded p-2 break-all text-slate-700">
            <span className="text-slate-500">X-Webhook-Signature:</span>{' '}
            {whSignature || '(zatím nepodepsáno)'}
          </div>

          {whResult && (
            <div
              className={`p-2 rounded border text-xs ${
                whResult.valid
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-rose-50 border-rose-200 text-rose-900'
              }`}
            >
              <strong>{whResult.valid ? 'EDGE PASS (→ FastAPI anti-replay):' : 'EDGE BLOCK (401):'}</strong>{' '}
              {whResult.reason}
            </div>
          )}
        </div>
      </section>

      {/* 4. Worker files & local test commands */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start min-w-0">
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-4 space-y-2 min-w-0">
          <h2 className="text-sm font-semibold text-slate-900">
            Soubory v ZIP ({CLOUDFLARE_WORKER_FILES.length})
          </h2>
          <div className="divide-y divide-slate-100 max-h-[300px] overflow-auto workbench-scroll">
            {CLOUDFLARE_WORKER_FILES.map((f) => (
              <button
                key={f.path}
                type="button"
                onClick={() => onOpenFile?.(f.path)}
                className="w-full text-left py-2 px-1.5 hover:bg-slate-50 flex items-center justify-between gap-2 rounded transition-colors"
              >
                <div className="min-w-0">
                  <div className="font-mono text-[11px] font-medium text-blue-700 break-all">
                    {f.path.replace('edge/cloudflare-worker/', '')}
                  </div>
                  <div className="text-[10px] text-slate-500 truncate">{f.description}</div>
                </div>
                <ExternalLink className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              </button>
            ))}
          </div>
        </div>

        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg overflow-hidden min-w-0">
          <div className="px-3 py-2 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-900">
              Lokální testování (bez nasazení do cloudu)
            </span>
            <button
              type="button"
              onClick={() => void handleCopyCommands()}
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded shrink-0"
            >
              {copiedCmds ? <Check className="w-3 h-3 text-emerald-700" /> : <Copy className="w-3 h-3" />}
              {copiedCmds ? 'Zkopírováno' : 'Kopírovat'}
            </button>
          </div>
          <pre className="p-3 bg-slate-950 text-slate-100 font-mono text-[11px] leading-5 overflow-x-auto workbench-scroll">
            <code>{LOCAL_TEST_COMMANDS}</code>
          </pre>
        </div>
      </section>
    </div>
  );
}
