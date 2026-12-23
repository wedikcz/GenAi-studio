import {
  Check,
  Copy,
  KeyRound,
  LogOut,
  Play,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  clearNexusAuthState,
  getNexusAuthState,
  nexusFetch,
  setNexusAuthState,
  tryRefreshNexusSession,
  type NexusUserProfile,
} from '../lib/apiClient';
import { signInWithGoogle, signOutFirebase } from '../lib/firebase';
import type { ProjectFile } from '../data/types';
import { AdminConsolePanel } from './AdminConsolePanel';
import { CyberDefenseMultiToolPanel } from './CyberDefenseMultiToolPanel';
import { McpRunnerPanel } from './McpRunnerPanel';

type AuthLabSubTab = 'auth' | 'mcp' | 'defense' | 'admin';

interface AuthLabViewProps {
  files?: ProjectFile[];
  overrides?: Record<string, string>;
  onApplyOverride?: (path: string, content: string) => void;
  onOpenFile: (path: string) => void;
  onAuthChange?: (user: NexusUserProfile | null) => void;
}

interface BackendSessionRow {
  id: string;
  familyId: string;
  userAgent: string;
  used: boolean;
  revoked: boolean;
  expiresAt: string;
  createdAt: string;
}

interface McpToolItem {
  name: string;
  requiredScope: string;
  allowed: boolean;
  liveExecutable: boolean;
}

interface AgentRunRow {
  id: string;
  provider: string;
  model: string;
  prompt: string;
  status: string;
  output: string;
  createdAt: string;
}

interface AuditLogRow {
  id: number;
  action: string;
  resource: string;
  outcome: string;
  createdAt: string;
}

interface JwksResponse {
  keys: Array<{ kty: string; use: string; alg: string; kid: string; n: string; e: string }>;
}

