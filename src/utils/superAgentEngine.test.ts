import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BUILTIN_WORKFLOWS,
  buildSimulatedRunnerCards,
  buildSuggestedPluginArtifact,
  evaluateRubricScore,
  extractTargetFromPrompt,
  orderWorkflowNodes,
  runRlThinkingLoop,
} from './superAgentEngine.ts';

test('orderWorkflowNodes respects DAG edges and handles cycles safely', () => {
  const wf = BUILTIN_WORKFLOWS[0];
  const ordered = orderWorkflowNodes(wf.nodes, wf.edges);
  assert.equal(ordered.length, wf.nodes.length);
  assert.equal(ordered[0].id, 'n1');
  assert.equal(ordered[ordered.length - 1].id, 'n5');

  const cyclic = orderWorkflowNodes(
    [
      { id: 'a', agentId: 'x', label: 'A', role: 'r', skills: [], x: 0, y: 0 },
      { id: 'b', agentId: 'y', label: 'B', role: 'r', skills: [], x: 0, y: 0 },
    ],
    [
      { id: 'e1', from: 'a', to: 'b' },
      { id: 'e2', from: 'b', to: 'a' },
    ]
  );
  assert.equal(cyclic.length, 2);
});

test('extractTargetFromPrompt extracts public domains and IPs while ignoring filenames', () => {
  assert.deepEqual(extractTargetFromPrompt('Proveď OSINT audit pro cloudflare.com a porovnej'), {
    domain: 'cloudflare.com',
    ip: undefined,
  });
  assert.deepEqual(extractTargetFromPrompt('Zkontroluj reverzní PTR na 1.1.1.1'), {
    domain: undefined,
    ip: '1.1.1.1',
  });
  assert.deepEqual(extractTargetFromPrompt('Uprav docker-compose.yml a auth.py'), {
    domain: undefined,
    ip: undefined,
  });
});

test('evaluateRubricScore rewards security, structure, code, and tool grounding', () => {
  const weak = evaluateRubricScore('Hotovo.', { hasToolEvidence: false, promptRequiresSecurity: true });
  const strong = evaluateRubricScore(
    '### Bezpečnostní analýza\n1. Ověřte RS256 JWT a RBAC scope.\n2. SSRF ochrana blokuje privátní IP.\n```bash\nmake test\n```\n',
    { hasToolEvidence: true, hasCodeOrPatch: true, promptRequiresSecurity: true }
  );
  assert.ok(strong.total > weak.total, `expected ${strong.total} > ${weak.total}`);
  assert.ok(strong.total >= 80);
});

test('buildSuggestedPluginArtifact and buildSimulatedRunnerCards produce safe valid outputs', () => {
  const plugin = buildSuggestedPluginArtifact('Nový MCP plugin pro kontrolu DMARC záznamů');
  assert.equal(plugin.kind, 'plugin');
  assert.ok(plugin.path?.startsWith('plugins/') && plugin.path.endsWith('.py'));
  assert.ok(plugin.content.includes('def '));

  const cards = buildSimulatedRunnerCards('OSINT audit cloudflare.com', { domain: 'cloudflare.com' });
  assert.equal(cards.length, 2);
  assert.equal(cards[0].simulated, true);
  assert.ok(cards[1].content.includes('cloudflare.com'));
});

test('runRlThinkingLoop improves score via real callback or honest deterministic critique', async () => {
  const det = await runRlThinkingLoop({
    prompt: 'Zabezpeč auth a plugin',
    initialDraft: 'Krátký návrh.',
    maxIterations: 2,
    hasToolEvidence: false,
    hasCodeOrPatch: false,
  });
  assert.equal(det.traces.length, 2);
  assert.ok(det.finalScore >= det.initialScore);

  let calls = 0;
  const withLlm = await runRlThinkingLoop({
    prompt: 'Zkontroluj RBAC a SSRF',
    initialDraft: 'Základní koncept.',
    maxIterations: 2,
    hasToolEvidence: true,
    hasCodeOrPatch: false,
    callLlm: async () => {
      calls++;
      return calls === 1
        ? '- Doplňte RBAC scope a příkaz.'
        : '### Vylepšený návrh\n1. Nastavte RBAC scope a SSRF validaci pro RS256 JWT.\n2. Spusťte:\n```bash\nmake test\n```';
    },
  });
  assert.equal(calls, 2);
  assert.equal(withLlm.traces.length, 2);
  assert.ok(withLlm.finalScore > withLlm.initialScore);
});
