import test from 'node:test';
import assert from 'node:assert/strict';
import { ALL_PROJECT_FILES } from '../data/projectManifest';
import {
  applyComposeProfile,
  buildFullPatch,
  computeUnifiedDiff,
  evaluateCelPolicy,
  extractCodeBlocks,
  generateMcpPluginCode,
  validateProjectFiles,
} from './workbench';

test('computeUnifiedDiff detects added, removed and unchanged lines accurately', () => {
  const original = 'line1\nline2\nline3';
  const modified = 'line1\nline2_edited\nline3\nline4';
  const diff = computeUnifiedDiff(original, modified, 'test.txt');

  assert.equal(diff.hasChanges, true);
  assert.equal(diff.removed, 1);
  assert.equal(diff.added, 2);
  assert.ok(diff.unifiedPatch.includes('--- a/test.txt'));
  assert.ok(diff.unifiedPatch.includes('+++ b/test.txt'));
  assert.ok(diff.unifiedPatch.includes('-line2'));
  assert.ok(diff.unifiedPatch.includes('+line2_edited'));
  assert.ok(diff.unifiedPatch.includes('+line4'));
});

test('buildFullPatch combines edited base files and newly added custom plugin files', () => {
  const patch = buildFullPatch(
    ALL_PROJECT_FILES,
    { 'README.md': `${ALL_PROJECT_FILES[0].content}\n# Extra note\n` },
    [
      {
        path: 'plugins/demo.py',
        category: 'mcp-runner',
        language: 'python',
        description: 'Demo plugin',
        content: '@mcp.tool()\nasync def demo():\n    return "ok"\n',
      },
    ]
  );

  assert.ok(patch.includes('--- a/README.md'));
  assert.ok(patch.includes('+++ b/plugins/demo.py'));
  assert.ok(patch.includes('+# Extra note'));
});

test('validateProjectFiles passes clean baseline with no hard errors and catches broken JSON, YAML tabs and Makefile spaces', () => {
  const baselineIssues = validateProjectFiles(ALL_PROJECT_FILES, {});
  const baselineErrors = baselineIssues.filter((i) => i.severity === 'error');
  assert.equal(baselineErrors.length, 0);

  const makefile = ALL_PROJECT_FILES.find((f) => f.path === 'Makefile')!;
  const brokenIssues = validateProjectFiles(
    ALL_PROJECT_FILES,
    {
      'config/bifrost/config.json': '{ invalid json',
      'config/agentgateway/config.yaml': 'version: 1\n\tbad_tab: true\n',
      Makefile: makefile.content.replace('\n\tchmod +x scripts/bootstrap.sh', '\n    chmod +x scripts/bootstrap.sh'),
    },
    [],
    'SITE_ADDRESS=:80\nCOOKIE_SECURE=true\nJWT_SECRET_KEY=short\nAI_PROVIDER_MODE=free_tier\nFREE_TIER_BASE_URL=\n'
  );

  assert.ok(brokenIssues.some((i) => i.code === 'JSON_INVALID'));
  assert.ok(brokenIssues.some((i) => i.code === 'YAML_TAB_INDENT'));
  assert.ok(brokenIssues.some((i) => i.code === 'MAKEFILE_SPACE_RECIPE'));
  assert.ok(brokenIssues.some((i) => i.code === 'ENV_WEAK_SECRET'));
  assert.ok(brokenIssues.some((i) => i.code === 'ENV_COOKIE_HTTP_MISMATCH'));
  assert.ok(brokenIssues.some((i) => i.code === 'ENV_FREE_TIER_URL_MISSING'));
});

