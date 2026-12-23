import test from 'node:test';
import assert from 'node:assert/strict';
import { ALL_PROJECT_FILES } from '../data/projectManifest.ts';
import { NEXUS_X_16_AGENTS } from './nexusXEngine.ts';
import { BUILTIN_AGENTS } from './superAgentEngine.ts';
import {
  computeParetoFrontier,
  crossoverSuperAgents,
  runFrontierMultiEvolution,
} from './multiEvolutionEngine.ts';

const ALL_21_AGENTS = [...BUILTIN_AGENTS, ...NEXUS_X_16_AGENTS];

test('crossoverSuperAgents breeds two agents with all_visions, self_reprogram and merged skills', () => {
  const bred = crossoverSuperAgents(
    BUILTIN_AGENTS[0],
    NEXUS_X_16_AGENTS[0],
    'Navrhni zero-key FastAPI MCP adapter s RBAC ochranou',
    2
  );
  assert.ok(bred.name.includes('Hybrid G2'));
  assert.equal(bred.isBuiltin, false);
  assert.ok(bred.skills.includes('all_visions'));
  assert.ok(bred.skills.includes('self_reprogram'));
  assert.ok(bred.skills.includes('module_assembler'));
  assert.ok(bred.skills.length <= 8);
  assert.ok(bred.systemPrompt.includes('Gen-2'));
});

test('computeParetoFrontier marks strictly dominated candidates as non-optimal', () => {
  const frontier = computeParetoFrontier([
    { id: 'best', rlQuality: 95, securityScore: 94, speedEfficiency: 92, validationErrors: 0, paretoScore: 94 },
    { id: 'dominated', rlQuality: 85, securityScore: 84, speedEfficiency: 82, validationErrors: 0, paretoScore: 84 },
    { id: 'tradeoff', rlQuality: 88, securityScore: 97, speedEfficiency: 89, validationErrors: 0, paretoScore: 91 },
    { id: 'broken', rlQuality: 99, securityScore: 99, speedEfficiency: 99, validationErrors: 2, paretoScore: 99 },
  ]);

  const byId = Object.fromEntries(frontier.map((c) => [c.id, c]));
  assert.equal(byId.best.isParetoOptimal, true);
  assert.equal(byId.tradeoff.isParetoOptimal, true);
  assert.equal(byId.dominated.isParetoOptimal, false);
  assert.equal(byId.broken.isParetoOptimal, false);
});

test('runFrontierMultiEvolution runs 3 generations, improves Pareto score and heals broken configs', () => {
  const result = runFrontierMultiEvolution({
    goalPrompt: 'All-Visions FastAPI MCP plugin + zero-key RL validace',
    availableAgents: ALL_21_AGENTS,
    attachments: [],
    baseFiles: ALL_PROJECT_FILES,
    overrides: {
      'edge/cloudflare-worker/package.json': '{\n  "name": "broken",\n}',
    },
    customFiles: [],
    generations: 3,
  });

  assert.equal(result.generationsCount, 3);
  assert.equal(result.epochs.length, 3);
  assert.equal(result.totalCandidatesEvaluated, 12);
  assert.ok(result.epochs[2].bestParetoScore >= result.epochs[0].bestParetoScore);
  assert.equal(result.winningModule.validationIssues, 0);
  assert.ok(result.healedPaths.includes('edge/cloudflare-worker/package.json'));
  assert.equal(result.distilledGenes.length, 2);
  assert.equal(result.evolutionRecord.kind, 'multi_evolution');
  assert.equal(result.evolutionRecord.validationPassed, true);
});
