import {
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Check,
  Copy,
  GitCompare,
  Save,
  ShieldCheck,
  Zap,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  BRAIN_MODES,
  DEFAULT_BRAIN_CONFIG,
  PROVIDER_TRICKS,
  TASK_TYPES,
  buildBifrostConfigJson,
  simulateBrainRoute,
  validateBifrostRouterConfig,
  type BrainConfig,
  type BrainProviderId,
  type BrainTaskType,
  type ReasoningEffort,
} from '../utils/brain';

interface BrainViewProps {
  currentBifrostJson: string;
  onApplyBifrostConfig: (json: string, mode: BrainConfig['mode']) => void;
  onOpenDiff: (path: string) => void;
}

const ALL_PROVIDER_IDS: BrainProviderId[] = ['ollama', 'vllm', 'llamacpp', 'localai', 'free_tier'];

function parseInitialConfig(rawJson: string): BrainConfig {
  try {
    const parsed = JSON.parse(rawJson) as Record<string, unknown>;
    const routing = (parsed.routing ?? {}) as Record<string, unknown>;
    const cb = (routing.circuit_breaker ?? {}) as Record<string, unknown>;
    const caching = (parsed.caching ?? {}) as Record<string, unknown>;
    const reasoning = (parsed.reasoning ?? {}) as Record<string, unknown>;
    const budget = (parsed.budget ?? {}) as Record<string, unknown>;
    const providers = (parsed.providers ?? {}) as Record<string, unknown>;

    const rawOrder = Array.isArray(routing.fallback_chain)
      ? routing.fallback_chain.filter((p): p is BrainProviderId =>
          ALL_PROVIDER_IDS.includes(p as BrainProviderId)
        )
      : [];
    const mergedOrder = Array.from(new Set([...rawOrder, ...ALL_PROVIDER_IDS]));
    const enabled = ALL_PROVIDER_IDS.filter((id) => id === 'ollama' || id in providers);
    const mode = BRAIN_MODES.some((m) => m.id === routing.mode)
      ? (routing.mode as BrainConfig['mode'])
      : DEFAULT_BRAIN_CONFIG.mode;
    const effort: ReasoningEffort =
      reasoning.default_effort === 'low' ||
      reasoning.default_effort === 'medium' ||
      reasoning.default_effort === 'high'
        ? reasoning.default_effort
        : DEFAULT_BRAIN_CONFIG.reasoningEffort;

    return {
      ...DEFAULT_BRAIN_CONFIG,
      mode,
      enabledProviders: enabled.length > 0 ? enabled : DEFAULT_BRAIN_CONFIG.enabledProviders,
      fallbackOrder: mergedOrder,
      promptCacheEnabled:
        typeof caching.prompt_cache_enabled === 'boolean'
          ? caching.prompt_cache_enabled
          : DEFAULT_BRAIN_CONFIG.promptCacheEnabled,
      cacheTtlSec:
        typeof caching.semantic_cache_ttl_sec === 'number'
          ? caching.semantic_cache_ttl_sec
          : DEFAULT_BRAIN_CONFIG.cacheTtlSec,
      prefixCacheKey:
        typeof caching.prefix_cache_key === 'string'
          ? caching.prefix_cache_key
          : DEFAULT_BRAIN_CONFIG.prefixCacheKey,
      reasoningEffort: effort,
      streamThoughts:
        typeof reasoning.stream_thoughts === 'boolean'
          ? reasoning.stream_thoughts
          : DEFAULT_BRAIN_CONFIG.streamThoughts,
      failureThreshold:
        typeof cb.failure_threshold === 'number'
          ? cb.failure_threshold
          : DEFAULT_BRAIN_CONFIG.failureThreshold,
      cooldownSec:
        typeof cb.cooldown_sec === 'number' ? cb.cooldown_sec : DEFAULT_BRAIN_CONFIG.cooldownSec,
      dailyTokenLimit:
        typeof budget.daily_token_limit === 'number'
          ? budget.daily_token_limit
          : DEFAULT_BRAIN_CONFIG.dailyTokenLimit,
      dailyCostLimitUsd:
        typeof budget.daily_cost_limit_usd === 'number'
          ? budget.daily_cost_limit_usd
          : DEFAULT_BRAIN_CONFIG.dailyCostLimitUsd,
    };
  } catch {
    return DEFAULT_BRAIN_CONFIG;
  }
}

