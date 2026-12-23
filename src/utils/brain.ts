import type { ValidationIssue } from './workbench';

export type BrainMode = 'local_only' | 'hybrid_cascade' | 'task_router' | 'free_tier_first';
export type BrainTaskType = 'triage' | 'reasoning' | 'coding' | 'structured';
export type ReasoningEffort = 'low' | 'medium' | 'high';
export type BrainProviderId = 'ollama' | 'vllm' | 'llamacpp' | 'localai' | 'free_tier';

export interface BrainConfig {
  mode: BrainMode;
  enabledProviders: BrainProviderId[];
  fallbackOrder: BrainProviderId[];
  promptCacheEnabled: boolean;
  cacheTtlSec: number;
  prefixCacheKey: string;
  reasoningEffort: ReasoningEffort;
  streamThoughts: boolean;
  failureThreshold: number;
  cooldownSec: number;
  dailyTokenLimit: number;
  dailyCostLimitUsd: number;
  strictJsonSchema: boolean;
  unifiedMcpTools: boolean;
}

export interface BrainModeMeta {
  id: BrainMode;
  label: string;
  summary: string;
  costProfile: string;
}

export interface BrainTaskMeta {
  id: BrainTaskType;
  label: string;
  description: string;
}

export interface ProviderTrickInfo {
  id: BrainProviderId;
  name: string;
  envVar: string;
  baseUrl: string;
  models: string[];
  defaultModel: string;
  privacyClass: string;
  cacheTrick: string;
  reasoningTrick: string;
  schemaToolTrick: string;
  costLabel: string;
}

export interface BrainSimulationResult {
  mode: BrainMode;
  taskType: BrainTaskType;
  plannedChain: string[];
  activeChain: string[];
  skippedProviders: string[];
  primaryModel: string;
  primaryProvider: BrainProviderId;
  budgetFallbackTriggered: boolean;
  allExternalUnavailable: boolean;
  tricksEnabled: string[];
  failoverNote: string;
  requestPayload: Record<string, unknown>;
}

export const BRAIN_MODES: BrainModeMeta[] = [
  {
    id: 'local_only',
    label: 'local_only',
    summary: '100 % lokální Ollama bez jakéhokoli externího provozu a bez API klíčů.',
    costProfile: '$0 · max soukromí',
  },
  {
    id: 'hybrid_cascade',
    label: 'hybrid_cascade',
    summary: 'Nejprve Ollama; vLLM, llama.cpp, LocalAI a volitelný free-tier tunel jen při výpadku.',
    costProfile: '$0 · vysoká dostupnost',
  },
  {
    id: 'task_router',
    label: 'task_router',
    summary: 'Směruje podle úlohy: triage Ollama, reasoning/coding vLLM, JSON llama.cpp/LocalAI.',
    costProfile: '$0 · vyvážený výkon',
  },
  {
    id: 'free_tier_first',
    label: 'free_tier_first',
    summary: 'Preferuje vzdálený GPU tunel (Kaggle 2× T4 / Cloudflare / free-tier) s pádem zpět na Ollamu.',
    costProfile: '$0 · max VRAM zdarma',
  },
];

export const TASK_TYPES: BrainTaskMeta[] = [
  {
    id: 'triage',
    label: 'Triage & Chat',
    description: 'Rychlá klasifikace a krátká odpověď.',
  },
  {
    id: 'reasoning',
    label: 'Reasoning',
    description: 'Hluboké uvažování, plánování a audit rizik.',
  },
  {
    id: 'coding',
    label: 'Coding',
    description: 'Refaktor, generování kódu a MCP pluginy.',
  },
  {
    id: 'structured',
    label: 'Structured JSON',
    description: 'Přísný JSON výstup a MCP tool calling.',
  },
];

