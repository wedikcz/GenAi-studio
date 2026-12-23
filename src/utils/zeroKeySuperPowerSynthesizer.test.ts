import assert from 'node:assert/strict';
import test from 'node:test';
import { NEXUS_X_16_AGENTS } from './nexusXEngine.ts';
import { BUILTIN_AGENTS } from './superAgentEngine.ts';
import {
  applyRollbackSnapshot,
  autoRepairSuperPowerCode,
  buildUniformInjectionDiff,
  buildZipAssetForSuperPower,
  createInjectionSnapshot,
  inferCategoryFromPrompt,
  synthesizeZeroKeySuperPower,
} from './zeroKeySuperPowerSynthesizer.ts';

const ALL_21_AGENTS = [...BUILTIN_AGENTS, ...NEXUS_X_16_AGENTS];

test('inferCategoryFromPrompt maps domain keywords accurately', () => {
  assert.equal(inferCategoryFromPrompt('Audit HTTP headers and CSP'), 'bifrost-sec');
  assert.equal(inferCategoryFromPrompt('WebCodecs H.264 bitrate planner'), 'media-codec');
  assert.equal(inferCategoryFromPrompt('Three.js 3D camera rig'), 'vision-cgi');
  assert.equal(inferCategoryFromPrompt('MCP retry and circuit breaker'), 'mcp-gateway');
  assert.equal(inferCategoryFromPrompt('Pareto agent fitness scorer'), 'quantum-agent');
  assert.equal(inferCategoryFromPrompt('Vector cosine reranker'), 'neural-gpu');
});

test('synthesizeZeroKeySuperPower produces valid code across all categories', () => {
  const prompts = [
    'Rychlý vektorový reranker',
    'Pasivní bezpečnostní auditor HTTP hlaviček a CSP',
    'Adaptivní MCP konektor s retry a circuit breakerem',
    'WebCodecs H.264 bitrate kalkulátor',
    '3D kamera interpolátor pro Three.js',
    'Pareto agent workflow skórování',
  ];
  for (const prompt of prompts) {
    const res = synthesizeZeroKeySuperPower({ prompt });
    assert.equal(res.finalValidation.syntaxValid, true, `syntax valid for: ${prompt}`);
    assert.equal(res.finalValidation.success, true, `security pass for: ${prompt}`);
    assert.equal(res.finalValidation.securityStatus, 'safe');
    assert.ok(res.finalValidation.exportedNames.length >= 1);
  }
});

test('autoRepairSuperPowerCode fixes blocked APIs and unclosed braces in one pass', () => {
  const broken = `export function risky(el) { el.innerHTML = eval('1+1'); const c = document.cookie;`;
  const repaired = autoRepairSuperPowerCode(broken);
  assert.equal(repaired.repaired, true);
  assert.ok(repaired.changes.length >= 3);
  assert.equal(repaired.repairedCode.includes('innerHTML'), false);
  assert.equal(repaired.repairedCode.includes('document.cookie'), false);
  const res = synthesizeZeroKeySuperPower({
    prompt: 'Repair test',
    rawCodeOverride: broken,
  });
  assert.equal(res.repair.repaired, true);
  assert.equal(res.finalValidation.success, true);
});

test('uniform 21-agent diff, snapshot injection, and rollback restore exact previous state', () => {
  assert.equal(ALL_21_AGENTS.length, 21);
  const synth = synthesizeZeroKeySuperPower({ prompt: 'Uniform vector reranker' });
  const initialMap: Record<string, string[]> = { [ALL_21_AGENTS[0].id]: ['sp_existing'] };

  const diffBefore = buildUniformInjectionDiff(ALL_21_AGENTS, synth.power, initialMap);
  assert.equal(diffBefore.willAddCount, 21);
  assert.equal(diffBefore.alreadyPresentCount, 0);

  const { snapshot, nextInjectedMap } = createInjectionSnapshot(ALL_21_AGENTS, synth.power, initialMap);
  assert.equal(snapshot.addedCount, 21);

  const diffAfter = buildUniformInjectionDiff(ALL_21_AGENTS, synth.power, nextInjectedMap);
  assert.equal(diffAfter.willAddCount, 0);
  assert.equal(diffAfter.alreadyPresentCount, 21);

  const rolledBack = applyRollbackSnapshot(snapshot, nextInjectedMap);
  assert.deepEqual(rolledBack[ALL_21_AGENTS[0].id], ['sp_existing']);
  assert.equal(rolledBack[ALL_21_AGENTS[1].id].includes(synth.power.id), false);

  const zipAsset = buildZipAssetForSuperPower(synth.power, synth.finalValidation);
  assert.ok(zipAsset.path.startsWith('superpowers/') && zipAsset.path.endsWith('.ts'));
  assert.ok(zipAsset.content.includes(synth.finalValidation.sha256));
});
