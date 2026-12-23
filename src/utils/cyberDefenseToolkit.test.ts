import assert from 'node:assert/strict';
import test from 'node:test';
import type { ProjectFile } from '../data/types';
import {
  buildAuditAutoFixPatch,
  buildDefenseAuditMarkdown,
  calculateCidrSubnet,
  gradeDmarcSpf,
  gradeHttpHeaders,
  gradeJwtOffline,
  runProjectSelfReflectionAudit,
} from './cyberDefenseToolkit';

function toBase64Url(obj: Record<string, unknown>): string {
  return Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url');
}

test('calculateCidrSubnet handles /24 RFC1918 and generates firewall rules', () => {
  const res = calculateCidrSubnet('10.10.0.42/24', 8443);
  assert.equal(res.valid, true);
  assert.equal(res.normalizedCidr, '10.10.0.0/24');
  assert.equal(res.networkAddress, '10.10.0.0');
  assert.equal(res.broadcastAddress, '10.10.0.255');
  assert.equal(res.netmask, '255.255.255.0');
  assert.equal(res.wildcardMask, '0.0.0.255');
  assert.equal(res.firstUsableHost, '10.10.0.1');
  assert.equal(res.lastUsableHost, '10.10.0.254');
  assert.equal(res.totalAddresses, 256);
  assert.equal(res.usableHosts, 254);
  assert.equal(res.classification, 'RFC1918 Private');
  assert.match(res.caddyAllowRule, /remote_ip 10\.10\.0\.0\/24/);
  assert.match(res.ufwRule, /port 8443/);
  assert.match(res.nftablesRule, /tcp dport 8443/);
});

test('calculateCidrSubnet handles /32 host route and public classification', () => {
  const res = calculateCidrSubnet('198.51.100.7/32');
  assert.equal(res.valid, true);
  assert.equal(res.usableHosts, 1);
  assert.equal(res.firstUsableHost, '198.51.100.7');
  assert.equal(res.lastUsableHost, '198.51.100.7');
  assert.equal(res.classification, 'Public / Routable');
});

test('calculateCidrSubnet rejects invalid input', () => {
  assert.equal(calculateCidrSubnet('999.1.1.1/24').valid, false);
  assert.equal(calculateCidrSubnet('10.0.0.1').valid, false);
  assert.equal(calculateCidrSubnet('10.0.0.1/33').valid, false);
});

test('gradeJwtOffline rewards RS256 with kid/exp/iss/aud and flags alg=none & secrets', () => {
  const goodToken = `${toBase64Url({ alg: 'RS256', typ: 'JWT', kid: 'k1' })}.${toBase64Url({
    iss: 'https://auth.local',
    aud: 'nexus-api',
    iat: 1000,
    exp: 2800,
  })}.sig`;
  const good = gradeJwtOffline(goodToken);
  assert.equal(good.validFormat, true);
  assert.equal(good.score, 100);
  assert.equal(good.grade, 'A');

  const badToken = `${toBase64Url({ alg: 'none' })}.${toBase64Url({
    api_key: 'exposed',
  })}.`;
  const bad = gradeJwtOffline(badToken);
  assert.equal(bad.validFormat, true);
  assert.ok(bad.score < 30);
  assert.equal(bad.grade, 'F');
  assert.equal(bad.checks.find((c) => c.id === 'jwt-alg')?.status, 'fail');
  assert.equal(bad.checks.find((c) => c.id === 'jwt-pii')?.status, 'fail');

  assert.equal(gradeJwtOffline('not-a-jwt').validFormat, false);
});

test('gradeHttpHeaders grades strict vs weak headers accurately', () => {
  const strict = gradeHttpHeaders([
    "Content-Security-Policy: default-src 'self'",
    'Strict-Transport-Security: max-age=31536000; includeSubDomains',
    'X-Content-Type-Options: nosniff',
    'Referrer-Policy: strict-origin-when-cross-origin',
    'Permissions-Policy: camera=(), microphone=()',
  ].join('\n'));
  assert.equal(strict.score, 100);
  assert.equal(strict.grade, 'A');

  const weak = gradeHttpHeaders("Content-Security-Policy: default-src 'self' 'unsafe-inline'");
  assert.ok(weak.score < 50);
  assert.equal(weak.checks.find((c) => c.id === 'hdr-csp')?.status, 'warn');
  assert.equal(weak.checks.find((c) => c.id === 'hdr-hsts')?.status, 'fail');
});