export const PROVIDER_TRICKS: ProviderTrickInfo[] = [
  {
    id: 'ollama',
    name: 'Ollama (Lokální)',
    envVar: 'local-no-key',
    baseUrl: 'http://ollama:11434',
    models: ['qwen3.5:latest', 'gemma4:e4b', 'bge-m3'],
    defaultModel: 'ollama/qwen3.5:latest',
    privacyClass: 'local-only',
    cacheTrick: 'KV cache v lokální RAM / VRAM',
    reasoningTrick: 'Stream reasoning_content (Qwen3.5)',
    schemaToolTrick: 'JSON Schema + MCP tools',
    costLabel: '0 Kč (lokální)',
  },
  {
    id: 'vllm',
    name: 'vLLM (Self-hosted GPU)',
    envVar: 'local-no-key',
    baseUrl: 'http://vllm-core:8000/v1',
    models: ['Qwen/Qwen3.8-27B', 'deepseek-ai/DeepSeek-R1-Distill-Qwen-14B'],
    defaultModel: 'vllm/Qwen/Qwen3.8-27B',
    privacyClass: 'local-only',
    cacheTrick: 'Automatic Prefix Caching (PagedAttention)',
    reasoningTrick: 'DeepSeek-R1 <think> → reasoning_content',
    schemaToolTrick: 'Guided JSON Schema decoding',
    costLabel: '0 Kč (vlastní GPU)',
  },
  {
    id: 'llamacpp',
    name: 'llama.cpp (CPU / GGUF)',
    envVar: 'local-no-key',
    baseUrl: 'http://llamacpp:8080/v1',
    models: ['local-gguf', 'qwen2.5-coder-7b-q4'],
    defaultModel: 'llamacpp/qwen2.5-coder-7b-q4',
    privacyClass: 'local-only',
    cacheTrick: 'Slot prompt caching (cache_prompt)',
    reasoningTrick: 'Normalized SSE thought streaming',
    schemaToolTrick: 'GBNF grammar / strict json_schema',
    costLabel: '0 Kč (CPU / Metal)',
  },
  {
    id: 'localai',
    name: 'LocalAI (All-in-One)',
    envVar: 'local-no-key',
    baseUrl: 'http://localai:8080/v1',
    models: ['qwen2.5-7b-instruct', 'bge-m3'],
    defaultModel: 'localai/qwen2.5-7b-instruct',
    privacyClass: 'local-only',
    cacheTrick: 'BiFrost semantic cache vrstva',
    reasoningTrick: 'reasoning_effort passthrough',
    schemaToolTrick: 'OpenAI-compat function calling',
    costLabel: '0 Kč (self-hosted)',
  },
  {
    id: 'free_tier',
    name: 'Free-tier / GPU tunel',
    envVar: 'env.FREE_TIER_API_KEY',
    baseUrl: 'env.FREE_TIER_BASE_URL',
    models: ['qwen3.5:14b', 'meta-llama/llama-3.3-70b-instruct:free'],
    defaultModel: 'free_tier/qwen3.5:14b',
    privacyClass: 'external-opt-in',
    cacheTrick: 'prompt_cache_key + BiFrost semantic cache',
    reasoningTrick: 'stream reasoning_content / thinking',
    schemaToolTrick: 'response_format json_schema + tools',
    costLabel: '0 Kč (tunel / free tier)',
  },
];

export const DEFAULT_BRAIN_CONFIG: BrainConfig = {
  mode: 'hybrid_cascade',
  enabledProviders: ['ollama', 'vllm', 'llamacpp', 'localai', 'free_tier'],
  fallbackOrder: ['ollama', 'vllm', 'llamacpp', 'localai', 'free_tier'],
  promptCacheEnabled: true,
  cacheTtlSec: 300,
  prefixCacheKey: 'ship-v10-system',
  reasoningEffort: 'medium',
  streamThoughts: true,
  failureThreshold: 2,
  cooldownSec: 120,
  dailyTokenLimit: 500000,
  dailyCostLimitUsd: 0.0,
  strictJsonSchema: true,
  unifiedMcpTools: true,
};

const VALID_MODES = new Set<string>(['local_only', 'hybrid_cascade', 'task_router', 'free_tier_first']);
const VALID_EFFORTS = new Set<string>(['low', 'medium', 'high']);

const TASK_MODELS = {
  ollama: 'ollama/qwen3.5:latest',
  vllm: 'vllm/Qwen/Qwen3.8-27B',
  llamacpp: 'llamacpp/qwen2.5-coder-7b-q4',
  localai: 'localai/qwen2.5-7b-instruct',
  free_tier: 'free_tier/qwen3.5:14b',
} as const;

