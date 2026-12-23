import {
  Activity,
  Archive,
  Check,
  Copy,
  Download,
  Globe,
  History,
  Network,
  RefreshCw,
  ShieldCheck,
  Wrench,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { ALL_PROJECT_FILES } from '../data/projectManifest';
import type { ProjectFile } from '../data/types';
import {
  buildAuditAutoFixPatch,
  buildDefenseAuditMarkdown,
  calculateCidrSubnet,
  downloadDefenseAuditZip,
  gradeDmarcSpf,
  gradeHttpHeaders,
  gradeJwtOffline,
  loadAuditHistory,
  runProjectSelfReflectionAudit,
  saveAuditHistoryEntry,
  type AuditHistoryEntry,
} from '../utils/cyberDefenseToolkit';

interface CyberDefenseMultiToolPanelProps {
  files?: ProjectFile[];
  overrides?: Record<string, string>;
  onApplyOverride?: (path: string, content: string) => void;
  onOpenFile?: (path: string) => void;
}

interface PassiveProbeResult {
  ok: boolean;
  url: string;
  hostname: string;
  tls: boolean;
  status: number;
  redirected: boolean;
  latencyMs: number;
  headers: Record<string, string>;
  rawHeadersText: string;
  checkedAt: string;
}

const DEFAULT_HEADERS = `Content-Security-Policy: default-src 'self'; object-src 'none'
Strict-Transport-Security: max-age=31536000; includeSubDomains
X-Content-Type-Options: nosniff
Referrer-Policy: no-referrer
Permissions-Policy: camera=(), microphone=(), geolocation=()`;

const DEFAULT_MAIL_TXT = `v=DMARC1; p=reject; rua=mailto:dmarc@example.org
v=spf1 include:_spf.example.org -all`;

const DEFAULT_SAMPLE_JWT =
  'eyJhbGciOiJSUzI1NiIsImtpZCI6Im5leHVzLXJzMjU2LTEiLCJ0eXAiOiJKV1QifQ.eyJzdWIiOiJjYXB0YWluIiwiaXNzIjoibmV4dXMtdjEwIiwiYXVkIjoibmV4dXMtYXBpIiwiaWF0IjoxNzY2NDgxNjAwLCJleHAiOjE3NjY0ODUyMDB9.signature-placeholder';

function downloadText(content: string, filename: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function CyberDefenseMultiToolPanel({
  files,
  overrides = {},
  onApplyOverride,
  onOpenFile,
}: CyberDefenseMultiToolPanelProps) {
  const [cidrInput, setCidrInput] = useState('10.10.0.0/24');
  const [allowPort, setAllowPort] = useState(443);
  const [jwtInput, setJwtInput] = useState(DEFAULT_SAMPLE_JWT);
  const [headersInput, setHeadersInput] = useState(DEFAULT_HEADERS);
  const [mailTxtInput, setMailTxtInput] = useState(DEFAULT_MAIL_TXT);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [sseLog, setSseLog] = useState<string[]>([]);
  const [sseBusy, setSseBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  // Passive SSRF-safe HTTP header & TLS probe state
  const [probeUrl, setProbeUrl] = useState('https://example.org');
  const [probeBusy, setProbeBusy] = useState(false);
  const [probeError, setProbeError] = useState<string | null>(null);
  const [probeResult, setProbeResult] = useState<PassiveProbeResult | null>(null);

  // Local-first audit history
  const [auditHistory, setAuditHistory] = useState<AuditHistoryEntry[]>(() => loadAuditHistory());

  const activeFiles = files && files.length > 0 ? files : ALL_PROJECT_FILES;

  const cidr = useMemo(() => calculateCidrSubnet(cidrInput, allowPort), [cidrInput, allowPort]);
  const jwtReport = useMemo(() => gradeJwtOffline(jwtInput), [jwtInput]);
  const headerReport = useMemo(() => gradeHttpHeaders(headersInput), [headersInput]);
  const mailReport = useMemo(() => gradeDmarcSpf(mailTxtInput), [mailTxtInput]);
  const selfReflection = useMemo(
    () => runProjectSelfReflectionAudit(activeFiles, overrides),
    [activeFiles, overrides]
  );

  const getFileContent = (path: string) =>
    overrides[path] ?? activeFiles.find((f) => f.path === path)?.content ?? '';

  const copySnippet = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1500);
    } catch {
      setNotice('Kopírování do schránky selhalo.');
    }
  };

  const handleSaveSnapshot = (note = 'Manuální audit') => {
    const next = saveAuditHistoryEntry({
      id: `audit_${Date.now().toString(36)}`,
      timestamp: new Date().toISOString(),
      score: selfReflection.score,
      grade: selfReflection.grade,
      passed: selfReflection.passed,
      warnings: selfReflection.warnings,
      failed: selfReflection.failed,
      note,
    });
    setAuditHistory(next);
    setNotice(`Snímek auditu uložen lokálně (${selfReflection.score}/100 · ${selfReflection.grade}).`);
  };

  const handleApplyAutoFix = (findingId: string, filePath: string, description: string, patchedContent: string) => {
    if (!onApplyOverride) return;
    onApplyOverride(filePath, patchedContent);
    const updatedReport = runProjectSelfReflectionAudit(activeFiles, {
      ...overrides,
      [filePath]: patchedContent,
    });
    setAuditHistory(
      saveAuditHistoryEntry({
        id: `fix_${Date.now().toString(36)}`,
        timestamp: new Date().toISOString(),
        score: updatedReport.score,
        grade: updatedReport.grade,
        passed: updatedReport.passed,
        warnings: updatedReport.warnings,
        failed: updatedReport.failed,
        note: `Auto-fix: ${findingId}`,
      })
    );
    setNotice(`${description} Nové skóre projektu: ${updatedReport.score}/100 (${updatedReport.grade}).`);
  };

  const handlePassiveProbe = async () => {
    const trimmed = probeUrl.trim();
    if (!trimmed) return;
    setProbeBusy(true);
    setProbeError(null);
    try {
      const resp = await fetch('/api/v10/diagnostics/passive-probe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: trimmed }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setProbeError(data?.error || `HTTP ${resp.status}`);
        setProbeResult(null);
        return;
      }
      setProbeResult(data as PassiveProbeResult);
    } catch {
      setProbeError('Nepodařilo se kontaktovat lokální diagnostický endpoint.');
      setProbeResult(null);
    } finally {
      setProbeBusy(false);
    }
  };

  const handleRunSseDiagnostics = () => {
    setSseBusy(true);
    const stamp = () => new Date().toLocaleTimeString('cs-CZ');
    setSseLog([`[${stamp()}] Spouštím pasivní SSE stream /api/v10/diagnostics/sse…`]);
    if (typeof EventSource === 'undefined') {
      setSseLog((prev) => [...prev, `[${stamp()}] EventSource není podporován.`]);
      setSseBusy(false);
      return;
    }
    const es = new EventSource('/api/v10/diagnostics/sse');
    const onEvt = (name: string) => (ev: Event) => {
      const data = (ev as MessageEvent).data;
      setSseLog((prev) => [...prev, `[${stamp()}] ${name}: ${data}`]);
    };
    es.addEventListener('system', onEvt('system'));
    es.addEventListener('security', onEvt('security'));
    es.addEventListener('jwks', onEvt('jwks'));
    es.addEventListener('done', (ev) => {
      onEvt('done')(ev);
      es.close();
      setSseBusy(false);
    });
    es.onerror = () => {
      setSseLog((prev) => [...prev, `[${stamp()}] SSE stream ukončen.`]);
      es.close();
      setSseBusy(false);
    };
  };

  const bundlePayload = {
    cidr,
    jwt: jwtReport,
    headers: headerReport,
    mail: mailReport,
    selfReflection,
  };

  return (
    <div className="space-y-4 min-w-0">
      {/* Header + Export Bar */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-0.5 min-w-0">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Network className="w-4 h-4 text-blue-700" />
              <span>Defenzivní CyberNetworking &amp; Self-Reflection Multi-Tool</span>
            </div>
            <p className="text-[11px] text-slate-600">
              Lokální pasivní nástroje bez nutnosti databáze: CIDR &amp; firewall pravidla, offline JWT / CSP / HSTS / DMARC hodnocení,
              audit projektu s opravami na 1 klik, pasivní SSRF-chráněná kontrola hlaviček a historie skóre.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => handleSaveSnapshot()}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-lg"
            >
              <History className="w-3 h-3" />
              Uložit snímek
            </button>
            <button
              type="button"
              onClick={() => {
                downloadText(buildDefenseAuditMarkdown(bundlePayload), 'defense-audit-report.md', 'text/markdown;charset=utf-8');
                setNotice('Stažen defense-audit-report.md.');
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg"
            >
              <Download className="w-3 h-3" />
              Report MD
            </button>
            <button
              type="button"
              onClick={() => {
                downloadText(JSON.stringify(bundlePayload, null, 2), 'defense-audit-report.json', 'application/json;charset=utf-8');
                setNotice('Stažen defense-audit-report.json.');
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg"
            >
              <Download className="w-3 h-3" />
              Report JSON
            </button>
            <button
              type="button"
              onClick={() => {
                void downloadDefenseAuditZip(bundlePayload).then((fn) => setNotice(`Stažen ZIP balíček ${fn} (+ SHA256SUMS.txt).`));
              }}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-[11px] font-semibold bg-slate-900 hover:bg-blue-700 text-white rounded-lg"
            >
              <Archive className="w-3 h-3" />
              Export ZIP
            </button>
          </div>
        </div>

        {notice && (
          <div className="px-3 py-1.5 text-[11px] rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-900">
            {notice}
          </div>
        )}
      </section>

      {/* Self-Reflection Security Audit of Project ZIP with One-Click Auto-Fix */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
            <ShieldCheck className="w-4 h-4 text-emerald-700" />
            <span>Sebereflexní bezpečnostní audit projektu ({selfReflection.filesScanned} souborů)</span>
          </div>
          <span className="text-xs font-mono font-bold text-emerald-700">
            {selfReflection.score}/100 · známka {selfReflection.grade} ({selfReflection.passed} OK / {selfReflection.warnings} WARN / {selfReflection.failed} FAIL)
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
          {selfReflection.findings.map((f) => {
            const patch = onApplyOverride ? buildAuditAutoFixPatch(f, getFileContent(f.filePath)) : null;
            return (
              <div key={f.id} className="border border-slate-200 rounded-lg p-2.5 text-[11px] space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900 truncate">{f.title}</span>
                  <span
                    className={`font-mono text-[10px] px-1.5 py-0.5 rounded shrink-0 ${
                      f.status === 'pass'
                        ? 'bg-emerald-50 text-emerald-700'
                        : f.status === 'warn'
                          ? 'bg-amber-50 text-amber-800'
                          : 'bg-red-50 text-red-700'
                    }`}
                  >
                    {f.status.toUpperCase()}
                  </span>
                </div>
                <div className="text-slate-600">{f.recommendation}</div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono text-slate-500 pt-0.5">
                  <span>{f.filePath}</span>
                  <div className="flex items-center gap-2">
                    {patch && (
                      <button
                        type="button"
                        onClick={() =>
                          handleApplyAutoFix(patch.findingId, patch.filePath, patch.description, patch.patchedContent)
                        }
                        className="inline-flex items-center gap-1 px-2 py-0.5 font-sans font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded"
                      >
                        <Wrench className="w-2.5 h-2.5" />
                        Opravit 1 klikem
                      </button>
                    )}
                    {onOpenFile && f.filePath.includes('.') && (
                      <button type="button" onClick={() => onOpenFile(f.filePath)} className="text-blue-700 hover:underline">
                        Otevřít soubor
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {auditHistory.length > 0 && (
          <div className="pt-2 border-t border-slate-100 space-y-1.5">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Lokální historie skóre ({auditHistory.length})
            </div>
            <div className="flex flex-wrap gap-1.5">
              {auditHistory.slice(0, 8).map((entry) => (
                <div
                  key={entry.id}
                  className="px-2 py-1 rounded-md border border-slate-200 bg-slate-50 text-[10px] font-mono text-slate-700"
                  title={entry.note}
                >
                  <span className="font-bold text-slate-900">{entry.score}/100 ({entry.grade})</span>
                  <span className="text-slate-400 mx-1">·</span>
                  <span>{entry.note}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Passive SSRF-Safe HTTP Header & TLS Probe */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
            <Globe className="w-4 h-4 text-blue-700" />
            <span>Pasivní SSRF-chráněná kontrola HTTP hlaviček &amp; TLS</span>
          </div>
          <span className="text-[10px] font-mono text-slate-500">
            HEAD/headers only · blokuje RFC1918, loopback i metadata IP
          </span>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="url"
            value={probeUrl}
            onChange={(e) => setProbeUrl(e.target.value)}
            placeholder="https://example.org"
            className="flex-1 px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-lg"
          />
          <button
            type="button"
            disabled={probeBusy || !probeUrl.trim()}
            onClick={() => void handlePassiveProbe()}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold text-white bg-slate-900 hover:bg-blue-700 disabled:opacity-50 rounded-lg shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${probeBusy ? 'animate-spin' : ''}`} />
            {probeBusy ? 'Kontroluji…' : 'Zkontrolovat hlavičky'}
          </button>
        </div>

        {probeError && (
          <div className="text-[11px] text-red-800 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
            {probeError}
          </div>
        )}

        {probeResult && (
          <div className="space-y-2 text-[11px]">
            <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg font-mono">
              <div className="flex flex-wrap items-center gap-2">
                <span className={probeResult.tls ? 'text-emerald-700 font-bold' : 'text-amber-700 font-bold'}>
                  {probeResult.tls ? 'TLS (HTTPS)' : 'HTTP (bez TLS)'}
                </span>
                <span className="text-slate-400">·</span>
                <span>HTTP {probeResult.status}{probeResult.redirected ? ' (redirect)' : ''}</span>
                <span className="text-slate-400">·</span>
                <span>{probeResult.latencyMs} ms</span>
              </div>
              {probeResult.rawHeadersText && (
                <button
                  type="button"
                  onClick={() => {
                    setHeadersInput(probeResult.rawHeadersText);
                    setNotice(`Hlavičky z ${probeResult.hostname} načteny do offline CSP/HSTS graderu.`);
                  }}
                  className="text-blue-700 hover:underline font-sans font-semibold"
                >
                  Načíst hlavičky do graderu
                </button>
              )}
            </div>
            {Object.keys(probeResult.headers).length > 0 ? (
              <pre className="bg-slate-950 text-slate-100 font-mono text-[10px] p-2.5 rounded-lg overflow-x-auto">
                {Object.entries(probeResult.headers)
                  .map(([k, v]) => `${k}: ${v}`)
                  .join('\n')}
              </pre>
            ) : (
              <div className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                Cílový server nevrátil žádné ze sledovaných bezpečnostních hlaviček.
              </div>
            )}
          </div>
        )}
      </section>

      {/* CIDR Subnet & Firewall Rule Calculator */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <h3 className="text-xs font-bold text-slate-900">CIDR / Podsítě &amp; Generátor defenzivních firewall pravidel</h3>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <label className="sm:col-span-2 block">
            <span className="text-[11px] text-slate-600">IPv4 CIDR rozsah</span>
            <input
              type="text"
              value={cidrInput}
              onChange={(e) => setCidrInput(e.target.value)}
              placeholder="10.10.0.0/24"
              className="mt-0.5 w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-lg"
            />
          </label>
          <label className="block">
            <span className="text-[11px] text-slate-600">Povolený TCP port</span>
            <input
              type="number"
              min={1}
              max={65535}
              value={allowPort}
              onChange={(e) => setAllowPort(Number(e.target.value))}
              className="mt-0.5 w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-lg"
            />
          </label>
        </div>

        {!cidr.valid ? (
          <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-2.5">
            {cidr.error}
          </div>
        ) : (
          <div className="space-y-2.5">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] font-mono">
              <div className="p-2 bg-slate-50 rounded-lg border border-slate-200">
                <div className="text-[10px] text-slate-500">Síť / Maska</div>
                <div className="font-semibold text-slate-900">{cidr.normalizedCidr}</div>
                <div className="text-[10px] text-slate-600">{cidr.netmask}</div>
              </div>
              <div className="p-2 bg-slate-50 rounded-lg border border-slate-200">
                <div className="text-[10px] text-slate-500">Broadcast / Wildcard</div>
                <div className="font-semibold text-slate-900">{cidr.broadcastAddress}</div>
                <div className="text-[10px] text-slate-600">{cidr.wildcardMask}</div>
              </div>
              <div className="p-2 bg-slate-50 rounded-lg border border-slate-200">
                <div className="text-[10px] text-slate-500">Rozsah hostů</div>
                <div className="font-semibold text-slate-900 truncate">
                  {cidr.firstUsableHost}–{cidr.lastUsableHost}
                </div>
                <div className="text-[10px] text-slate-600">{cidr.usableHosts} použitelných</div>
              </div>
              <div className="p-2 bg-slate-50 rounded-lg border border-slate-200">
                <div className="text-[10px] text-slate-500">Klasifikace</div>
                <div className="font-semibold text-blue-700">{cidr.classification}</div>
                <div className="text-[10px] text-slate-600">{cidr.totalAddresses} celkem</div>
              </div>
            </div>

            {(
              [
                { id: 'caddy', label: 'Caddyfile allowlist', value: cidr.caddyAllowRule },
                { id: 'ufw', label: 'UFW pravidlo', value: cidr.ufwRule },
                { id: 'nft', label: 'nftables pravidlo', value: cidr.nftablesRule },
              ] as const
            ).map((s) => (
              <div key={s.id} className="space-y-1">
                <div className="flex items-center justify-between text-[10px] font-medium text-slate-600">
                  <span>{s.label}</span>
                  <button
                    type="button"
                    onClick={() => void copySnippet(s.id, s.value)}
                    className="inline-flex items-center gap-1 text-blue-700 hover:underline"
                  >
                    {copiedId === s.id ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    {copiedId === s.id ? 'Zkopírováno' : 'Kopírovat'}
                  </button>
                </div>
                <pre className="bg-slate-950 text-slate-100 font-mono text-[10px] p-2.5 rounded-lg overflow-x-auto">
                  {s.value}
                </pre>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Offline Graders: JWT + HTTP Headers/CSP + DMARC/SPF */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
        <section className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-2.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-slate-900">Offline JWT Grader</span>
            <span className="font-mono text-[11px] font-bold text-blue-700">
              {jwtReport.score}/100 ({jwtReport.grade})
            </span>
          </div>
          <textarea
            rows={4}
            value={jwtInput}
            onChange={(e) => setJwtInput(e.target.value)}
            className="w-full px-2.5 py-1.5 text-[10px] font-mono border border-slate-300 rounded-lg"
          />
          <div className="space-y-1 text-[10px]">
            {jwtReport.checks.map((c) => (
              <div key={c.id} className={c.status === 'fail' ? 'text-red-700' : c.status === 'warn' ? 'text-amber-800' : 'text-emerald-700'}>
                [{c.status.toUpperCase()}] {c.label}: {c.detail}
              </div>
            ))}
          </div>
        </section>

        <section className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-2.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-slate-900">CSP / HSTS / Hlavičky</span>
            <span className="font-mono text-[11px] font-bold text-blue-700">
              {headerReport.score}/100 ({headerReport.grade})
            </span>
          </div>
          <textarea
            rows={4}
            value={headersInput}
            onChange={(e) => setHeadersInput(e.target.value)}
            className="w-full px-2.5 py-1.5 text-[10px] font-mono border border-slate-300 rounded-lg"
          />
          <div className="space-y-1 text-[10px]">
            {headerReport.checks.map((c) => (
              <div key={c.id} className={c.status === 'fail' ? 'text-red-700' : c.status === 'warn' ? 'text-amber-800' : 'text-emerald-700'}>
                [{c.status.toUpperCase()}] {c.label}: {c.detail}
              </div>
            ))}
          </div>
        </section>

        <section className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-2.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-slate-900">DMARC &amp; SPF Grader</span>
            <span className="font-mono text-[11px] font-bold text-blue-700">
              {mailReport.score}/100 ({mailReport.grade})
            </span>
          </div>
          <textarea
            rows={4}
            value={mailTxtInput}
            onChange={(e) => setMailTxtInput(e.target.value)}
            className="w-full px-2.5 py-1.5 text-[10px] font-mono border border-slate-300 rounded-lg"
          />
          <div className="space-y-1 text-[10px]">
            {mailReport.checks.map((c) => (
              <div key={c.id} className={c.status === 'fail' ? 'text-red-700' : c.status === 'warn' ? 'text-amber-800' : 'text-emerald-700'}>
                [{c.status.toUpperCase()}] {c.label}: {c.detail}
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Real-time Defensive SSE Stream Diagnostics */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
            <Activity className="w-4 h-4 text-blue-700" />
            <span>Volitelný pasivní serverový SSE stream (/api/v10/diagnostics/sse)</span>
          </div>
          <button
            type="button"
            disabled={sseBusy}
            onClick={handleRunSseDiagnostics}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-lg"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${sseBusy ? 'animate-spin' : ''}`} />
            {sseBusy ? 'Streamuji…' : 'Spustit SSE diagnostiku'}
          </button>
        </div>
        {sseLog.length > 0 && (
          <pre className="bg-slate-950 text-emerald-300 font-mono text-[10px] p-3 rounded-lg overflow-x-auto max-h-44">
            {sseLog.join('\n')}
          </pre>
        )}
      </section>
    </div>
  );
}
