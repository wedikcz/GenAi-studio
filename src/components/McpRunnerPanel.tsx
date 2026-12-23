import {
  Check,
  Copy,
  KeyRound,
  Play,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Terminal,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { nexusFetch, type NexusUserProfile } from '../lib/apiClient';

interface McpToolRecord {
  name: string;
  service: string;
  category: string;
  requiredScope: string;
  allowed: boolean;
  liveExecutable: boolean;
}

interface McpRunEntry {
  id: string;
  tool: string;
  target: string;
  status: number;
  ok: boolean;
  durationMs: number;
  timestamp: string;
  responseText: string;
}

interface McpRunnerPanelProps {
  user: NexusUserProfile | null;
  onGoToAuth: () => void;
  onOpenFile: (path: string) => void;
}

const CATEGORY_FILTERS: Array<{ id: string; label: string }> = [
  { id: 'all', label: 'Vše' },
  { id: 'mcp-osint', label: 'OSINT' },
  { id: 'mcp-memory', label: 'Paměť & Artefakty' },
  { id: 'web3-broker', label: 'Web3 Broker' },
];

export function McpRunnerPanel({ user, onGoToAuth, onOpenFile }: McpRunnerPanelProps) {
  const [tools, setTools] = useState<McpToolRecord[]>([]);
  const [callerScopes, setCallerScopes] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [onlyLive, setOnlyLive] = useState<boolean>(false);
  const [search, setSearch] = useState('');

  const [selectedToolName, setSelectedToolName] = useState<string>('osint_dns_and_email_auth');
  const [domainArg, setDomainArg] = useState('example.org');
  const [ipArg, setIpArg] = useState('1.1.1.1');
  const [customJsonArgs, setCustomJsonArgs] = useState('{}');
  const [running, setRunning] = useState(false);
  const [activeResult, setActiveResult] = useState<McpRunEntry | null>(null);
  const [history, setHistory] = useState<McpRunEntry[]>([]);
  const [copied, setCopied] = useState(false);

  const loadTools = async () => {
    if (!user) return;
    setLoading(true);
    setLoadError(null);
    try {
      const resp = await nexusFetch('/api/v10/mcp/tools');
      if (!resp.ok) {
        const d = (await resp.json().catch(() => ({}))) as { error?: string };
        setLoadError(d.error || `HTTP ${resp.status}`);
        return;
      }
      const data = (await resp.json()) as { tools: McpToolRecord[]; callerScopes: string[] };
      setTools(data.tools || []);
      setCallerScopes(data.callerScopes || []);
    } catch {
      setLoadError('Nepodařilo se načíst seznam MCP nástrojů.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (user) {
      void loadTools();
    } else {
      setTools([]);
      setCallerScopes([]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.uid, user?.scopes.join(',')]);

  const filteredTools = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tools.filter((t) => {
      if (onlyLive && !t.liveExecutable) return false;
      if (categoryFilter !== 'all' && t.category !== categoryFilter && t.service !== categoryFilter) {
        return false;
      }
      if (q && !t.name.toLowerCase().includes(q) && !t.service.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [tools, categoryFilter, onlyLive, search]);

  const selectedTool = useMemo(
    () => tools.find((t) => t.name === selectedToolName) ?? tools[0] ?? null,
    [tools, selectedToolName]
  );

  const isIpTool = selectedTool?.name === 'osint_ip_reverse_ptr';
  const isDomainTool =
    Boolean(selectedTool?.name.startsWith('osint_')) && !isIpTool;

  const buildPayloadArgs = (): { ok: true; args: Record<string, unknown>; targetLabel: string } | { ok: false; error: string } => {
    if (isIpTool) {
      return { ok: true, args: { ip: ipArg.trim() }, targetLabel: ipArg.trim() || '(prázdná IP)' };
    }
    if (isDomainTool) {
      return { ok: true, args: { domain: domainArg.trim() }, targetLabel: domainArg.trim() || '(prázdná doména)' };
    }
    try {
      const parsed = JSON.parse(customJsonArgs || '{}') as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return { ok: false, error: 'JSON argumenty musí být objekt {}.' };
      }
      return { ok: true, args: parsed as Record<string, unknown>, targetLabel: 'json args' };
    } catch {
      return { ok: false, error: 'Neplatný JSON formát argumentů.' };
    }
  };

  const handleRun = async (override?: { domain?: string; ip?: string }) => {
    if (!selectedTool) return;
    const argsCheck = override
      ? {
          ok: true as const,
          args: override.ip !== undefined ? { ip: override.ip } : { domain: override.domain },
          targetLabel: override.ip ?? override.domain ?? '',
        }
      : buildPayloadArgs();

    if (!argsCheck.ok) {
      setActiveResult({
        id: `${Date.now()}`,
        tool: selectedTool.name,
        target: 'input',
        status: 400,
        ok: false,
        durationMs: 0,
        timestamp: new Date().toLocaleTimeString('cs-CZ'),
        responseText: argsCheck.error,
      });
      return;
    }

    setRunning(true);
    const startedAt = performance.now();
    try {
      const resp = await nexusFetch('/api/v10/mcp/call', {
        method: 'POST',
        body: JSON.stringify({ tool: selectedTool.name, args: argsCheck.args }),
      });
      const elapsed = Math.round(performance.now() - startedAt);
      const data = await resp.json().catch(() => ({ error: `HTTP ${resp.status}` }));
      const entry: McpRunEntry = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        tool: selectedTool.name,
        target: argsCheck.targetLabel,
        status: resp.status,
        ok: resp.ok,
        durationMs: elapsed,
        timestamp: new Date().toLocaleTimeString('cs-CZ'),
        responseText: JSON.stringify(data, null, 2),
      };
      setActiveResult(entry);
      setHistory((prev) => [entry, ...prev].slice(0, 10));
    } catch {
      const elapsed = Math.round(performance.now() - startedAt);
      const entry: McpRunEntry = {
        id: `${Date.now()}`,
        tool: selectedTool.name,
        target: argsCheck.targetLabel,
        status: 0,
        ok: false,
        durationMs: elapsed,
        timestamp: new Date().toLocaleTimeString('cs-CZ'),
        responseText: JSON.stringify({ error: 'Síťová chyba při volání /api/v10/mcp/call.' }, null, 2),
      };
      setActiveResult(entry);
      setHistory((prev) => [entry, ...prev].slice(0, 10));
    } finally {
      setRunning(false);
    }
  };

  const handleCopyResult = async () => {
    if (!activeResult) return;
    try {
      await navigator.clipboard.writeText(activeResult.responseText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard blocked
    }
  };

  if (!user) {
    return (
      <div className="bg-white border border-slate-200 rounded-md p-6 space-y-3">
        <div className="flex items-start gap-2.5">
          <KeyRound className="w-4 h-4 text-blue-700 mt-0.5 shrink-0" />
          <div className="space-y-1">
            <h2 className="text-xs font-bold text-slate-900">
              OSINT &amp; MCP Runner vyžaduje přihlášení k <code className="font-mono text-blue-700">/api/v10</code>
            </h2>
            <p className="text-xs text-slate-600">
              Každé volání nástroje prochází ověřením RS256 JWT, RBAC kontrolou scope a SSRF ochranou na serveru. Přihlaste se v záložce Auth &amp; JWT.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onGoToAuth}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-md"
        >
          <KeyRound className="w-3.5 h-3.5" />
          Přejít na přihlášení
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-3 min-w-0">
      {/* Compact filter bar */}
      <div className="bg-white border border-slate-200 rounded-md px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
          {CATEGORY_FILTERS.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setCategoryFilter(cat.id)}
              className={`px-2 py-1 text-[11px] font-medium rounded border transition-colors whitespace-nowrap ${
                categoryFilter === cat.id
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {cat.label}
            </button>
          ))}
          <label className="inline-flex items-center gap-1.5 ml-1 text-[11px] text-slate-700 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={onlyLive}
              onChange={(e) => setOnlyLive(e.target.checked)}
              className="rounded border-slate-300"
            />
            Jen živě spustitelné ({tools.filter((t) => t.liveExecutable).length})
          </label>
        </div>

        <div className="flex items-center gap-2 min-w-0">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filtrovat nástroj…"
            className="w-40 sm:w-48 px-2.5 py-1 text-[11px] border border-slate-300 rounded bg-white"
          />
          <button
            type="button"
            onClick={() => void loadTools()}
            disabled={loading}
            title="Obnovit katalog a RBAC oprávnění"
            className="p-1.5 text-slate-600 hover:text-slate-900 border border-slate-200 rounded bg-white"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {loadError && (
        <div className="p-2.5 rounded-md border border-red-200 bg-red-50 text-xs text-red-900 flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 shrink-0 text-red-700" />
          <span>{loadError}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Left: MCP Tool catalog */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-md overflow-hidden min-w-0">
          <div className="px-3 py-2 border-b border-slate-100 bg-slate-50 flex items-center justify-between text-[11px]">
            <span className="font-semibold text-slate-900">
              MCP katalog ({filteredTools.length}/{tools.length})
            </span>
            <span className="font-mono text-[10px] text-slate-500">
              {callerScopes.length} scopes
            </span>
          </div>
          <div className="divide-y divide-slate-100 max-h-[420px] overflow-y-auto">
            {filteredTools.map((t) => {
              const active = selectedTool?.name === t.name;
              return (
                <button
                  key={t.name}
                  type="button"
                  onClick={() => setSelectedToolName(t.name)}
                  className={`w-full text-left px-3 py-2 transition-colors flex items-start justify-between gap-2 min-w-0 ${
                    active ? 'bg-blue-50/80 border-l-2 border-l-blue-700' : 'hover:bg-slate-50 border-l-2 border-l-transparent'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-[11px] font-mono font-medium text-slate-900 truncate">
                      {t.name}
                    </div>
                    <div className="text-[10px] text-slate-500 mt-0.5 flex flex-wrap items-center gap-x-2">
                      <span>{t.service}</span>
                      <span className="font-mono">scope:{t.requiredScope}</span>
                    </div>
                  </div>
                  <div className="flex flex-col items-end gap-1 shrink-0">
                    <span
                      className={`text-[9px] font-mono px-1.5 py-0.5 rounded border ${
                        t.allowed
                          ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                          : 'bg-red-50 text-red-700 border-red-200'
                      }`}
                    >
                      {t.allowed ? 'ALLOW' : 'DENY'}
                    </span>
                    <span
                      className={`text-[9px] font-mono px-1.5 py-0.5 rounded ${
                        t.liveExecutable ? 'bg-blue-100 text-blue-800' : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {t.liveExecutable ? 'LIVE' : 'DOCKER'}
                    </span>
                  </div>
                </button>
              );
            })}
            {filteredTools.length === 0 && (
              <div className="p-4 text-xs text-slate-500 text-center">
                Žádný nástroj neodpovídá filtru.
              </div>
            )}
          </div>
        </div>

        {/* Right: Runner form, result & history */}
        <div className="lg:col-span-7 space-y-3 min-w-0">
          {selectedTool && (
            <section className="bg-white border border-slate-200 rounded-md p-3.5 space-y-3 min-w-0">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="text-xs font-mono font-bold text-slate-900 break-all">
                    {selectedTool.name}
                  </h3>
                  <p className="text-[11px] text-slate-600 mt-0.5">
                    Služba <span className="font-mono">{selectedTool.service}</span> · vyžaduje scope{' '}
                    <code className="font-mono text-slate-900">{selectedTool.requiredScope}</code> ·{' '}
                    {selectedTool.liveExecutable
                      ? 'Spustí se živě na serveru /api/v10 s SSRF ochranou.'
                      : 'Ověří RBAC na serveru (v plné podobě vyžaduje interní Docker MCP službu).'}
                  </p>
                </div>
                <span
                  className={`inline-flex items-center gap-1 text-[10px] font-mono px-2 py-0.5 rounded border shrink-0 ${
                    selectedTool.allowed
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      : 'bg-red-50 text-red-700 border-red-200'
                  }`}
                >
                  {selectedTool.allowed ? <ShieldCheck className="w-3 h-3" /> : <ShieldAlert className="w-3 h-3" />}
                  {selectedTool.allowed ? 'RBAC OK' : 'RBAC 403'}
                </span>
              </div>

              {/* Dynamic input */}
              {isIpTool ? (
                <div className="space-y-2">
                  <label className="block">
                    <span className="text-[10px] text-slate-600">Veřejná IPv4/IPv6 adresa (PTR lookup)</span>
                    <input
                      type="text"
                      value={ipArg}
                      onChange={(e) => setIpArg(e.target.value)}
                      placeholder="1.1.1.1"
                      className="mt-0.5 w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded"
                    />
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setIpArg('1.1.1.1');
                        void handleRun({ ip: '1.1.1.1' });
                      }}
                      className="px-2 py-1 text-[10px] font-mono bg-slate-100 hover:bg-slate-200 text-slate-800 rounded"
                    >
                      1.1.1.1
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIpArg('8.8.8.8');
                        void handleRun({ ip: '8.8.8.8' });
                      }}
                      className="px-2 py-1 text-[10px] font-mono bg-slate-100 hover:bg-slate-200 text-slate-800 rounded"
                    >
                      8.8.8.8
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIpArg('169.254.169.254');
                        void handleRun({ ip: '169.254.169.254' });
                      }}
                      className="px-2 py-1 text-[10px] font-mono bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 rounded"
                    >
                      Test SSRF: 169.254.169.254
                    </button>
                  </div>
                </div>
              ) : isDomainTool ? (
                <div className="space-y-2">
                  <label className="block">
                    <span className="text-[10px] text-slate-600">Veřejná doména</span>
                    <input
                      type="text"
                      value={domainArg}
                      onChange={(e) => setDomainArg(e.target.value)}
                      placeholder="example.org"
                      className="mt-0.5 w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded"
                    />
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {['example.org', 'cloudflare.com'].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => {
                          setDomainArg(preset);
                          void handleRun({ domain: preset });
                        }}
                        className="px-2 py-1 text-[10px] font-mono bg-slate-100 hover:bg-slate-200 text-slate-800 rounded"
                      >
                        {preset}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => {
                        setDomainArg('127.0.0.1');
                        void handleRun({ domain: '127.0.0.1' });
                      }}
                      className="px-2 py-1 text-[10px] font-mono bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 rounded"
                    >
                      Test SSRF: 127.0.0.1
                    </button>
                  </div>
                </div>
              ) : (
                <label className="block">
                  <span className="text-[10px] text-slate-600">JSON argumenty pro nástroj</span>
                  <textarea
                    rows={3}
                    value={customJsonArgs}
                    onChange={(e) => setCustomJsonArgs(e.target.value)}
                    className="mt-0.5 w-full px-2.5 py-1.5 text-[11px] font-mono border border-slate-300 rounded"
                  />
                </label>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  disabled={running}
                  onClick={() => void handleRun()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:bg-slate-400 rounded-md"
                >
                  <Play className="w-3.5 h-3.5" />
                  {running ? 'Volám /api/v10/mcp/call…' : 'Spustit nástroj'}
                </button>
                <button
                  type="button"
                  onClick={() => onOpenFile('src/server/nexusRoutes.ts')}
                  className="text-[10px] font-mono text-slate-500 hover:text-blue-700 hover:underline"
                >
                  Backend zdroj: nexusRoutes.ts
                </button>
              </div>
            </section>
          )}

          {/* Result panel */}
          <section className="bg-slate-950 border border-slate-800 rounded-md overflow-hidden min-w-0">
            <div className="px-3 py-2 border-b border-slate-800 flex items-center justify-between gap-2 text-[11px] font-mono text-slate-300">
              <div className="flex items-center gap-2 min-w-0">
                <Terminal className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                {activeResult ? (
                  <span className="truncate">
                    <span className={activeResult.ok ? 'text-emerald-400' : 'text-red-400'}>
                      HTTP {activeResult.status || 'ERR'}
                    </span>{' '}
                    · {activeResult.tool} · {activeResult.durationMs} ms
                  </span>
                ) : (
                  <span>Výstup /api/v10/mcp/call</span>
                )}
              </div>
              {activeResult && (
                <button
                  type="button"
                  onClick={() => void handleCopyResult()}
                  className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] text-slate-300 hover:text-white border border-slate-700 rounded shrink-0"
                >
                  {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  {copied ? 'Zkopírováno' : 'Kopírovat'}
                </button>
              )}
            </div>
            <pre className="p-3 text-[11px] font-mono text-slate-200 overflow-x-auto max-h-64 whitespace-pre-wrap break-words">
              {activeResult
                ? activeResult.responseText
                : 'Vyberte nástroj vlevo a klikněte na „Spustit nástroj“. Všechny OSINT požadavky jsou auditovány v PostgreSQL.'}
            </pre>
          </section>

          {/* Session execution history */}
          {history.length > 0 && (
            <section className="bg-white border border-slate-200 rounded-md p-3 space-y-1.5 min-w-0">
              <div className="text-[11px] font-semibold text-slate-900">
                Historie spuštění v této relaci ({history.length})
              </div>
              <div className="divide-y divide-slate-100 max-h-36 overflow-y-auto">
                {history.map((h) => (
                  <button
                    key={h.id}
                    type="button"
                    onClick={() => setActiveResult(h)}
                    className="w-full py-1.5 flex items-center justify-between gap-2 text-left text-[10px] font-mono hover:bg-slate-50 px-1 rounded"
                  >
                    <span className="truncate text-slate-800 min-w-0">
                      {h.timestamp} · {h.tool} ({h.target})
                    </span>
                    <span className={`shrink-0 ${h.ok ? 'text-emerald-700' : 'text-red-700'}`}>
                      {h.status} · {h.durationMs}ms
                    </span>
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