function providerOfModel(model: string): BrainProviderId {
  const prefix = model.split('/', 1)[0];
  if (prefix === 'vllm' || prefix === 'llamacpp' || prefix === 'localai' || prefix === 'free_tier') {
    return prefix;
  }
  return 'ollama';
}

export function buildBifrostConfigJson(config: BrainConfig): string {
  const activeProviders = config.fallbackOrder.filter((id) => config.enabledProviders.includes(id));
  const fallbackChain = activeProviders.includes('ollama')
    ? activeProviders
    : ['ollama' as BrainProviderId, ...activeProviders];

  const providersObj: Record<string, unknown> = {};

  for (const id of fallbackChain) {
    const info = PROVIDER_TRICKS.find((p) => p.id === id);
    if (!info) continue;
    providersObj[id] = {
      keys: [
        {
          value: info.envVar,
          models: info.models,
          weight: 1.0,
        },
      ],
      network_config: {
        base_url: info.baseUrl,
      },
    };
  }

  const obj = {
    $schema: 'https://www.getbifrost.ai/schema',
    description:
      'BiFrost v2.9.1: bezklíčové OpenAI-kompatibilní proxy pro Ollama, llama.cpp, vLLM, LocalAI a volitelný free-tier tunel.',
    client: {
      enable_logging: true,
      allow_direct_api_key: false,
      enforce_auth_on_inference: false,
    },
    governance: {
      auth_config: {
        is_enabled: true,
        admin_username: 'env.BIFROST_ADMIN_USERNAME',
        admin_password: 'env.BIFROST_ADMIN_PASSWORD',
      },
    },
    routing: {
      mode: config.mode,
      fallback_chain: fallbackChain,
      circuit_breaker: {
        failure_threshold: Math.max(1, Math.round(config.failureThreshold)),
        cooldown_sec: Math.max(10, Math.round(config.cooldownSec)),
      },
    },
    caching: {
      prompt_cache_enabled: config.promptCacheEnabled,
      prefix_cache_key: config.prefixCacheKey.trim() || 'ship-v10-system',
      semantic_cache_ttl_sec: Math.max(60, Math.round(config.cacheTtlSec)),
    },
    reasoning: {
      default_effort: config.reasoningEffort,
      stream_thoughts: config.streamThoughts,
    },
    budget: {
      daily_token_limit: Math.max(1000, Math.round(config.dailyTokenLimit)),
      daily_cost_limit_usd: Number(Math.max(0, config.dailyCostLimitUsd).toFixed(2)),
      fallback_on_exceeded: 'ollama',
    },
    providers: providersObj,
    mcp: {
      client_configs: [
        {
          name: 'osint',
          connection_type: 'http',
          connection_string: 'http://mcp-osint:8095/mcp',
          auth_type: 'none',
          tools_to_execute: ['*'],
        },
      ],
    },
  };

  return `${JSON.stringify(obj, null, 2)}\n`;
}

