import test from 'node:test';
import assert from 'node:assert/strict';
import { ALL_PROJECT_FILES } from '../data/projectManifest.ts';
import { BUILTIN_AGENTS, type SuperAgentDef } from './superAgentEngine.ts';
import { generateProceduralAiVisual, type VisionAttachment } from './frontierMediaEngine.ts';
import { NEXUS_X_16_AGENTS } from './nexusXEngine.ts';
import {
  assembleModuleFromBlueprint,
  assembleWorkflowFromGoal,
  parseMultimodalSpecForAssembler,
  regenerateFailingProjectFiles,
  reprogramAgentFromRlCritique,
  runVisualQaAndRegenerate,
} from './selfImprovementEngine.ts';

test('all 21 SuperAgents (5 builtin + 16 NEXUS X) include all_visions skill', () => {
  const all21 = [...BUILTIN_AGENTS, ...NEXUS_X_16_AGENTS];
  assert.equal(all21.length, 21);
  for (const agent of all21) {
    assert.ok(
      agent.skills.includes('all_visions'),
      `Agent ${agent.name} must be All-Visions capable`
    );
  }
});

test('reprogramAgentFromRlCritique upgrades prompt, skills and produces undoable evolution snapshot', () => {
  const baseAgent: SuperAgentDef = {
    id: 'test_agt',
    name: 'Test Builder',
    role: 'builder',
    description: 'Draft builder',
    systemPrompt: 'Pomáhej s kódem.',
    skills: ['file_patch'],
    rlIterations: 1,
    modelPreference: 'auto',
  };
  const res = reprogramAgentFromRlCritique({
    agent: baseAgent,
    initialScore: 68,
    finalScore: 78,
    goalPrompt: 'Proveď SSRF audit a sestav bezpečný modul',
    rlTrace: [
      {
        iteration: 1,
        phase: 'draft',
        score: 68,
        delta: 0,
        critiques: ['Doplňte konkrétní bezpečnostní kontrolu (RBAC scope, SSRF ochrana).', 'Přidejte konkrétní příkaz nebo patch.'],
        summary: 'Draft critique',
      },
    ],
  });

  assert.equal(res.changed, true);
  assert.ok(res.updatedAgent.skills.includes('all_visions'));
  assert.ok(res.updatedAgent.skills.includes('self_reprogram'));
  assert.ok(res.updatedAgent.skills.includes('module_assembler'));
  assert.equal(res.updatedAgent.rlIterations, 2);
  assert.ok(res.evolution.rlScoreAfter > res.evolution.rlScoreBefore);
  assert.equal(res.evolution.beforeState.rlIterations, 1);
});

test('assembleWorkflowFromGoal & assembleModuleFromBlueprint parse All-Visions attachments and pass ZIP validation', () => {
  const imgAtt: VisionAttachment = {
    id: 'att_1',
    name: 'ui-dashboard-mockup.png',
    mimeType: 'image/png',
    sizeBytes: 24000,
    base64Data: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  };
  const spec = parseMultimodalSpecForAssembler([imgAtt], 'Image-to-Code react UI přehled bezpečnostních metrik');
  assert.equal(spec.mode, 'image-to-code');

  const wfRes = assembleWorkflowFromGoal('Vytvoř diagram pipeline pro OSINT a Video Factory', BUILTIN_AGENTS, spec);
  assert.equal(wfRes.workflow.nodes.length, 4);
  assert.equal(wfRes.workflow.edges.length, 4);

  const modRes = assembleModuleFromBlueprint({
    goalPrompt: 'Security Telemetry Panel UI',
    attachments: [imgAtt],
    baseFiles: ALL_PROJECT_FILES,
    overrides: {},
    customFiles: [],
  });
  assert.equal(modRes.validationIssues, 0);
  assert.ok(modRes.file.path.startsWith('frontend/assembled_'));
  assert.equal(modRes.evolution.validationPassed, true);
});

test('regenerateFailingProjectFiles repairs broken JSON and YAML tabs cleanly', () => {
  const brokenOverrides: Record<string, string> = {
    'edge/cloudflare-worker/package.json': '{\n  // comment\n  "name": "edge-gateway",\n}\n',
    'config/agentgateway/config.yaml': 'routes:\n\t- path: /api/v10\n',
  };
  const healed = regenerateFailingProjectFiles(ALL_PROJECT_FILES, brokenOverrides, []);
  assert.ok(healed.errorCountBefore >= 1);
  assert.equal(healed.errorCountAfter, 0);
  assert.ok(healed.healedPaths.includes('edge/cloudflare-worker/package.json'));
  assert.ok(healed.healedPaths.includes('config/agentgateway/config.yaml'));
  assert.equal(healed.evolution.validationPassed, true);
});

test('runVisualQaAndRegenerate inspects SVG/Storyboard and fixes defective outputs', () => {
  const brokenVisual = {
    ...generateProceduralAiVisual('Krátký titulek', { aspectRatio: '16:9', style: 'obsidian' }),
    svg: '<svg></svg>',
  };
  const qa = runVisualQaAndRegenerate({ visual: brokenVisual });
  assert.equal(qa.report.autoFixed, true);
  assert.ok(qa.regeneratedVisual);
  assert.ok(qa.regeneratedVisual!.svg.length > 500);
  assert.ok(qa.report.score >= 88);
});
