import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AUTONOMOUS_SQUADS,
  FREE_GEMINI_MODELS,
  ZERO_KEY_ENDPOINT_PRESETS,
  buildPatchDiffPreview,
  inferComputerTabForWorkflow,
} from './manusStudioHelpers';

test('AUTONOMOUS_SQUADS defines 4 one-click squads covering OSINT, Video, MCP and Repo Patching', () => {
  assert.equal(AUTONOMOUS_SQUADS.length, 4);
  const ids = new Set(AUTONOMOUS_SQUADS.map((s) => s.id));
  assert.deepEqual([...ids].sort(), ['mcp', 'osint', 'patch', 'video']);
  for (const sq of AUTONOMOUS_SQUADS) {
    assert.ok(sq.prompt.length > 20);
    assert.ok(sq.workflowId.startsWith('wf_'));
    assert.ok(sq.rlIterations >= 1 && sq.rlIterations <= 3);
  }
});

test('ZERO_KEY_ENDPOINT_PRESETS includes Ollama, LiteLLM, LM Studio, and vLLM', () => {
  const ids = ZERO_KEY_ENDPOINT_PRESETS.map((p) => p.id);
  assert.ok(ids.includes('ollama'));
  assert.ok(ids.includes('litellm'));
  assert.ok(ids.includes('lmstudio'));
  assert.ok(ids.includes('vllm'));
});

test('FREE_GEMINI_MODELS includes only non-paid Gemini models including gemini-4-hydrogen', () => {
  const ids = FREE_GEMINI_MODELS.map((m) => m.id);
  assert.ok(ids.includes('gemini-helium'));
  assert.ok(ids.includes('gemini-4-hydrogen'));
  assert.ok(ids.includes('gemini-3.5-flash-lite'));
  assert.equal(ids.some((id) => /carbon|neon|argon|pro-image|nano-banana|omni-1\.2|genie|lyria/.test(id)), false);
});

test('inferComputerTabForWorkflow selects appropriate Live Computer tab', () => {
  assert.equal(inferComputerTabForWorkflow('wf_video_factory', []), 'video');
  assert.equal(inferComputerTabForWorkflow('wf_osint_audit', []), 'terminal');
  assert.equal(
    inferComputerTabForWorkflow('wf_autonomous_squad', [
      { id: '1', kind: 'patch', title: 'docker-compose.yml', content: 'services: {}' },
    ]),
    'diff'
  );
  assert.equal(inferComputerTabForWorkflow('wf_autonomous_squad', []), 'steps');
});

test('buildPatchDiffPreview counts added and removed lines accurately', () => {
  const diff = buildPatchDiffPreview('a\nb\nc', 'a\nb2\nc\nd');
  assert.equal(diff.added, 2);
  assert.equal(diff.removed, 1);
  assert.ok(diff.lines.length >= 4);
});
