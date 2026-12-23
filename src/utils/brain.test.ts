import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { INFRA_FILES } from '../data/filesInfra';
import {
  DEFAULT_BRAIN_CONFIG,
  buildBifrostConfigJson,
  simulateBrainRoute,
  validateBifrostRouterConfig,
} from './brain';

describe('Open-GenAI Brain zero-key routing & BiFrost validation', () => {
  it('generates clean zero-commercial-key config/bifrost/config.json', () => {
    const json = buildBifrostConfigJson(DEFAULT_BRAIN_CONFIG);
    const issues = validateBifrostRouterConfig(json);
    assert.deepEqual(issues, []);
    const parsed = JSON.parse(json);
    assert.equal(parsed.routing.mode, 'hybrid_cascade');
    assert.equal(parsed.client.allow_direct_api_key, false);
    assert.equal(parsed.budget.daily_cost_limit_usd, 0);
    assert.ok(parsed.providers.ollama);
    assert.ok(parsed.providers.vllm);
    assert.ok(parsed.providers.llamacpp);
    assert.ok(parsed.providers.localai);
    assert.ok(parsed.providers.free_tier);
    assert.equal(parsed.providers.gemini, undefined);
    assert.equal(parsed.providers.openai, undefined);
    assert.equal(parsed.providers.anthropic, undefined);
  });

  it('validates the bundled repo config/bifrost/config.json cleanly', () => {
    const bifrostFile = INFRA_FILES.find((f) => f.path === 'config/bifrost/config.json');
    assert.ok(bifrostFile, 'config/bifrost/config.json must exist in INFRA_FILES');
    const issues = validateBifrostRouterConfig(bifrostFile.content, bifrostFile.path);
    assert.deepEqual(issues, []);
  });

  it('routes correctly across all 4 zero-key BRAIN_MODE strategies', () => {
    const local = simulateBrainRoute({ ...DEFAULT_BRAIN_CONFIG, mode: 'local_only' }, 'coding');
    assert.equal(local.primaryModel, 'ollama/qwen3.5:latest');

    const hybrid = simulateBrainRoute({ ...DEFAULT_BRAIN_CONFIG, mode: 'hybrid_cascade' }, 'coding');
    assert.equal(hybrid.primaryModel, 'ollama/qwen3.5:latest');
    assert.ok(hybrid.activeChain.includes('vllm/Qwen/Qwen3.8-27B'));

    const taskCoding = simulateBrainRoute({ ...DEFAULT_BRAIN_CONFIG, mode: 'task_router' }, 'coding');
    assert.equal(taskCoding.primaryModel, 'vllm/Qwen/Qwen3.8-27B');

    const taskStructured = simulateBrainRoute({ ...DEFAULT_BRAIN_CONFIG, mode: 'task_router' }, 'structured');
    assert.equal(taskStructured.primaryModel, 'llamacpp/qwen2.5-coder-7b-q4');

    const taskTriage = simulateBrainRoute({ ...DEFAULT_BRAIN_CONFIG, mode: 'task_router' }, 'triage');
    assert.equal(taskTriage.primaryModel, 'ollama/qwen3.5:latest');

    const freeTierFirst = simulateBrainRoute({ ...DEFAULT_BRAIN_CONFIG, mode: 'free_tier_first' }, 'reasoning');
    assert.equal(freeTierFirst.primaryModel, 'free_tier/qwen3.5:14b');
  });

  it('triggers Circuit Breaker failover and falls back to ollama on outage or token budget', () => {
    const failover = simulateBrainRoute(
      { ...DEFAULT_BRAIN_CONFIG, mode: 'free_tier_first' },
      'coding',
      ['free_tier']
    );
    assert.equal(failover.primaryModel, 'vllm/Qwen/Qwen3.8-27B');
    assert.deepEqual(failover.skippedProviders, ['free_tier']);

    const allExtDown = simulateBrainRoute(
      { ...DEFAULT_BRAIN_CONFIG, mode: 'free_tier_first' },
      'coding',
      ['free_tier', 'vllm', 'llamacpp', 'localai']
    );
    assert.equal(allExtDown.primaryModel, 'ollama/qwen3.5:latest');
    assert.equal(allExtDown.allExternalUnavailable, true);

    const budgetHit = simulateBrainRoute(
      { ...DEFAULT_BRAIN_CONFIG, mode: 'free_tier_first' },
      'reasoning',
      [],
      true
    );
    assert.equal(budgetHit.primaryModel, 'ollama/qwen3.5:latest');
    assert.equal(budgetHit.budgetFallbackTriggered, true);
  });

  it('emits open-weight caching, reasoning effort, strict JSON schema and MCP tools in payload', () => {
    const vllm = simulateBrainRoute({ ...DEFAULT_BRAIN_CONFIG, mode: 'task_router' }, 'reasoning');
    assert.equal(vllm.requestPayload.prompt_cache_key, 'ship-v10-system');
    assert.equal(vllm.requestPayload.reasoning_effort, 'medium');
    assert.equal(
      (vllm.requestPayload.extra_body as Record<string, unknown>).enable_prefix_caching,
      true
    );

    const llamacpp = simulateBrainRoute({ ...DEFAULT_BRAIN_CONFIG, mode: 'task_router' }, 'structured');
    assert.equal(
      (llamacpp.requestPayload.extra_body as Record<string, unknown>).cache_prompt,
      true
    );
    assert.equal((llamacpp.requestPayload.response_format as Record<string, unknown>).type, 'json_schema');
    assert.ok(Array.isArray(llamacpp.requestPayload.tools));
  });

  it('catches hardcoded secrets, invalid routing mode, dangling fallback and bad budgets', () => {
    const badJson = JSON.stringify({
      client: { allow_direct_api_key: true },
      routing: { mode: 'commercial_only', fallback_chain: ['ollama', 'nonexistent'] },
      budget: { daily_token_limit: 0, daily_cost_limit_usd: -1, fallback_on_exceeded: 'ghost' },
      providers: {
        ollama: { keys: [{ value: 'local-no-key' }] },
        custom: { keys: [{ value: 'sk-1234567890abcdef' }] },
      },
    });
    const issues = validateBifrostRouterConfig(badJson);
    const codes = new Set(issues.map((i) => i.code));
    assert.ok(codes.has('BIFROST_HARDCODED_KEY'));
    assert.ok(codes.has('BIFROST_INVALID_MODE'));
    assert.ok(codes.has('BIFROST_UNKNOWN_FALLBACK'));
    assert.ok(codes.has('BIFROST_INVALID_BUDGET'));
    assert.ok(codes.has('BIFROST_UNKNOWN_BUDGET_FALLBACK'));
    assert.ok(codes.has('BIFROST_DIRECT_KEY_ALLOWED'));
  });
});
