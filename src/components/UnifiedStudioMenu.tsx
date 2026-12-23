import {
  Activity,
  Box,
  Download,
  Film,
  ListChecks,
  Plug,
  Puzzle,
  Radio,
  ShieldCheck,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';
import { useState } from 'react';
import { ZERO_KEY_ENDPOINT_PRESETS } from '../utils/manusStudioHelpers';
import { BUILTIN_SUPERPOWERS, loadSavedSuperPowers } from '../utils/superPowerEngine';

interface UnifiedStudioMenuProps {
  onClose: () => void;
  onInsertPrompt: (text: string) => void;
  onSelectEngineEndpoint?: (url: string, label: string) => void;
  onOpenAgentsStudio: () => void;
  onOpen3DStudio: () => void;
  onOpenVideoStudio: () => void;
  onDownloadAllZip: () => void;
}

type MenuTab = 'connectors' | 'lists' | 'plugins' | 'sse';

const SMART_PROMPT_LISTS = [
  {
    title: 'Bezpečnostní audit konfigurace (pasivní)',
    prompt: 'Proved pasivní audit docker-compose.yml a Caddyfile: zkontroluj hlavičky, limity paměti a princip nejmenších oprávnění.',
  },
  {
    title: 'Návrh MCP nástroje',
    prompt: 'Navrhni nový bezklíčový MCP tool pro pasivní kontrolu DNS/TLS a SSRF ochranu s ukázkou kódu.',
  },
  {
    title: 'Video Shorts scénář (9:16)',
    prompt: '/video Představení Autonomous Ship v10 a WebCodecs H.264 MP4 exportu (9:16, 4 scény)',
  },
  {
    title: '3D Vision koncepční scéna',
    prompt: 'Navrhni vizuální koncept a barevnou paletu pro real-time Three.js 3D scénu autonomní lodi.',
  },
  {
    title: 'Klonování a refaktoring workflow',
    prompt: 'Rozděl úkol na 3 fáze: Architekt, Validátor kódu a Výstupní dokumentace s RL kritikou.',
  },
];

const PASSIVE_OSINT_TOOLS = [
  'dns_lookup (A/AAAA/MX/TXT)',
  'tls_cert_inspect (pasivní metadata)',
  'http_security_headers',
  'robots_txt_check',
  'ptr_reverse_dns',
];

export function UnifiedStudioMenu({
  onClose,
  onInsertPrompt,
  onSelectEngineEndpoint,
  onOpenAgentsStudio,
  onOpen3DStudio,
  onOpenVideoStudio,
  onDownloadAllZip,
}: UnifiedStudioMenuProps) {
  const [tab, setTab] = useState<MenuTab>('connectors');
  const [sseLog, setSseLog] = useState<string[]>([]);
  const [probing, setProbing] = useState(false);

  const customPowers = loadSavedSuperPowers();
  const allPowers = [...BUILTIN_SUPERPOWERS, ...customPowers];

  const runLiveStreamProbe = () => {
    setProbing(true);
    const stamp = () => new Date().toLocaleTimeString('cs-CZ');
    setSseLog([`[${stamp()}] Připojuji se k real-time SSE streamu /api/v10/diagnostics/sse…`]);

    if (typeof EventSource === 'undefined') {
      setSseLog((prev) => [...prev, `[${stamp()}] EventSource není v tomto prostředí dostupný.`]);
      setProbing(false);
      return;
    }

    const es = new EventSource('/api/v10/diagnostics/sse');
    const append = (label: string, ev: Event) => {
      const msg = (ev as MessageEvent).data;
      setSseLog((prev) => [...prev, `[${stamp()}] event:${label} → ${msg}`]);
    };

    es.addEventListener('system', (ev) => append('system', ev));
    es.addEventListener('security', (ev) => append('security', ev));
    es.addEventListener('jwks', (ev) => append('jwks', ev));
    es.addEventListener('done', (ev) => {
      append('done', ev);
      es.close();
      setProbing(false);
    });
    es.onerror = () => {
      setSseLog((prev) => [...prev, `[${stamp()}] SSE spojení uzavřeno nebo nedostupné.`]);
      es.close();
      setProbing(false);
    };
  };

  return (
    <div
      aria-label="Univerzální menu konektorů, pluginů a SSE"
      className="border border-slate-200 bg-white rounded-2xl shadow-lg p-3 space-y-3"
    >
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
        <div className="flex flex-wrap items-center gap-1 text-[11px]">
          {(
            [
              { id: 'connectors', label: 'Konektory', icon: Plug },
              { id: 'lists', label: 'Smart Listy', icon: ListChecks },
              { id: 'plugins', label: 'Pluginy & SuperPowers', icon: Puzzle },
              { id: 'sse', label: 'SSE & OSINT (pasivní)', icon: Radio },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-medium transition-colors ${
                  tab === item.id
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                <Icon className="w-3 h-3" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Zavřít univerzální menu"
          className="p-1 text-slate-400 hover:text-slate-800 rounded"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {tab === 'connectors' && (
        <div className="space-y-2.5 text-[11px]">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {ZERO_KEY_ENDPOINT_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => {
                  onSelectEngineEndpoint?.(preset.url, preset.label);
                  onClose();
                }}
                className="text-left p-2.5 border border-slate-200 hover:border-blue-300 hover:bg-blue-50/50 rounded-xl transition-colors"
              >
                <div className="font-semibold text-slate-900">{preset.label}</div>
                <div className="font-mono text-[10px] text-slate-500 truncate">{preset.url}</div>
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-1.5 pt-1 border-t border-slate-100">
            <button
              type="button"
              onClick={() => {
                onOpenVideoStudio();
                onClose();
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 bg-slate-50 border border-slate-200 hover:bg-slate-100 rounded-lg text-slate-700"
            >
              <Film className="w-3 h-3 text-blue-700" />
              Video Factory (MP4)
            </button>
            <button
              type="button"
              onClick={() => {
                onOpen3DStudio();
                onClose();
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 bg-slate-50 border border-slate-200 hover:bg-slate-100 rounded-lg text-slate-700"
            >
              <Box className="w-3 h-3 text-blue-700" />
              3D Vision Studio
            </button>
            <button
              type="button"
              onClick={() => {
                onDownloadAllZip();
                onClose();
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-lg text-emerald-800 font-medium"
            >
              <Download className="w-3 h-3" />
              Stáhnout vše (.zip)
            </button>
          </div>
        </div>
      )}

      {tab === 'lists' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
          {SMART_PROMPT_LISTS.map((item) => (
            <button
              key={item.title}
              type="button"
              onClick={() => {
                onInsertPrompt(item.prompt);
                onClose();
              }}
              className="text-left p-2.5 border border-slate-200 hover:border-blue-300 hover:bg-blue-50/40 rounded-xl transition-colors"
            >
              <div className="text-[11px] font-semibold text-slate-900 flex items-center gap-1">
                <Sparkles className="w-3 h-3 text-blue-700 shrink-0" />
                <span className="truncate">{item.title}</span>
              </div>
              <div className="text-[10px] text-slate-500 line-clamp-2 mt-0.5">{item.prompt}</div>
            </button>
          ))}
        </div>
      )}

      {tab === 'plugins' && (
        <div className="space-y-2 text-[11px]">
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium text-slate-700">
              Aktivní SuperPowers ({allPowers.filter((p) => p.enabled).length}/{allPowers.length})
            </span>
            <button
              type="button"
              onClick={() => {
                onOpenAgentsStudio();
                onClose();
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-[10px] font-semibold text-white bg-slate-900 hover:bg-blue-700 rounded-lg"
            >
              <Zap className="w-3 h-3" />
              Otevřít Polymorp Studio
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-48 overflow-y-auto workbench-scroll">
            {allPowers.map((sp) => (
              <div
                key={sp.id}
                className="p-2 border border-slate-200 rounded-lg bg-slate-50 flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="font-semibold text-slate-800 truncate">{sp.title}</div>
                  <div className="font-mono text-[9px] text-slate-500">{sp.category}</div>
                </div>
                <span className={`text-[9px] font-mono ${sp.enabled ? 'text-emerald-700' : 'text-slate-400'}`}>
                  {sp.enabled ? 'ON' : 'OFF'}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'sse' && (
        <div className="space-y-2.5 text-[11px]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-slate-700">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" />
              <span>Pasivní MCP-OSINT a SSE diagnostika (bez ofenzivních nástrojů)</span>
            </div>
            <button
              type="button"
              disabled={probing}
              onClick={() => void runLiveStreamProbe()}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-[10px] font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-lg"
            >
              <Activity className="w-3 h-3" />
              {probing ? 'Testuji…' : 'Spustit SSE sondu'}
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {PASSIVE_OSINT_TOOLS.map((tool) => (
              <button
                key={tool}
                type="button"
                onClick={() => {
                  onInsertPrompt(`Spusť pasivní MCP kontrolu: ${tool} pro example.com`);
                  onClose();
                }}
                className="px-2 py-0.5 text-[10px] font-mono bg-slate-100 hover:bg-blue-50 text-slate-700 border border-slate-200 rounded"
              >
                {tool}
              </button>
            ))}
          </div>

          {sseLog.length > 0 && (
            <pre className="bg-slate-950 text-emerald-300 font-mono text-[10px] p-2.5 rounded-lg overflow-x-auto max-h-36">
              {sseLog.join('\n')}
            </pre>
          )}
        </div>
      )}
    </div>
  );
}