export function buildSampleRequestPayload(
  config: BrainConfig,
  model: string,
  taskType: BrainTaskType
): Record<string, unknown> {
  const provider = providerOfModel(model);
  const payload: Record<string, unknown> = {
    model,
    messages: [
      {
        role: 'system',
        content: 'Jsi autonomní orchestrátor PAVELAI NEXUS V10. Používej jen bezpečné lokální/MCP nástroje.',
      },
      {
        role: 'user',
        content:
          taskType === 'coding'
            ? 'Navrhni patch pro timeout v mcp-runner.'
            : taskType === 'reasoning'
              ? 'Vyhodnoť bezpečnostní riziko expozice portu 8080.'
              : taskType === 'structured'
                ? 'Vrať strukturovaný seznam aktivních kontrol.'
                : 'Zhodnoť stav clusteru jednou větou.',
      },
    ],
    stream: config.streamThoughts,
  };

  if (config.promptCacheEnabled) {
    payload.prompt_cache_key = config.prefixCacheKey.trim() || 'ship-v10-system';
    if (provider === 'llamacpp') {
      payload.extra_body = {
        ...((payload.extra_body as Record<string, unknown> | undefined) ?? {}),
        cache_prompt: true,
      };
    } else if (provider === 'vllm') {
      payload.extra_body = {
        ...((payload.extra_body as Record<string, unknown> | undefined) ?? {}),
        enable_prefix_caching: true,
      };
    }
  }

  if (config.reasoningEffort && (taskType === 'reasoning' || taskType === 'coding' || provider === 'vllm')) {
    payload.reasoning_effort = config.reasoningEffort;
  }

  if (config.strictJsonSchema && taskType === 'structured') {
    payload.response_format = {
      type: 'json_schema',
      json_schema: {
        name: 'nexus_output',
        strict: true,
        schema: {
          type: 'object',
          properties: {
            summary: { type: 'string' },
            risk_level: { type: 'string', enum: ['low', 'medium', 'high'] },
          },
          required: ['summary', 'risk_level'],
          additionalProperties: false,
        },
      },
    };
  }

  if (config.unifiedMcpTools && (taskType === 'coding' || taskType === 'structured')) {
    payload.tools = [
      {
        type: 'function',
        function: {
          name: 'osint_domain_risk_correlate',
          description: 'Koreluje DNS, SPF/DMARC, TLS, security hlavičky a Shodan InternetDB.',
          parameters: {
            type: 'object',
            properties: { domain: { type: 'string' } },
            required: ['domain'],
          },
        },
      },
    ];
  }

  return payload;
}

/**
 * Mirrors services/agent-core/app/providers.py -> OpenGenAIBrain.resolve_route()
 */
export function simulateBrainRoute(
  config: BrainConfig,
  taskType: BrainTaskType,
  failedProviders: BrainProviderId[] = [],
  budgetExceeded = false
): BrainSimulationResult {
  const enabledSet = new Set<BrainProviderId>(config.enabledProviders);
  const failedSet = new Set<BrainProviderId>(failedProviders);
  const budgetFallbackTriggered = config.mode !== 'local_only' && budgetExceeded;

  let baseChain: string[];

  if (config.mode === 'local_only' || budgetFallbackTriggered) {
    baseChain = [TASK_MODELS.ollama];
  } else if (config.mode === 'free_tier_first') {
    baseChain = [
      TASK_MODELS.free_tier,
      TASK_MODELS.vllm,
      TASK_MODELS.ollama,
      TASK_MODELS.llamacpp,
      TASK_MODELS.localai,
    ];
  } else if (config.mode === 'task_router') {
    if (taskType === 'coding') {
      baseChain = [TASK_MODELS.vllm, TASK_MODELS.llamacpp, TASK_MODELS.ollama];
    } else if (taskType === 'reasoning') {
      baseChain = [TASK_MODELS.vllm, TASK_MODELS.free_tier, TASK_MODELS.ollama];
    } else if (taskType === 'structured') {
      baseChain = [TASK_MODELS.llamacpp, TASK_MODELS.localai, TASK_MODELS.ollama];
    } else {
      baseChain = [TASK_MODELS.ollama, TASK_MODELS.localai, TASK_MODELS.free_tier];
    }
  } else {
    // hybrid_cascade: local Ollama first, then self-hosted/free-tier open-weight fallbacks
    baseChain = [
      TASK_MODELS.ollama,
      TASK_MODELS.vllm,
      TASK_MODELS.llamacpp,
      TASK_MODELS.localai,
      TASK_MODELS.free_tier,
    ];
  }

  const plannedChain = baseChain.filter((m) => {
    const p = providerOfModel(m);
    return p === 'ollama' || enabledSet.has(p);
  });
  const effectivePlanned = plannedChain.length > 0 ? plannedChain : [TASK_MODELS.ollama];

  const skippedProviders: string[] = [];
  const healthy = effectivePlanned.filter((m) => {
    const p = providerOfModel(m);
    if (failedSet.has(p)) {
      if (!skippedProviders.includes(p)) skippedProviders.push(p);
      return false;
    }
    return true;
  });

  const allExternalUnavailable =
    healthy.every((m) => providerOfModel(m) === 'ollama') &&
    effectivePlanned.some((m) => providerOfModel(m) !== 'ollama');

  const activeChain = healthy.length > 0 ? healthy : [TASK_MODELS.ollama];
  const primaryModel = activeChain[0];
  const primaryProvider = providerOfModel(primaryModel);

  const tricksEnabled = ['bifrost_single_protocol', 'zero_commercial_keys', 'failover_circuit_breaker'];
  if (config.promptCacheEnabled) tricksEnabled.push('prefix_and_semantic_cache');
  if (taskType === 'reasoning' || taskType === 'coding') {
    tricksEnabled.push(`reasoning_effort:${config.reasoningEffort}`);
  }
  if (config.streamThoughts) tricksEnabled.push('unified_thought_streaming');
  if (config.strictJsonSchema && taskType === 'structured') tricksEnabled.push('strict_json_schema');
  if (config.unifiedMcpTools) tricksEnabled.push('unified_mcp_tools');

  let failoverNote = `Primární model ${primaryModel} běží přes bezklíčové proxy http://bifrost:8080/v1.`;
  if (budgetFallbackTriggered) {
    failoverNote = `Denní tokenový limit překročen (${config.dailyTokenLimit.toLocaleString('cs-CZ')} tokenů) → vynucen bezpečný fallback na lokální ${TASK_MODELS.ollama}.`;
  } else if (healthy.length === 0) {
    failoverNote = `Všichni vybraní provideři jsou v Circuit Breaker cooldownu (${config.cooldownSec}s) → nouzový fallback na ${TASK_MODELS.ollama}.`;
  } else if (skippedProviders.length > 0) {
    failoverNote = `Přeskočeno kvůli výpadku (Circuit Breaker): ${skippedProviders.join(', ')} → převzal ${primaryModel}.`;
  }

  return {
    mode: config.mode,
    taskType,
    plannedChain: effectivePlanned,
    activeChain,
    skippedProviders,
    primaryModel,
    primaryProvider,
    budgetFallbackTriggered,
    allExternalUnavailable,
    tricksEnabled,
    failoverNote,
    requestPayload: buildSampleRequestPayload(config, primaryModel, taskType),
  };
}