test('evaluateCelPolicy enforces strict RBAC including blocking web3_sign for admin without explicit web3:sign scope', () => {
  assert.equal(evaluateCelPolicy('osint_rdap_lookup', ['osint:run'], 'user').allowed, true);
  assert.equal(evaluateCelPolicy('osint_rdap_lookup', ['chat:write'], 'user').allowed, false);
  assert.equal(evaluateCelPolicy('memory_search', ['chat:write'], 'user').allowed, true);
  assert.equal(evaluateCelPolicy('web3_simulate_eth_call', ['web3:read'], 'user').allowed, true);
  assert.equal(evaluateCelPolicy('web3_sign_and_send_policy_checked', ['chat:write', 'web3:read'], 'admin').allowed, false);
  assert.equal(evaluateCelPolicy('web3_sign_and_send_policy_checked', ['web3:sign'], 'user').allowed, true);
  assert.equal(evaluateCelPolicy('custom_dmarc_tool', ['chat:write'], 'user').allowed, true);
  assert.equal(evaluateCelPolicy('web3_unknown_op', ['chat:write'], 'admin').allowed, false);
});

test('generateMcpPluginCode creates valid plugin path and gateway hint', () => {
  const plugin = generateMcpPluginCode({
    pluginName: 'DMARC Checker!',
    toolName: 'check dmarc',
    description: 'Pasivní kontrola DMARC',
    template: 'dns-check',
    port: 8112,
    paramName: 'domain',
    paramType: 'str',
  });

  assert.equal(plugin.path, 'plugins/dmarc-checker.py');
  assert.ok(plugin.content.includes('@mcp.tool()'));
  assert.ok(plugin.content.includes('async def check_dmarc(domain: str)'));
  assert.ok(plugin.content.includes('port=8112'));
  assert.ok(plugin.gatewayHint.includes('http://mcp-runner:8112/mcp'));
});

test('applyComposeProfile injects Oracle ARM memory limits and Web3 dev anvil RPC', () => {
  const compose = ALL_PROJECT_FILES.find((f) => f.path === 'docker-compose.yml')!.content;
  const oracle = applyComposeProfile(compose, 'oracle-arm');
  assert.ok(oracle.includes('# Profile: oracle-arm'));
  assert.ok(oracle.includes('mem_limit: 10g'));
  assert.ok(oracle.includes('mem_limit: 4g'));

  const web3 = applyComposeProfile(compose, 'web3-dev');
  assert.ok(web3.includes('# Profile: web3-dev'));
  assert.ok(web3.includes('http://anvil:8545'));
});

test('extractCodeBlocks parses markdown segments and infers matching repository file hint', () => {
  const md = [
    'Doporučuji upravit soubor `config/bifrost/config.json`:',
    '```json config/bifrost/config.json',
    '{"ok": true}',
    '```',
    'A také zkontrolovat `Caddyfile`:',
    '```caddyfile',
    ':80 { respond "ok" }',
    '```',
  ].join('\n');

  const segments = extractCodeBlocks(md, ['config/bifrost/config.json', 'Caddyfile']);
  const codeBlocks = segments.filter((s) => s.type === 'code');
  assert.equal(codeBlocks.length, 2);
  assert.equal(codeBlocks[0].fileHint, 'config/bifrost/config.json');
  assert.equal(codeBlocks[1].fileHint, 'Caddyfile');
});

test('downloadable ZIP FastAPI entrypoint and SQL schema stay aligned with Omni Studio and Multi-Evolution features', () => {
  const mainPy = ALL_PROJECT_FILES.find((f) => f.path === 'services/agent-core/app/main.py')!;
  assert.ok(mainPy.content.includes('app.include_router(v10_router)'));
  assert.ok(mainPy.content.includes('app.include_router(omni_router)'));
  assert.ok(mainPy.content.includes('app.include_router(nexusx_router)'));

  const sql = ALL_PROJECT_FILES.find((f) => f.path === 'init/03-video-memory-traces.sql')!;
  assert.ok(sql.content.includes('CREATE TABLE IF NOT EXISTS nexus_studio_evolutions'));

  const nexusxRouter = ALL_PROJECT_FILES.find((f) => f.path === 'services/agent-core/app/nexusx_router.py')!;
  assert.ok(nexusxRouter.content.includes('AGENTS_21'));
  assert.ok(nexusxRouter.content.includes('/multi-evolution/tournament'));
  assert.ok(nexusxRouter.content.includes('/evolutions'));
});