test('gradeDmarcSpf rewards reject/-all and flags +all', () => {
  const strong = gradeDmarcSpf('v=DMARC1; p=reject; rua=mailto:dmarc@example.com\nv=spf1 include:_spf.example.com -all');
  assert.equal(strong.score, 100);
  assert.equal(strong.grade, 'A');

  const danger = gradeDmarcSpf('v=DMARC1; p=none\nv=spf1 +all');
  assert.ok(danger.score < 40);
  assert.equal(danger.checks.find((c) => c.id === 'mail-spf')?.status, 'fail');
});

test('runProjectSelfReflectionAudit inspects project configs and builds markdown report', () => {
  const files: ProjectFile[] = [
    {
      path: 'docker-compose.yml',
      language: 'yaml',
      category: 'infra',
      description: 'compose',
      content: 'services:\n  api:\n    read_only: true\n    security_opt: ["no-new-privileges:true"]\n    mem_limit: 512m\n',
    },
    {
      path: 'Caddyfile',
      language: 'text',
      category: 'infra',
      description: 'caddy',
      content: 'header {\n  Strict-Transport-Security "max-age=31536000"\n  X-Content-Type-Options "nosniff"\n}\n',
    },
    {
      path: '.env.example',
      language: 'text',
      category: 'infra',
      description: 'env',
      content: 'GEMINI_API_KEY=\nSQL_HOST=\n',
    },
    {
      path: 'config/bifrost/config.json',
      language: 'json',
      category: 'infra',
      description: 'bifrost',
      content: '{"providers":{}}',
    },
    {
      path: 'src/server/jwtService.ts',
      language: 'typescript',
      category: 'agent-core',
      description: 'jwt',
      content: '// RS256 JWKS signing with 127.0.0.1 SSRF guard',
    },
  ];
  const report = runProjectSelfReflectionAudit(files);
  assert.equal(report.filesScanned, 5);
  assert.equal(report.failed, 0);
  assert.equal(report.grade, 'A');

  const md = buildDefenseAuditMarkdown({
    selfReflection: report,
    cidr: calculateCidrSubnet('192.168.10.0/24'),
  });
  assert.match(md, /Sebereflexe konfigurace projektu/);
  assert.match(md, /192\.168\.10\.0\/24/);
});

test('buildAuditAutoFixPatch inserts active Caddyfile HSTS/nosniff headers and raises score', () => {
  const files: ProjectFile[] = [
    {
      path: 'Caddyfile',
      language: 'caddyfile',
      category: 'infra',
      description: 'caddy',
      content: 'header {\n  Referrer-Policy "no-referrer"\n}\n',
    },
  ];
  const before = runProjectSelfReflectionAudit(files);
  const hstsFinding = before.findings.find((f) => f.id === 'sr-caddy-hsts');
  assert.ok(hstsFinding);
  assert.equal(hstsFinding.status, 'warn');

  const patch = buildAuditAutoFixPatch(hstsFinding, files[0].content);
  assert.ok(patch);
  assert.match(patch.patchedContent, /Strict-Transport-Security/);

  const afterHsts = runProjectSelfReflectionAudit(files, { Caddyfile: patch.patchedContent });
  assert.equal(afterHsts.findings.find((f) => f.id === 'sr-caddy-hsts')?.status, 'pass');
  assert.ok(afterHsts.score > before.score);

  const nosniffFinding = afterHsts.findings.find((f) => f.id === 'sr-caddy-nosniff');
  assert.ok(nosniffFinding);
  const patch2 = buildAuditAutoFixPatch(nosniffFinding, patch.patchedContent);
  assert.ok(patch2);
  const afterBoth = runProjectSelfReflectionAudit(files, { Caddyfile: patch2.patchedContent });
  assert.equal(afterBoth.findings.find((f) => f.id === 'sr-caddy-nosniff')?.status, 'pass');
});

test('runProjectSelfReflectionAudit ignores commented docker-compose hardening lines', () => {
  const files: ProjectFile[] = [
    {
      path: 'docker-compose.yml',
      language: 'yaml',
      category: 'infra',
      description: 'compose',
      content: 'services:\n  api:\n    # read_only: true\n    # security_opt: ["no-new-privileges:true"]\n    # mem_limit: 512m\n',
    },
  ];
  const report = runProjectSelfReflectionAudit(files);
  assert.equal(report.findings.find((f) => f.id === 'sr-read-only')?.status, 'warn');
  assert.equal(report.findings.find((f) => f.id === 'sr-no-new-priv')?.status, 'warn');
  assert.equal(report.findings.find((f) => f.id === 'sr-mem-limits')?.status, 'warn');
});