/**
 * Validates BiFrost router configuration JSON for zero-key safety, references, budgets and modes.
 */
export function validateBifrostRouterConfig(
  content: string,
  path = 'config/bifrost/config.json'
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  let parsed: Record<string, unknown>;

  try {
    const raw = JSON.parse(content);
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return [
        {
          id: `${path}:bifrost-root`,
          path,
          severity: 'error',
          code: 'BIFROST_INVALID_ROOT',
          message: 'Konfigurace BiFrost musí být JSON objekt.',
        },
      ];
    }
    parsed = raw as Record<string, unknown>;
  } catch (err) {
    return [
      {
        id: `${path}:json`,
        path,
        severity: 'error',
        code: 'JSON_INVALID',
        message: `Neplatný JSON: ${err instanceof Error ? err.message : 'chyba syntaxe'}`,
      },
    ];
  }

  const providers = parsed.providers;
  const providerNames = new Set<string>();

  if (!providers || typeof providers !== 'object' || Array.isArray(providers) || Object.keys(providers).length === 0) {
    issues.push({
      id: `${path}:bifrost-no-providers`,
      path,
      severity: 'error',
      code: 'BIFROST_NO_PROVIDERS',
      message: 'BiFrost konfigurace musí definovat alespoň jednoho providera v objektu "providers".',
    });
  } else {
    for (const [provName, provVal] of Object.entries(providers as Record<string, unknown>)) {
      providerNames.add(provName);
      if (!provVal || typeof provVal !== 'object') continue;
      const keys = (provVal as Record<string, unknown>).keys;
      if (!Array.isArray(keys)) continue;
      for (const k of keys) {
        if (!k || typeof k !== 'object') continue;
        const val = (k as Record<string, unknown>).value;
        if (typeof val !== 'string') continue;
        const isSafeRef =
          val === 'local-no-key' ||
          val === 'no-key-local' ||
          val.startsWith('env.');
        const looksLikeSecret = /^(sk-ant-|sk-|AIza|gsk_|hf_)/i.test(val);
        if (looksLikeSecret || (!isSafeRef && val.trim().length >= 16)) {
          issues.push({
            id: `${path}:bifrost-secret:${provName}`,
            path,
            severity: 'error',
            code: 'BIFROST_HARDCODED_KEY',
            message: `Provider "${provName}" obsahuje natvrdo zapsaný API klíč. Použijte odkaz "env.<PROMENNA>" nebo "local-no-key".`,
          });
        }
      }
    }
  }

  const routing = parsed.routing;
  if (routing && typeof routing === 'object' && !Array.isArray(routing)) {
    const r = routing as Record<string, unknown>;
    if (typeof r.mode === 'string' && !VALID_MODES.has(r.mode)) {
      issues.push({
        id: `${path}:bifrost-mode`,
        path,
        severity: 'error',
        code: 'BIFROST_INVALID_MODE',
        message: `Neplatný režim routing.mode "${r.mode}". Povolené: local_only, hybrid_cascade, task_router, free_tier_first.`,
      });
    }
    if (Array.isArray(r.fallback_chain)) {
      for (const target of r.fallback_chain) {
        if (typeof target !== 'string' || !providerNames.has(target)) {
          issues.push({
            id: `${path}:bifrost-fallback:${String(target)}`,
            path,
            severity: 'error',
            code: 'BIFROST_UNKNOWN_FALLBACK',
            message: `routing.fallback_chain odkazuje na neexistujícího providera "${String(target)}".`,
          });
        }
      }
    }
  }

  const reasoning = parsed.reasoning;
  if (reasoning && typeof reasoning === 'object' && !Array.isArray(reasoning)) {
    const effort = (reasoning as Record<string, unknown>).default_effort;
    if (effort !== undefined && (typeof effort !== 'string' || !VALID_EFFORTS.has(effort))) {
      issues.push({
        id: `${path}:bifrost-effort`,
        path,
        severity: 'warning',
        code: 'BIFROST_INVALID_EFFORT',
        message: `Neplatná hodnota reasoning.default_effort "${String(effort)}". Doporučeno: low, medium, high.`,
      });
    }
  }

  const budget = parsed.budget;
  if (budget && typeof budget === 'object' && !Array.isArray(budget)) {
    const b = budget as Record<string, unknown>;
    if (
      b.daily_token_limit !== undefined &&
      (typeof b.daily_token_limit !== 'number' || !Number.isFinite(b.daily_token_limit) || b.daily_token_limit <= 0)
    ) {
      issues.push({
        id: `${path}:bifrost-token-budget`,
        path,
        severity: 'error',
        code: 'BIFROST_INVALID_BUDGET',
        message: 'budget.daily_token_limit musí být kladné číslo.',
      });
    }
    if (
      b.daily_cost_limit_usd !== undefined &&
      (typeof b.daily_cost_limit_usd !== 'number' || !Number.isFinite(b.daily_cost_limit_usd) || b.daily_cost_limit_usd < 0)
    ) {
      issues.push({
        id: `${path}:bifrost-cost-budget`,
        path,
        severity: 'error',
        code: 'BIFROST_INVALID_BUDGET',
        message: 'budget.daily_cost_limit_usd nesmí být záporné číslo.',
      });
    }
    if (typeof b.fallback_on_exceeded === 'string' && !providerNames.has(b.fallback_on_exceeded)) {
      issues.push({
        id: `${path}:bifrost-budget-fallback`,
        path,
        severity: 'warning',
        code: 'BIFROST_UNKNOWN_BUDGET_FALLBACK',
        message: `budget.fallback_on_exceeded "${b.fallback_on_exceeded}" není definován v "providers".`,
      });
    }
  }

  const client = parsed.client;
  if (client && typeof client === 'object' && !Array.isArray(client)) {
    if ((client as Record<string, unknown>).allow_direct_api_key === true) {
      issues.push({
        id: `${path}:bifrost-direct-key`,
        path,
        severity: 'warning',
        code: 'BIFROST_DIRECT_KEY_ALLOWED',
        message: 'client.allow_direct_api_key je true — doporučeno false pro striktně bezklíčový režim.',
      });
    }
  }

  return issues;
}