export function BrainView({
  currentBifrostJson,
  onApplyBifrostConfig,
  onOpenDiff,
}: BrainViewProps) {
  const [config, setConfig] = useState<BrainConfig>(() => parseInitialConfig(currentBifrostJson));
  const [taskType, setTaskType] = useState<BrainTaskType>('coding');
  const [failedProviders, setFailedProviders] = useState<BrainProviderId[]>([]);
  const [budgetExceeded, setBudgetExceeded] = useState(false);
  const [copiedPayload, setCopiedPayload] = useState(false);
  const [appliedBanner, setAppliedBanner] = useState(false);

  const generatedJson = useMemo(() => buildBifrostConfigJson(config), [config]);
  const validationIssues = useMemo(
    () => validateBifrostRouterConfig(generatedJson, 'config/bifrost/config.json'),
    [generatedJson]
  );
  const simulation = useMemo(
    () => simulateBrainRoute(config, taskType, failedProviders, budgetExceeded),
    [config, taskType, failedProviders, budgetExceeded]
  );

  const isSyncedWithRepo = generatedJson.trim() === currentBifrostJson.trim();
  const payloadText = useMemo(
    () => JSON.stringify(simulation.requestPayload, null, 2),
    [simulation.requestPayload]
  );
  const errorCount = validationIssues.filter((i) => i.severity === 'error').length;
  const warningCount = validationIssues.filter((i) => i.severity === 'warning').length;

  const toggleProviderEnabled = (id: BrainProviderId) => {
    if (id === 'ollama') return;
    setConfig((prev) => {
      const exists = prev.enabledProviders.includes(id);
      const next = exists
        ? prev.enabledProviders.filter((p) => p !== id)
        : [...prev.enabledProviders, id];
      return { ...prev, enabledProviders: next };
    });
    setFailedProviders((prev) => prev.filter((p) => p !== id));
  };

  const moveProvider = (id: BrainProviderId, direction: -1 | 1) => {
    setConfig((prev) => {
      const idx = prev.fallbackOrder.indexOf(id);
      const targetIdx = idx + direction;
      if (idx === -1 || targetIdx < 0 || targetIdx >= prev.fallbackOrder.length) return prev;
      const next = [...prev.fallbackOrder];
      [next[idx], next[targetIdx]] = [next[targetIdx], next[idx]];
      return { ...prev, fallbackOrder: next };
    });
  };

  const toggleOutage = (id: BrainProviderId) => {
    setFailedProviders((prev) =>
      prev.includes(id) ? prev.filter((p) => p !== id) : [...prev, id]
    );
  };

  const handleApply = () => {
    onApplyBifrostConfig(generatedJson, config.mode);
    setAppliedBanner(true);
    window.setTimeout(() => setAppliedBanner(false), 3000);
  };

  const handleCopyPayload = async () => {
    try {
      await navigator.clipboard.writeText(payloadText);
      setCopiedPayload(true);
      window.setTimeout(() => setCopiedPayload(false), 2000);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-md px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-sm font-bold text-slate-900">
              Open-GenAI Brain · Bezklíčový BiFrost Router
            </h1>
            <span className="text-[11px] font-mono text-slate-500">
              http://bifrost:8080/v1
            </span>
          </div>
          <p className="text-xs text-slate-600 mt-0.5">
            100 % bez komerčních API klíčů — pouze self-hosted open-weight adaptéry (Ollama, vLLM, llama.cpp, LocalAI) a volitelný free-tier tunel.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 min-w-0 max-w-full">
          <span
            className={`inline-flex items-center gap-1 text-[11px] font-medium px-2 py-1 rounded border ${
              errorCount > 0
                ? 'bg-red-50 border-red-200 text-red-800'
                : warningCount > 0
                  ? 'bg-amber-50 border-amber-200 text-amber-800'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-800'
            }`}
          >
            {errorCount > 0 ? (
              <AlertTriangle className="w-3.5 h-3.5" />
            ) : (
              <ShieldCheck className="w-3.5 h-3.5" />
            )}
            <span>
              BiFrost: {errorCount} chyb · {warningCount} var.
            </span>
          </span>

          <button
            type="button"
            onClick={() => onOpenDiff('config/bifrost/config.json')}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md whitespace-nowrap"
          >
            <GitCompare className="w-3.5 h-3.5" />
            <span>Otevřít Diff</span>
          </button>

          <button
            type="button"
            onClick={handleApply}
            disabled={errorCount > 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:bg-slate-300 rounded-md whitespace-nowrap max-w-full"
          >
            {appliedBanner ? (
              <Check className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <Save className="w-3.5 h-3.5 shrink-0" />
            )}
            <span className="truncate">
              {appliedBanner
                ? 'Uloženo do config.json'
                : isSyncedWithRepo
                  ? 'Synchronizováno'
                  : 'Aplikovat do config/bifrost/config.json'}
            </span>
          </button>
        </div>
      </div>

      {/* BRAIN_MODE selector */}
      <section className="bg-white border border-slate-200 rounded-md p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
          <h2 className="text-xs font-semibold text-slate-900">
            Režim směrování — jedna proměnná{' '}
            <code className="font-mono text-blue-700">BRAIN_MODE</code>
          </h2>
          <span className="text-[11px] font-mono text-slate-500">
            BRAIN_MODE={config.mode}
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
          {BRAIN_MODES.map((m) => {
            const active = config.mode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => setConfig((prev) => ({ ...prev, mode: m.id }))}
                className={`text-left p-2.5 rounded-md border transition-colors ${
                  active
                    ? 'border-blue-700 bg-blue-50/70'
                    : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`text-xs font-mono font-semibold ${
                      active ? 'text-blue-800' : 'text-slate-900'
                    }`}
                  >
                    {m.label}
                  </span>
                  {active && <Check className="w-3.5 h-3.5 text-blue-700 shrink-0" />}
                </div>
                <p className="text-[11px] text-slate-600 mt-1 leading-snug">{m.summary}</p>
                <div className="text-[10px] font-medium text-slate-500 mt-1.5">{m.costProfile}</div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Main 2-column split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <div className="lg:col-span-5 space-y-4">
          <section className="bg-white border border-slate-200 rounded-md p-3.5 space-y-3">
            <h2 className="text-xs font-semibold text-slate-900">
              Adaptivní funkce a optimalizace inference
            </h2>

            <div className="border-t border-slate-100 pt-2.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label className="flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={config.promptCacheEnabled}
                    onChange={(e) =>
                      setConfig((prev) => ({ ...prev, promptCacheEnabled: e.target.checked }))
                    }
                    className="rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                  />
                  <span>1. Prefix &amp; Semantic Caching</span>
                </label>
                <span className="text-[10px] text-slate-500">vLLM · llama.cpp · BiFrost</span>
              </div>
              {config.promptCacheEnabled && (
                <div className="grid grid-cols-2 gap-2 pl-5">
                  <label className="block">
                    <span className="text-[10px] text-slate-500">Cache TTL (s)</span>
                    <input
                      type="number"
                      min={60}
                      max={3600}
                      step={60}
                      value={config.cacheTtlSec}
                      onChange={(e) =>
                        setConfig((prev) => ({
                          ...prev,
                          cacheTtlSec: Math.max(60, Number(e.target.value) || 300),
                        }))
                      }
                      className="mt-0.5 w-full px-2 py-1 text-xs font-mono border border-slate-300 rounded focus:outline-none focus:ring-1 focus:ring-blue-600"
                    />
                  </label>
                  <label className="block">
                    <span className="text-[10px] text-slate-500">Prefix cache key</span>
                    <input
                      type="text"
                      value={config.prefixCacheKey}
                      onChange={(e) =>
                        setConfig((prev) => ({ ...prev, prefixCacheKey: e.target.value }))
                      }
                      className="mt-0.5 w-full px-2 py-1 text-xs font-mono border border-slate-300 rounded focus:outline-none focus:ring-1 focus:ring-blue-600"
                    />
                  </label>
                </div>
              )}
            </div>

            <div className="border-t border-slate-100 pt-2.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-800">2. Reasoning / Thinking úroveň</span>
                <div className="inline-flex rounded border border-slate-300 overflow-hidden">
                  {(['low', 'medium', 'high'] as ReasoningEffort[]).map((level) => (
                    <button
                      key={level}
                      type="button"
                      onClick={() => setConfig((prev) => ({ ...prev, reasoningEffort: level }))}
                      className={`px-2 py-0.5 text-[11px] font-mono transition-colors ${
                        config.reasoningEffort === level
                          ? 'bg-blue-700 text-white font-semibold'
                          : 'bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {level}
                    </button>
                  ))}
                </div>
              </div>
              <label className="flex items-center gap-2 text-[11px] text-slate-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.streamThoughts}
                  onChange={(e) =>
                    setConfig((prev) => ({ ...prev, streamThoughts: e.target.checked }))
                  }
                  className="rounded border-slate-300 text-blue-700"
                />
                <span>
                  Normalizovaný stream (<code className="font-mono">&quot;thought&quot; | &quot;text&quot;</code>)
                </span>
              </label>
            </div>

            <div className="border-t border-slate-100 pt-2.5 space-y-2">
              <span className="text-xs font-medium text-slate-800 block">
                3. Failover, Circuit Breaker &amp; tokenový strop
              </span>
              <div className="grid grid-cols-2 gap-2">
                <label className="block">
                  <span className="text-[10px] text-slate-500">Chyby do otevření</span>
                  <input
                    type="number"
                    min={1}
                    max={10}
                    value={config.failureThreshold}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        failureThreshold: Math.max(1, Number(e.target.value) || 2),
                      }))
                    }
                    className="mt-0.5 w-full px-2 py-1 text-xs font-mono border border-slate-300 rounded focus:outline-none focus:ring-1 focus:ring-blue-600"
                  />
                </label>
                <label className="block">
                  <span className="text-[10px] text-slate-500">Cooldown (s)</span>
                  <input
                    type="number"
                    min={10}
                    max={1800}
                    step={10}
                    value={config.cooldownSec}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        cooldownSec: Math.max(10, Number(e.target.value) || 120),
                      }))
                    }
                    className="mt-0.5 w-full px-2 py-1 text-xs font-mono border border-slate-300 rounded focus:outline-none focus:ring-1 focus:ring-blue-600"
                  />
                </label>
                <label className="col-span-2 block">
                  <span className="text-[10px] text-slate-500">Denní limit tokenů (external opt-in)</span>
                  <input
                    type="number"
                    min={1000}
                    step={10000}
                    value={config.dailyTokenLimit}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        dailyTokenLimit: Math.max(1000, Number(e.target.value) || 500000),
                      }))
                    }
                    className="mt-0.5 w-full px-2 py-1 text-xs font-mono border border-slate-300 rounded focus:outline-none focus:ring-1 focus:ring-blue-600"
                  />
                </label>
              </div>
            </div>

            <div className="border-t border-slate-100 pt-2.5 space-y-1.5">
              <span className="text-xs font-medium text-slate-800 block">
                4. Strict JSON Schema &amp; MCP tool calling
              </span>
              <label className="flex items-center gap-2 text-[11px] text-slate-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.strictJsonSchema}
                  onChange={(e) =>
                    setConfig((prev) => ({ ...prev, strictJsonSchema: e.target.checked }))
                  }
                  className="rounded border-slate-300 text-blue-700"
                />
                <span>
                  Vynutit <code className="font-mono">response_format.json_schema.strict=true</code>
                </span>
              </label>
              <label className="flex items-center gap-2 text-[11px] text-slate-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.unifiedMcpTools}
                  onChange={(e) =>
                    setConfig((prev) => ({ ...prev, unifiedMcpTools: e.target.checked }))
                  }
                  className="rounded border-slate-300 text-blue-700"
                />
                <span>
                  Přikládat jednotné MCP nástroje (<code className="font-mono">tools</code>)
                </span>
              </label>
            </div>
          </section>

          <section className="bg-white border border-slate-200 rounded-md p-3.5">
            <div className="flex items-center justify-between gap-2 mb-2">
              <h2 className="text-xs font-semibold text-slate-900">
                Pořadí open-weight backendů
              </h2>
              <span className="text-[10px] text-slate-500">bez komerčních klíčů</span>
            </div>
            <div className="divide-y divide-slate-100">
              {config.fallbackOrder.map((id, idx) => {
                const info = PROVIDER_TRICKS.find((p) => p.id === id);
                if (!info) return null;
                const enabled = config.enabledProviders.includes(id);
                return (
                  <div key={id} className="py-2 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <input
                        type="checkbox"
                        checked={enabled}
                        disabled={id === 'ollama'}
                        onChange={() => toggleProviderEnabled(id)}
                        aria-label={`Povolit providera ${info.name}`}
                        className="rounded border-slate-300 text-blue-700 disabled:opacity-60"
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-slate-900 truncate">
                          {idx + 1}. {info.name}
                        </div>
                        <div className="text-[10px] font-mono text-slate-500 truncate">
                          {info.baseUrl} · {info.privacyClass}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => moveProvider(id, -1)}
                        disabled={idx === 0}
                        aria-label={`Posunout ${info.name} výš`}
                        className="p-1 text-slate-600 hover:bg-slate-100 disabled:opacity-30 rounded border border-slate-200"
                      >
                        <ArrowUp className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveProvider(id, 1)}
                        disabled={idx === config.fallbackOrder.length - 1}
                        aria-label={`Posunout ${info.name} níž`}
                        className="p-1 text-slate-600 hover:bg-slate-100 disabled:opacity-30 rounded border border-slate-200"
                      >
                        <ArrowDown className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>

        <div className="lg:col-span-7 space-y-4">
          <section className="bg-white border border-slate-200 rounded-md p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Zap className="w-3.5 h-3.5 text-blue-700" />
                <h2 className="text-xs font-semibold text-slate-900">
                  Simulátor směrování a Circuit Breaker failoveru
                </h2>
              </div>
              <span className="text-[10px] font-mono text-slate-500">
                zrcadlí OpenGenAIBrain.resolve_route()
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
              {TASK_TYPES.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTaskType(t.id)}
                  className={`px-2.5 py-1.5 rounded border text-left transition-colors ${
                    taskType === t.id
                      ? 'border-blue-700 bg-blue-50 text-blue-800'
                      : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <div className="text-[11px] font-semibold leading-tight">{t.label}</div>
                  <div className="text-[10px] text-slate-500 leading-tight mt-0.5 truncate">
                    {t.description}
                  </div>
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-1 text-[11px]">
              <span className="font-medium text-slate-700">Simulovat výpadek:</span>
              {ALL_PROVIDER_IDS.map((pid) => {
                const isDown = failedProviders.includes(pid);
                return (
                  <label key={pid} className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isDown}
                      onChange={() => toggleOutage(pid)}
                      className="rounded border-slate-300 text-red-600 focus:ring-red-500"
                    />
                    <span className={isDown ? 'text-red-700 font-semibold line-through' : 'text-slate-700'}>
                      {pid}
                    </span>
                  </label>
                );
              })}
              <label className="inline-flex items-center gap-1.5 cursor-pointer sm:ml-auto">
                <input
                  type="checkbox"
                  checked={budgetExceeded}
                  onChange={(e) => setBudgetExceeded(e.target.checked)}
                  className="rounded border-slate-300 text-amber-600 focus:ring-amber-500"
                />
                <span className={budgetExceeded ? 'text-amber-800 font-semibold' : 'text-slate-700'}>
                  Překročen tokenový limit
                </span>
              </label>
            </div>

            <div
              className={`rounded-md border px-3 py-2.5 space-y-2 ${
                simulation.budgetFallbackTriggered || simulation.allExternalUnavailable
                  ? 'bg-amber-50 border-amber-200'
                  : simulation.skippedProviders.length > 0
                    ? 'bg-blue-50 border-blue-200'
                    : 'bg-slate-50 border-slate-200'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs text-slate-700">
                  Aktivní model:{' '}
                  <code className="font-mono font-bold text-slate-900">
                    {simulation.primaryModel}
                  </code>
                </div>
                <span className="text-[10px] font-mono text-slate-600">
                  režim: {simulation.mode}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono">
                {simulation.activeChain.map((model, idx) => (
                  <span key={`${model}-${idx}`} className="inline-flex items-center gap-1.5">
                    <span
                      className={`px-2 py-0.5 rounded border ${
                        idx === 0
                          ? 'bg-slate-900 text-white border-slate-900 font-semibold'
                          : 'bg-white text-slate-700 border-slate-300'
                      }`}
                    >
                      {model}
                    </span>
                    {idx < simulation.activeChain.length - 1 && (
                      <ArrowRight className="w-3 h-3 text-slate-400" />
                    )}
                  </span>
                ))}
              </div>

              <p className="text-[11px] text-slate-700">{simulation.failoverNote}</p>
              <div className="text-[10px] font-mono text-slate-600 break-words">
                Aktivní zásady: {simulation.tricksEnabled.join(' · ')}
              </div>
            </div>
          </section>

          <section className="bg-slate-950 border border-slate-800 rounded-md overflow-hidden">
            <div className="px-3.5 py-2 border-b border-slate-800 flex items-center justify-between gap-2">
              <div className="text-[11px] font-mono text-slate-300 truncate">
                POST http://bifrost:8080/v1/chat/completions
              </div>
              <button
                type="button"
                onClick={handleCopyPayload}
                className="inline-flex items-center gap-1 px-2 py-1 text-[10px] font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 rounded border border-slate-700 shrink-0"
              >
                {copiedPayload ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                <span>{copiedPayload ? 'Zkopírováno' : 'Kopírovat JSON'}</span>
              </button>
            </div>
            <pre className="p-3.5 text-[11px] leading-relaxed text-slate-100 code-mono overflow-x-auto max-h-[320px]">
              {payloadText}
            </pre>
          </section>

          {validationIssues.length > 0 && (
            <section className="bg-white border border-red-200 rounded-md p-3 space-y-1.5">
              <h3 className="text-xs font-semibold text-red-800">Nálezy validátoru BiFrost</h3>
              {validationIssues.map((iss) => (
                <div key={iss.id} className="text-[11px] text-slate-700">
                  <span className="font-mono font-semibold text-red-700">{iss.code}:</span>{' '}
                  {iss.message}
                </div>
              ))}
            </section>
          )}
        </div>
      </div>

      <section className="bg-white border border-slate-200 rounded-md overflow-hidden">
        <div className="px-3.5 py-2.5 border-b border-slate-200 flex items-center justify-between gap-2">
          <h2 className="text-xs font-semibold text-slate-900">
            Přehled bezklíčových open-weight adaptérů přes BiFrost
          </h2>
          <span className="text-[10px] text-slate-500">
            nulová závislost na placených komerčních API
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[11px] border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <th className="py-2 px-3 font-semibold">Adaptér</th>
                <th className="py-2 px-3 font-semibold">Endpoint / Soukromí</th>
                <th className="py-2 px-3 font-semibold">Prefix / Cache</th>
                <th className="py-2 px-3 font-semibold">Reasoning</th>
                <th className="py-2 px-3 font-semibold">Schema &amp; MCP</th>
                <th className="py-2 px-3 font-semibold whitespace-nowrap">Cena</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {PROVIDER_TRICKS.map((p) => (
                <tr key={p.id} className="hover:bg-slate-50/70">
                  <td className="py-2 px-3 font-semibold text-slate-900 whitespace-nowrap">
                    {p.name}
                  </td>
                  <td className="py-2 px-3 font-mono text-[10px] text-slate-600 whitespace-nowrap">
                    {p.baseUrl}
                  </td>
                  <td className="py-2 px-3 font-mono text-[10px]">{p.cacheTrick}</td>
                  <td className="py-2 px-3 font-mono text-[10px]">{p.reasoningTrick}</td>
                  <td className="py-2 px-3">{p.schemaToolTrick}</td>
                  <td className="py-2 px-3 font-medium text-emerald-700 whitespace-nowrap">
                    {p.costLabel}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
