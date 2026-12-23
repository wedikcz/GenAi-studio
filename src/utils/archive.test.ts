import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { ALL_PROJECT_FILES } from '../data/projectManifest';
import {
  assertSafeArchivePath,
  buildGeneratedEnv,
  buildKaggleTunnelSnippet,
  buildZipBuffer,
  computeArchiveStats,
  filterProjectFiles,
  formatBytes,
} from './archive';

test('manifest contains exactly 70 unique project files', () => {
  assert.equal(ALL_PROJECT_FILES.length, 70);
  const paths = new Set(ALL_PROJECT_FILES.map((f) => f.path));
  assert.equal(paths.size, 70);
});

test('Makefile preserves literal tab characters for recipes', () => {
  const makefile = ALL_PROJECT_FILES.find((f) => f.path === 'Makefile');
  assert.ok(makefile, 'Makefile must exist');
  assert.ok(makefile.content.includes('\n\tchmod +x scripts/bootstrap.sh'), 'Makefile must use real tab indentation');
  assert.ok(makefile.content.includes('\n\tdocker compose up -d --build'), 'Makefile up target must use real tab');
});

test('filtering matches category and content query case-insensitively', () => {
  const osintFiles = filterProjectFiles(ALL_PROJECT_FILES, 'mcp-osint', '');
  assert.equal(osintFiles.length, 5);

  const ssrfMatches = filterProjectFiles(ALL_PROJECT_FILES, 'all', 'osint_shodan_internetdb');
  assert.ok(ssrfMatches.some((f) => f.path === 'services/mcp-osint/app/osint_server.py'));
  assert.ok(ssrfMatches.some((f) => f.path === 'tests/e2e_verify.py'));
});

test('computeArchiveStats reflects user overrides accurately', () => {
  const base = computeArchiveStats(ALL_PROJECT_FILES);
  assert.equal(base.fileCount, 70);
  assert.equal(base.modifiedCount, 0);

  const modified = computeArchiveStats(ALL_PROJECT_FILES, {
    'README.md': '# Upravené README\nDruhý řádek\n',
  });
  assert.equal(modified.modifiedCount, 1);
  assert.notEqual(modified.totalBytes, base.totalBytes);
});

test('buildZipBuffer generates a valid readable ZIP with executable bootstrap script', async () => {
  const buf = await buildZipBuffer(ALL_PROJECT_FILES, {
    'README.md': '# Custom README\n',
  });
  assert.ok(buf.byteLength > 10000);

  const loaded = await JSZip.loadAsync(buf);
  const readmeEntry = loaded.file('autonomous-ship/README.md');
  assert.ok(readmeEntry);
  assert.equal(await readmeEntry.async('string'), '# Custom README\n');

  const bootstrapEntry = loaded.file('autonomous-ship/scripts/bootstrap.sh');
  assert.ok(bootstrapEntry);
  const perm = Number(bootstrapEntry.unixPermissions ?? 0) & 0o777;
  assert.equal(perm, 0o755);

  const allEntries = Object.keys(loaded.files).filter((k) => !loaded.files[k].dir);
  assert.equal(allEntries.length, 70);
});

test('buildGeneratedEnv replaces placeholders and preserves comments', () => {
  const template = '# comment\nSITE_ADDRESS=:80\nJWT_SECRET_KEY=replace\nAI_PROVIDER_MODE=bifrost\nFREE_TIER_BASE_URL=\n';
  const result = buildGeneratedEnv(
    template,
    {
      siteAddress: 'https://ship.example.org',
      cookieSecure: true,
      providerMode: 'free_tier',
      defaultModel: 'ollama/qwen3.5:14b',
      freeTierBaseUrl: 'https://demo.trycloudflare.com/v1',
      freeTierModel: 'qwen3.5:14b',
      web3RpcUrl: 'http://anvil:8545',
      adminUser: 'velitel',
    },
    {
      jwtSecret: 'abc123',
      webhookSecret: 'def456',
      agwSessionKey: 'ghi789',
      bifrostSetupToken: 'tok',
      bifrostAdminPass: 'bfpass',
      adminPass: 'admpass',
      pgPass: 'pgpass',
      valkeyPass: 'vkpass',
      s3Secret: 's3sec',
      s3AdminPass: 's3adm',
    }
  );
  assert.ok(result.includes('# comment'));
  assert.ok(result.includes('SITE_ADDRESS=https://ship.example.org'));
  assert.ok(result.includes('JWT_SECRET_KEY=abc123'));
  assert.ok(result.includes('AI_PROVIDER_MODE=free_tier'));
  assert.ok(result.includes('FREE_TIER_BASE_URL=https://demo.trycloudflare.com/v1'));
});

test('formatBytes and buildKaggleTunnelSnippet produce expected outputs', () => {
  assert.equal(formatBytes(512), '512 B');
  assert.equal(formatBytes(2048), '2.0 KiB');
  const snippet = buildKaggleTunnelSnippet('gemma4:e4b');
  assert.ok(snippet.includes('ollama pull gemma4:e4b'));
  assert.ok(snippet.includes('cloudflared tunnel --url http://localhost:11434'));
});

test('modular Cloudflare Worker files exist without hardcoded production origins or secrets', () => {
  const cfFiles = ALL_PROJECT_FILES.filter((f) => f.path.startsWith('edge/cloudflare-worker/'));
  assert.equal(cfFiles.length, 12);
  const wrangler = cfFiles.find((f) => f.path === 'edge/cloudflare-worker/wrangler.toml');
  assert.ok(wrangler);
  assert.ok(wrangler.content.includes('workers_dev = false'));
  // Production [vars] section must not expose BACKEND_ORIGIN value or private IPs
  const prodSection = wrangler.content.split('[env.local.vars]')[0];
  assert.ok(!/^BACKEND_ORIGIN\s*=/m.test(prodSection));
  assert.ok(!/^WEBHOOK_HMAC_SECRET\s*=/m.test(prodSection));
  assert.ok(!/\b(10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)\b/.test(prodSection));
});

test('assertSafeArchivePath blocks Zip Slip and unsafe paths', async () => {
  assert.equal(assertSafeArchivePath('services/mcp-runner/plugins/ok.py'), 'services/mcp-runner/plugins/ok.py');
  for (const bad of ['', '../etc/passwd', 'a/../../b', '/etc/shadow', 'a\\b.txt', 'C:\\win\\a.ini', 'foo\0bar', 'a//b']) {
    assert.throws(() => assertSafeArchivePath(bad), `Expected rejection for: ${bad}`);
  }
  await assert.rejects(() =>
    buildZipBuffer(ALL_PROJECT_FILES, {}, [{ path: '../evil.sh', content: 'echo pwn' }])
  );
  await assert.rejects(() =>
    buildZipBuffer(ALL_PROJECT_FILES, { '../../escape': 'x' })
  );
});

test('ZIP archive contains zero hardcoded ChangeMe default passwords', () => {
  for (const file of ALL_PROJECT_FILES) {
    assert.ok(
      !file.content.includes('ChangeMeImmediately123!') && !file.content.includes('ChangeMeBifrostAdmin123!'),
      `Hardcoded default password found in ${file.path}`
    );
  }
});