export function AuthLabView({ files, overrides, onApplyOverride, onOpenFile, onAuthChange }: AuthLabViewProps) {
  const [subTab, setSubTab] = useState<AuthLabSubTab>('auth');
  const [statusLoading, setStatusLoading] = useState(true);
  const [needsBootstrap, setNeedsBootstrap] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authInfo, setAuthInfo] = useState<string | null>(null);

  // Auth forms
  const [username, setUsername] = useState('captain');
  const [email, setEmail] = useState('captain@local.nexus');
  const [password, setPassword] = useState('');
  const [submittingAuth, setSubmittingAuth] = useState(false);

  // Active live session (access token kept in React memory only)
  const [user, setUser] = useState<NexusUserProfile | null>(() => getNexusAuthState().user);
  const [accessToken, setAccessToken] = useState<string>(() => getNexusAuthState().accessToken || '');
  const [activeKid, setActiveKid] = useState<string | null>(() => getNexusAuthState().kid);
  const [lastRefreshTokenPreview, setLastRefreshTokenPreview] = useState('');
  const [jwks, setJwks] = useState<JwksResponse | null>(null);
  const [verifyInput, setVerifyInput] = useState('');
  const [verifyResult, setVerifyResult] = useState<{ valid: boolean; reason: string } | null>(null);

  // PostgreSQL-backed sessions, audit, MCP, and agent runs
  const [sessions, setSessions] = useState<BackendSessionRow[]>([]);
  const [mcpTools, setMcpTools] = useState<McpToolItem[]>([]);
  const [selectedTool, setSelectedTool] = useState('osint_dns_and_email_auth');
  const [mcpDomainArg, setMcpDomainArg] = useState('example.org');
  const [mcpResult, setMcpResult] = useState<string>('');
  const [mcpBusy, setMcpBusy] = useState(false);

  // Live WebSocket authenticated via single-use PostgreSQL ticket
  const wsRef = useRef<WebSocket | null>(null);
  const [wsConnected, setWsConnected] = useState(false);
  const [wsTicket, setWsTicket] = useState('');
  const [wsLog, setWsLog] = useState<string[]>([]);

  // Live HMAC webhook anti-replay (409 Conflict)
  const [webhookBody, setWebhookBody] = useState('{"alert":"osint","domain":"example.org"}');
  const [lastWebhookMeta, setLastWebhookMeta] = useState<{ ts: number; sig: string } | null>(null);
  const [webhookResult, setWebhookResult] = useState<{ ok: boolean; message: string } | null>(null);

  // Live SSE Agent execution stream
  const [agentPrompt, setAgentPrompt] = useState('Proveď kontrolu stavu systému a navrhni další krok.');
  const [agentEndpointUrl, setAgentEndpointUrl] = useState('');
  const [agentStreaming, setAgentStreaming] = useState(false);
  const [agentStreamLog, setAgentStreamLog] = useState<string>('');
  const [agentRuns, setAgentRuns] = useState<AgentRunRow[]>([]);

  // Admin Audit Log
  const [auditLogs, setAuditLogs] = useState<AuditLogRow[]>([]);
  const [copied, setCopied] = useState<string | null>(null);

  const isAdmin = Boolean(user?.roles.includes('admin'));

  const copyText = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(id);
      window.setTimeout(() => setCopied(null), 1500);
    } catch {
      // Clipboard blocked
    }
  };

  const loadJwks = async () => {
    try {
      const resp = await fetch('/api/v10/auth/jwks.json');
      if (resp.ok) {
        setJwks((await resp.json()) as JwksResponse);
      }
    } catch {
      // Ignore transient load errors
    }
  };

  const loadAuthedData = async (isUserAdmin: boolean) => {
    try {
      const [sessRes, toolsRes, runsRes] = await Promise.all([
        nexusFetch('/api/v10/auth/sessions'),
        nexusFetch('/api/v10/mcp/tools'),
        nexusFetch('/api/v10/agents/runs'),
      ]);
      if (sessRes.ok) {
        const d = (await sessRes.json()) as { sessions: BackendSessionRow[] };
        setSessions(d.sessions || []);
      }
      if (toolsRes.ok) {
        const d = (await toolsRes.json()) as { tools: McpToolItem[] };
        setMcpTools(d.tools || []);
      }
      if (runsRes.ok) {
        const d = (await runsRes.json()) as { runs: AgentRunRow[] };
        setAgentRuns(d.runs || []);
      }
      if (isUserAdmin) {
        const auditRes = await nexusFetch('/api/v10/audit');
        if (auditRes.ok) {
          const d = (await auditRes.json()) as { logs: AuditLogRow[] };
          setAuditLogs(d.logs || []);
        }
      }
    } catch {
      // Handled per action
    }
  };

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        let hasRefreshCookie = false;
        const statusResp = await fetch('/api/v10/auth/status');
        if (statusResp.ok && active) {
          const st = (await statusResp.json()) as {
            needsBootstrap: boolean;
            hasRefreshCookie?: boolean;
          };
          setNeedsBootstrap(st.needsBootstrap);
          hasRefreshCookie = Boolean(st.hasRefreshCookie);
        }
        await loadJwks();
        const existing = getNexusAuthState();
        if (existing.accessToken && existing.user) {
          setUser(existing.user);
          setAccessToken(existing.accessToken);
          setVerifyInput(existing.accessToken);
          setActiveKid(existing.kid);
          onAuthChange?.(existing.user);
          await loadAuthedData(existing.user.roles.includes('admin'));
        } else if (hasRefreshCookie) {
          const refreshed = await tryRefreshNexusSession();
          if (refreshed && active) {
            const st = getNexusAuthState();
            setUser(st.user);
            setAccessToken(st.accessToken || '');
            setVerifyInput(st.accessToken || '');
            setActiveKid(st.kid);
            onAuthChange?.(st.user);
            if (st.user) await loadAuthedData(st.user.roles.includes('admin'));
          }
        }
      } finally {
        if (active) setStatusLoading(false);
      }
    })();

    return () => {
      active = false;
      wsRef.current?.close();
    };
  }, []);

  const applyLoginPayload = async (data: {
    accessToken: string;
    refreshToken?: string;
    kid: string;
    sessionId: string;
    familyId: string;
    user: NexusUserProfile;
  }) => {
    setNexusAuthState({
      accessToken: data.accessToken,
      kid: data.kid,
      sessionId: data.sessionId,
      familyId: data.familyId,
      user: data.user,
    });
    setUser(data.user);
    setAccessToken(data.accessToken);
    setVerifyInput(data.accessToken);
    setActiveKid(data.kid);
    setNeedsBootstrap(false);
    if (data.refreshToken) {
      setLastRefreshTokenPreview(data.refreshToken);
    }
    setPassword('');
    onAuthChange?.(data.user);
    await loadJwks();
    await loadAuthedData(data.user.roles.includes('admin'));
  };

  const handleBootstrap = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthInfo(null);
    setSubmittingAuth(true);
    try {
      const resp = await fetch('/api/v10/auth/bootstrap', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
        body: JSON.stringify({ username, email, password }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setAuthError(data.error || 'Založení správce se nezdařilo.');
        return;
      }
      await applyLoginPayload(data);
      setAuthInfo('Účet správce založen a přihlášen přes RS256 JWT + HttpOnly refresh cookie.');
    } catch {
      setAuthError('Síťová chyba při komunikaci s backendem.');
    } finally {
      setSubmittingAuth(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthInfo(null);
    setSubmittingAuth(true);
    try {
      const resp = await fetch('/api/v10/auth/login', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
        body: JSON.stringify({ username, password }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setAuthError(data.error || 'Přihlášení selhalo.');
        return;
      }
      await applyLoginPayload(data);
      setAuthInfo('Přihlášeno — RS256 access token je držen pouze v paměti prohlížeče.');
    } catch {
      setAuthError('Síťová chyba při přihlášení.');
    } finally {
      setSubmittingAuth(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setAuthError(null);
    setAuthInfo(null);
    setSubmittingAuth(true);
    try {
      const cred = await signInWithGoogle();
      const idToken = await cred.user.getIdToken();
      const resp = await fetch('/api/v10/auth/firebase-login', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
        body: JSON.stringify({ idToken }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setAuthError(data.error || 'Google přihlášení selhalo.');
        return;
      }
      await applyLoginPayload(data);
      setAuthInfo('Přihlášeno přes Google & vyměněno za RS256 JWT relaci.');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Google přihlášení bylo zrušeno.');
    } finally {
      setSubmittingAuth(false);
    }
  };

  const handleLogout = async () => {
    wsRef.current?.close();
    await fetch('/api/v10/auth/logout', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
      body: JSON.stringify({}),
    });
    await signOutFirebase().catch(() => {});
    clearNexusAuthState();
    setUser(null);
    setAccessToken('');
    setActiveKid(null);
    setSessions([]);
    setAuditLogs([]);
    setMcpTools([]);
    setAgentRuns([]);
    setLastRefreshTokenPreview('');
    onAuthChange?.(null);
    setAuthInfo('Relace ukončena a refresh cookie vymazána.');
  };

  const handleVerifyOnServer = async (tokenOverride?: string) => {
    const tokenToVerify = tokenOverride ?? verifyInput;
    if (!tokenToVerify) return;
    const resp = await fetch('/api/v10/auth/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: tokenToVerify }),
    });
    const data = (await resp.json()) as { valid: boolean; reason: string };
    setVerifyResult(data);
  };

  const handleTamperAndVerify = async () => {
    const parts = verifyInput.split('.');
    if (parts.length !== 3) return;
    try {
      const padded = parts[1].replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(parts[1].length / 4) * 4, '=');
      const bin = atob(padded);
      const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
      const payload = JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>;
      const tampered = { ...payload, roles: ['superadmin'] };
      const encoded = new TextEncoder().encode(JSON.stringify(tampered));
      let out = '';
      for (let i = 0; i < encoded.length; i++) out += String.fromCharCode(encoded[i]);
      const nextPayload = btoa(out).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
      const bad = `${parts[0]}.${nextPayload}.${parts[2]}`;
      setVerifyInput(bad);
      await handleVerifyOnServer(bad);
    } catch {
      // Ignore invalid token
    }
  };

  const handleRotateSigningKey = async () => {
    setAuthError(null);
    const resp = await nexusFetch('/api/v10/auth/keys/rotate', { method: 'POST' });
    const data = await resp.json();
    if (!resp.ok) {
      setAuthError(data.error || 'Rotace klíče selhala.');
      return;
    }
    setActiveKid(data.activeKey.kid);
    setJwks(data.jwks);
    setAuthInfo(`RS256 klíč úspěšně rotován → nový kid: ${data.activeKey.kid} (staré klíče zůstávají v JWKS).`);
    await loadAuthedData(isAdmin);
  };

  const handleRefreshRotate = async (overrideToken?: string) => {
    setAuthError(null);
    const resp = await fetch('/api/v10/auth/refresh', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
      body: JSON.stringify(overrideToken ? { refreshToken: overrideToken } : {}),
    });
    const data = await resp.json();
    if (!resp.ok) {
      setAuthError(data.error || 'Rotace refresh tokenu odmítnuta.');
      if (data.familyRevoked) {
        await loadAuthedData(isAdmin);
      }
      return;
    }
    await applyLoginPayload(data);
    setAuthInfo('Refresh token atomicky zrotován a předchozí zneplatněn.');
  };

  const handleRevokeSession = async (id: string) => {
    const resp = await nexusFetch(`/api/v10/auth/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (resp.ok) {
      setAuthInfo(`Relace ${id.slice(0, 8)}… revokována.`);
      await loadAuthedData(isAdmin);
    }
  };

  const handleRevokeAll = async () => {
    const resp = await nexusFetch('/api/v10/auth/revoke-all', { method: 'POST' });
    if (resp.ok) {
      wsRef.current?.close();
      clearNexusAuthState();
      setUser(null);
      setAccessToken('');
      setSessions([]);
      onAuthChange?.(null);
      setAuthInfo('Všechny aktivní relace byly okamžitě revokovány.');
    }
  };

  const handleIssueAndConnectWs = async () => {
    setWsLog((prev) => [...prev.slice(-6), 'Žádám o jednorázový 30s ticket…']);
    const resp = await nexusFetch('/api/v10/auth/ws-ticket', { method: 'POST' });
    if (!resp.ok) {
      setWsLog((prev) => [...prev.slice(-6), 'Chyba: nepodařilo se vydat ticket.']);
      return;
    }
    const { ticket } = (await resp.json()) as { ticket: string };
    setWsTicket(ticket);
    openWebSocketWithTicket(ticket, false);
  };

  const openWebSocketWithTicket = (ticket: string, isReplay: boolean) => {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${proto}//${window.location.host}/api/v10/ws?ticket=${encodeURIComponent(ticket)}`;
    const ws = new WebSocket(wsUrl);
    if (!isReplay) wsRef.current = ws;

    ws.onopen = () => {
      if (!isReplay) setWsConnected(true);
      setWsLog((prev) => [...prev.slice(-6), isReplay ? 'VAROVÁNÍ: replay prošel!' : `WS připojeno (ticket ${ticket.slice(0, 12)}…)`]);
    };
    ws.onmessage = (ev) => {
      setWsLog((prev) => [...prev.slice(-6), `← ${ev.data}`]);
    };
    ws.onerror = () => {
      setWsLog((prev) => [...prev.slice(-6), isReplay ? '401 — Replay ticketu správně odmítnut serverem.' : 'WS chyba připojení.']);
    };
    ws.onclose = (ev) => {
      if (!isReplay) setWsConnected(false);
      setWsLog((prev) => [...prev.slice(-6), `WS uzavřeno (code ${ev.code})`]);
    };
  };

  const handleWebhookSign = async () => {
    const resp = await nexusFetch('/api/v10/webhooks/test', {
      method: 'POST',
      body: JSON.stringify({ payload: webhookBody }),
    });
    const data = await resp.json();
    if (data.signature && data.timestamp) {
      setLastWebhookMeta({ ts: data.timestamp, sig: data.signature });
    }
    setWebhookResult({ ok: Boolean(resp.ok && data.ok), message: data.message || data.error || 'Chyba webhooku.' });
    await loadAuthedData(isAdmin);
  };

  const handleWebhookReplay = async () => {
    if (!lastWebhookMeta) return;
    const resp = await nexusFetch('/api/v10/webhooks/test', {
      method: 'POST',
      body: JSON.stringify({
        payload: webhookBody,
        timestamp: lastWebhookMeta.ts,
        signature: lastWebhookMeta.sig,
      }),
    });
    const data = await resp.json();
    setWebhookResult({ ok: Boolean(resp.ok && data.ok), message: data.message || data.error || 'Replay odmítnut.' });
    await loadAuthedData(isAdmin);
  };

  const handleRunMcpTool = async () => {
    setMcpBusy(true);
    setMcpResult('');
    try {
      const resp = await nexusFetch('/api/v10/mcp/call', {
        method: 'POST',
        body: JSON.stringify({
          tool: selectedTool,
          args: { domain: mcpDomainArg, ip: mcpDomainArg },
        }),
      });
      const data = await resp.json();
      setMcpResult(JSON.stringify(data, null, 2));
      await loadAuthedData(isAdmin);
    } finally {
      setMcpBusy(false);
    }
  };

  const handleRunAgentSse = async () => {
    setAgentStreaming(true);
    setAgentStreamLog('');
    try {
      const resp = await nexusFetch('/api/v10/agents/run/stream', {
        method: 'POST',
        body: JSON.stringify({
          prompt: agentPrompt,
          provider: agentEndpointUrl.trim() ? 'free_tier' : 'ollama',
          model: 'qwen3.5:latest',
          endpointUrl: agentEndpointUrl.trim() || undefined,
        }),
      });
      if (!resp.ok || !resp.body) {
        setAgentStreamLog(`Chyba HTTP ${resp.status}`);
        return;
      }
      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        setAgentStreamLog(buffer);
      }
      await loadAuthedData(isAdmin);
    } finally {
      setAgentStreaming(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header banner */}
      <div className="bg-white border border-slate-200 rounded-md px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-sm font-bold text-slate-900">
            Auth &amp; Backend Lab — živé API <code className="font-mono text-xs text-blue-700">/api/v10/*</code>
          </h1>
          <p className="text-xs text-slate-600 mt-0.5">
            Skutečné RS256 JWT podpisy, rotace klíčů, refresh family anti-reuse, jednorázové WS tickety, HMAC 409 anti-replay, RBAC MCP volání a SSE stream. Zrcadlí{' '}
            <button type="button" onClick={() => onOpenFile('services/agent-core/app/auth.py')} className="font-mono text-blue-700 hover:underline">
              auth.py
            </button>{' '}
            a{' '}
            <button type="button" onClick={() => onOpenFile('services/agent-core/app/api_v10.py')} className="font-mono text-blue-700 hover:underline">
              api_v10.py
            </button>
            .
          </p>
        </div>
        {user && (
          <div className="flex flex-wrap items-center gap-2 min-w-0 max-w-full">
            <span className="text-[11px] font-mono text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-1 rounded truncate max-w-[200px]">
              {user.username} ({user.roles.join(',')})
            </span>
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-md whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              Odhlásit
            </button>
          </div>
        )}
      </div>

      {authError && (
        <div className="p-2.5 rounded-md border border-red-200 bg-red-50 text-xs text-red-900 flex items-start gap-2">
          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-red-700" />
          <span>{authError}</span>
        </div>
      )}
      {authInfo && (
        <div className="p-2.5 rounded-md border border-emerald-200 bg-emerald-50 text-xs text-emerald-900 flex items-start gap-2">
          <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-emerald-700" />
          <span>{authInfo}</span>
        </div>
      )}

      {/* Compact Auth Lab sub-tab switcher */}
      <div className="flex items-center gap-1 p-0.5 bg-slate-100 border border-slate-200/80 rounded-lg w-fit max-w-full overflow-x-auto">
        {(
          [
            { id: 'auth', label: 'Auth & JWT' },
            { id: 'mcp', label: 'OSINT & MCP Runner' },
            { id: 'defense', label: 'CyberNetworking & Audit' },
            { id: 'admin', label: 'Správa rolí & relací' },
          ] as Array<{ id: AuthLabSubTab; label: string }>
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setSubTab(tab.id)}
            className={`px-3 py-1.5 text-[11px] font-medium rounded-md whitespace-nowrap shrink-0 transition-colors ${
              subTab === tab.id
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {subTab === 'mcp' && (
        <McpRunnerPanel
          user={user}
          onGoToAuth={() => setSubTab('auth')}
          onOpenFile={onOpenFile}
        />
      )}

      {subTab === 'defense' && (
        <CyberDefenseMultiToolPanel
          files={files}
          overrides={overrides}
          onApplyOverride={onApplyOverride}
          onOpenFile={onOpenFile}
        />
      )}

      {subTab === 'admin' && (
        <AdminConsolePanel
          user={user}
          onGoToAuth={() => setSubTab('auth')}
          onSelfUpdated={async () => {
            const refreshed = await tryRefreshNexusSession();
            if (refreshed) {
              const st = getNexusAuthState();
              setUser(st.user);
              setAccessToken(st.accessToken || '');
              setVerifyInput(st.accessToken || '');
              setActiveKid(st.kid);
              onAuthChange?.(st.user);
              if (st.user) await loadAuthedData(st.user.roles.includes('admin'));
            } else {
              setUser(null);
              setAccessToken('');
              setSessions([]);
              onAuthChange?.(null);
            }
          }}
        />
      )}

      {/* Authentication Gate */}
      {subTab === 'auth' && statusLoading ? (
        <div className="bg-white border border-slate-200 rounded-md p-6 text-xs text-slate-600">
          Kontroluji stav přihlášení…
        </div>
      ) : subTab === 'auth' && !user ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <form
            onSubmit={(e) => void (needsBootstrap ? handleBootstrap(e) : handleLogin(e))}
            className="bg-white border border-slate-200 rounded-md p-4 space-y-3"
          >
            <div>
              <h2 className="text-xs font-bold text-slate-900">
                {needsBootstrap ? '1. Prvotní založení správce (jednorázový bootstrap)' : 'Přihlášení účtu (RS256 JWT + scrypt)'}
              </h2>
              <p className="text-[11px] text-slate-600 mt-0.5">
                {needsBootstrap
                  ? 'Zatím neexistuje žádný účet správce. První registrace se uloží se scrypt hashem a automaticky zamkne bootstrap.'
                  : 'Přihlaste se účtem uloženým v PostgreSQL nebo pomocí Google účtu.'}
              </p>
            </div>
            <label className="block">
              <span className="text-[10px] text-slate-600">Uživatelské jméno</span>
              <input
                type="text"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="mt-0.5 w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded"
              />
            </label>
            {needsBootstrap && (
              <label className="block">
                <span className="text-[10px] text-slate-600">E-mail</span>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="mt-0.5 w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded"
                />
              </label>
            )}
            <label className="block">
              <span className="text-[10px] text-slate-600">Heslo {needsBootstrap ? '(min. 8 znaků)' : ''}</span>
              <input
                type="password"
                required
                minLength={needsBootstrap ? 8 : 1}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="mt-0.5 w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded"
              />
            </label>
            <div className="flex flex-wrap gap-2">
              <button
                type="submit"
                disabled={submittingAuth}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:bg-slate-400 rounded-md"
              >
                <KeyRound className="w-3.5 h-3.5" />
                {needsBootstrap ? 'Založit správce & vydat RS256 JWT' : 'Přihlásit se'}
              </button>
              <button
                type="button"
                disabled={submittingAuth}
                onClick={() => void handleGoogleSignIn()}
                className="px-3 py-1.5 text-[11px] font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-md"
              >
                Pokračovat přes Google
              </button>
            </div>
          </form>

          <div className="bg-slate-950 border border-slate-800 rounded-md p-4 space-y-2 text-slate-200">
            <div className="flex items-center justify-between text-[11px] font-mono">
              <span>GET /api/v10/auth/jwks.json</span>
              {jwks && <span className="text-emerald-400">{jwks.keys.length} klíč(ů)</span>}
            </div>
            <pre className="text-[10px] font-mono overflow-x-auto max-h-56 text-slate-300">
              {jwks ? JSON.stringify(jwks, null, 2) : 'Načítám veřejné klíče…'}
            </pre>
          </div>
        </div>
      ) : subTab === 'auth' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Left column: JWT, Rotation, Sessions, MCP */}
          <div className="lg:col-span-7 space-y-4 min-w-0">
            {/* 1. RS256 JWT & Admin Key Rotation */}
            <section className="bg-white border border-slate-200 rounded-md p-3.5 space-y-2.5 min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-xs font-semibold text-slate-900">1. Živý RS256 JWT, ověření a rotace klíčů</h2>
                {activeKid && <span className="text-[10px] font-mono text-emerald-700">kid: {activeKid}</span>}
              </div>
              <textarea
                aria-label="Aktuální RS256 JWT"
                rows={3}
                value={verifyInput}
                onChange={(e) => setVerifyInput(e.target.value)}
                className="w-full p-2 text-[10px] font-mono bg-slate-950 text-slate-100 rounded border border-slate-800 break-all"
              />
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void handleVerifyOnServer()}
                  className="px-2.5 py-1.5 text-[11px] font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md"
                >
                  Ověřit na backendu
                </button>
                <button
                  type="button"
                  onClick={() => void handleTamperAndVerify()}
                  className="px-2.5 py-1.5 text-[11px] font-medium text-red-700 bg-red-50 border border-red-200 hover:bg-red-100 rounded-md"
                >
                  Podvrhnout payload &amp; ověřit
                </button>
                <button
                  type="button"
                  onClick={() => void handleRotateSigningKey()}
                  disabled={!isAdmin}
                  title={isAdmin ? 'Vygeneruje nový 2048-bit RS256 klíč' : 'Vyžaduje roli admin'}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-blue-800 bg-blue-50 border border-blue-200 hover:bg-blue-100 disabled:opacity-40 rounded-md"
                >
                  <RefreshCw className="w-3 h-3" />
                  Rotovat RS256 klíč (admin)
                </button>
                <button
                  type="button"
                  onClick={() => void copyText('jwt', accessToken)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md"
                >
                  {copied === 'jwt' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  {copied === 'jwt' ? 'Zkopírováno' : 'Kopírovat JWT'}
                </button>
              </div>
              {verifyResult && (
                <div
                  className={`p-2 rounded border text-[11px] ${
                    verifyResult.valid
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : 'bg-red-50 border-red-200 text-red-900'
                  }`}
                >
                  {verifyResult.reason}
                </div>
              )}
              {jwks && (
                <pre className="p-2 text-[10px] font-mono bg-slate-950 text-slate-200 rounded border border-slate-800 overflow-x-auto max-h-32">
                  {JSON.stringify(jwks, null, 2)}
                </pre>
              )}
            </section>

            {/* 2. PostgreSQL Sessions & Refresh Token Rotation */}
            <section className="bg-white border border-slate-200 rounded-md p-3.5 space-y-2.5 min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-xs font-semibold text-slate-900">2. Relace &amp; rotace refresh tokenů (PostgreSQL)</h2>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleRefreshRotate()}
                    className="px-2 py-1 text-[10px] font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded"
                  >
                    Rotovat cookie
                  </button>
                  {lastRefreshTokenPreview && (
                    <button
                      type="button"
                      onClick={() => void handleRefreshRotate(lastRefreshTokenPreview)}
                      className="px-2 py-1 text-[10px] font-medium text-amber-800 bg-amber-50 border border-amber-200 hover:bg-amber-100 rounded"
                    >
                      Zkusit replay starého tokenu
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleRevokeAll()}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[10px] font-medium text-red-700 bg-red-50 border border-red-200 hover:bg-red-100 rounded"
                  >
                    <Trash2 className="w-3 h-3" />
                    Revokovat vše
                  </button>
                </div>
              </div>
              <div className="space-y-1.5 max-h-44 overflow-y-auto">
                {sessions.map((s) => (
                  <div
                    key={s.id}
                    className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded border border-slate-200 bg-slate-50 text-[10px] font-mono min-w-0"
                  >
                    <span className={`min-w-0 truncate ${s.revoked ? 'text-red-500 line-through' : s.used ? 'text-slate-400' : 'text-slate-800'}`}>
                      {s.id.slice(0, 8)}… · {s.familyId} · {s.revoked ? 'REVOKED' : s.used ? 'USED' : 'ACTIVE'}
                    </span>
                    {!s.revoked && (
                      <button
                        type="button"
                        onClick={() => void handleRevokeSession(s.id)}
                        className="shrink-0 px-1.5 py-0.5 text-[10px] font-sans text-red-700 hover:bg-red-50 rounded border border-red-200"
                      >
                        Zrušit
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </section>

            {/* 3. Live MCP Call with Per-Tool RBAC */}
            <section className="bg-white border border-slate-200 rounded-md p-3.5 space-y-2.5 min-w-0">
              <h2 className="text-xs font-semibold text-slate-900">3. Živé volání MCP nástrojů &amp; RBAC ({mcpTools.length})</h2>
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                <select
                  aria-label="Výběr MCP nástroje"
                  value={selectedTool}
                  onChange={(e) => setSelectedTool(e.target.value)}
                  className="sm:col-span-6 min-w-0 max-w-full px-2 py-1.5 text-[11px] font-mono border border-slate-300 rounded bg-white"
                >
                  {mcpTools.map((t) => (
                    <option key={t.name} value={t.name}>
                      {t.name} [{t.allowed ? 'ALLOW' : 'DENY'}]
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  aria-label="Doména nebo IP pro OSINT nástroj"
                  value={mcpDomainArg}
                  onChange={(e) => setMcpDomainArg(e.target.value)}
                  placeholder="example.org"
                  className="sm:col-span-4 px-2 py-1.5 text-[11px] font-mono border border-slate-300 rounded"
                />
                <button
                  type="button"
                  disabled={mcpBusy}
                  onClick={() => void handleRunMcpTool()}
                  className="sm:col-span-2 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-white bg-blue-700 hover:bg-blue-800 rounded"
                >
                  <Play className="w-3 h-3" />
                  Spustit
                </button>
              </div>
              {mcpResult && (
                <pre className="p-2 text-[10px] font-mono bg-slate-950 text-slate-200 rounded border border-slate-800 overflow-x-auto max-h-40">
                  {mcpResult}
                </pre>
              )}
            </section>
          </div>

          {/* Right column: WS, HMAC, SSE Agent Run, Audit Log */}
          <div className="lg:col-span-5 space-y-4 min-w-0">
            {/* 4. Live Authenticated WebSocket */}
            <section className="bg-white border border-slate-200 rounded-md p-3.5 space-y-2.5 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xs font-semibold text-slate-900">4. Živý WebSocket (/api/v10/ws)</h2>
                <span className={`inline-flex items-center gap-1 text-[10px] font-mono ${wsConnected ? 'text-emerald-700' : 'text-slate-500'}`}>
                  {wsConnected ? <Wifi className="w-3 h-3" /> : <WifiOff className="w-3 h-3" />}
                  {wsConnected ? 'CONNECTED' : 'OFFLINE'}
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void handleIssueAndConnectWs()}
                  className="px-2.5 py-1.5 text-[11px] font-medium text-white bg-blue-700 hover:bg-blue-800 rounded"
                >
                  Vydat ticket &amp; připojit WS
                </button>
                <button
                  type="button"
                  disabled={!wsTicket}
                  onClick={() => openWebSocketWithTicket(wsTicket, true)}
                  className="px-2.5 py-1.5 text-[11px] font-medium text-amber-800 bg-amber-50 border border-amber-200 disabled:opacity-40 rounded"
                >
                  Zkusit replay ticketu
                </button>
              </div>
              <pre className="p-2 text-[10px] font-mono bg-slate-950 text-slate-200 rounded border border-slate-800 overflow-x-auto max-h-28">
                {wsLog.length > 0 ? wsLog.join('\n') : 'Zatím žádné WS události.'}
              </pre>
            </section>

            {/* 5. Real HMAC-SHA256 Webhook Anti-Replay */}
            <section className="bg-white border border-slate-200 rounded-md p-3.5 space-y-2.5 min-w-0">
              <h2 className="text-xs font-semibold text-slate-900">5. HMAC Webhook &amp; anti-replay (409)</h2>
              <input
                type="text"
                aria-label="Webhook JSON payload"
                value={webhookBody}
                onChange={(e) => setWebhookBody(e.target.value)}
                className="w-full px-2 py-1 text-[11px] font-mono border border-slate-300 rounded"
              />
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void handleWebhookSign()}
                  className="px-2.5 py-1.5 text-[11px] font-medium text-white bg-slate-900 hover:bg-slate-800 rounded"
                >
                  Podepsat &amp; odeslat
                </button>
                <button
                  type="button"
                  disabled={!lastWebhookMeta}
                  onClick={() => void handleWebhookReplay()}
                  className="px-2.5 py-1.5 text-[11px] font-medium text-amber-800 bg-amber-50 border border-amber-200 disabled:opacity-40 rounded"
                >
                  Replay útok (409)
                </button>
              </div>
              {webhookResult && (
                <div className={`p-2 rounded border text-[11px] ${webhookResult.ok ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-amber-50 border-amber-200 text-amber-900'}`}>
                  {webhookResult.message}
                </div>
              )}
            </section>

            {/* 6. Live SSE Agent Execution Stream */}
            <section className="bg-white border border-slate-200 rounded-md p-3.5 space-y-2.5 min-w-0">
              <h2 className="text-xs font-semibold text-slate-900">6. SSE Agent Execution Stream</h2>
              <input
                type="text"
                aria-label="Prompt pro agenta"
                value={agentPrompt}
                onChange={(e) => setAgentPrompt(e.target.value)}
                className="w-full px-2 py-1 text-[11px] border border-slate-300 rounded"
              />
              <input
                type="url"
                aria-label="Volitelná veřejná URL bezklíčového tunelu"
                value={agentEndpointUrl}
                onChange={(e) => setAgentEndpointUrl(e.target.value)}
                placeholder="Volitelný tunel https://xxxx.trycloudflare.com/v1"
                className="w-full px-2 py-1 text-[11px] font-mono border border-slate-300 rounded"
              />
              <button
                type="button"
                disabled={agentStreaming}
                onClick={() => void handleRunAgentSse()}
                className="px-2.5 py-1.5 text-[11px] font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:bg-slate-400 rounded"
              >
                {agentStreaming ? 'Streamuji SSE…' : 'Spustit agenta (SSE)'}
              </button>
              {agentStreamLog && (
                <pre className="p-2 text-[10px] font-mono bg-slate-950 text-slate-200 rounded border border-slate-800 overflow-x-auto max-h-36 whitespace-pre-wrap break-all">
                  {agentStreamLog}
                </pre>
              )}
              {agentRuns.length > 0 && (
                <div className="text-[10px] font-mono text-slate-600 space-y-0.5">
                  <div>Poslední běhy v DB ({agentRuns.length}):</div>
                  {agentRuns.slice(0, 3).map((r) => (
                    <div key={r.id} className="truncate">
                      {r.id.slice(0, 12)}… · {r.status} · {r.provider}/{r.model}
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* 7. Admin Audit Log */}
            {isAdmin && auditLogs.length > 0 && (
              <section className="bg-white border border-slate-200 rounded-md p-3.5 space-y-2 min-w-0">
                <h2 className="text-xs font-semibold text-slate-900">7. Bezpečnostní audit log (admin)</h2>
                <div className="max-h-36 overflow-y-auto space-y-1 text-[10px] font-mono">
                  {auditLogs.slice(0, 12).map((l) => (
                    <div key={l.id} className="flex items-center justify-between gap-2 border-b border-slate-100 pb-0.5">
                      <span className="truncate text-slate-800">{l.action}</span>
                      <span className={l.outcome === 'allow' ? 'text-emerald-700 shrink-0' : 'text-red-700 shrink-0'}>
                        {l.outcome}
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
