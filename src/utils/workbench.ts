import type { ProjectFile } from '../data/types';
import { getEffectiveContent } from './archive';
import { validateBifrostRouterConfig } from './brain';

export type DiffLineType = 'context' | 'added' | 'removed';

export interface DiffLine {
  type: DiffLineType;
  content: string;
  oldLine?: number;
  newLine?: number;
}

export interface FileDiffResult {
  lines: DiffLine[];
  added: number;
  removed: number;
  hasChanges: boolean;
  unifiedPatch: string;
}

export type ValidationSeverity = 'error' | 'warning';

export interface ValidationIssue {
  id: string;
  path: string;
  line?: number;
  severity: ValidationSeverity;
  code: string;
  message: string;
}

export type DeployProfileId = 'oracle-arm' | 'kaggle-t4' | 'local-gpu' | 'web3-dev';

export interface DeploymentProfile {
  id: DeployProfileId;
  name: string;
  subtitle: string;
  providerMode: 'bifrost' | 'ollama' | 'vllm' | 'llamacpp' | 'free_tier';
  siteAddress: string;
  cookieSecure: boolean;
  defaultModel: string;
  freeTierModel: string;
  freeTierBaseUrl: string;
  web3RpcUrl: string;
  composeNotes: string;
}

export interface CelEvalResult {
  toolName: string;
  allowed: boolean;
  ruleGroup: string;
  expression: string;
  reason: string;
  targetService: string;
  networkPath: string[];
}

export type McpTemplateType = 'http-json' | 'dns-check' | 'data-transform' | 'blank';

export interface McpPluginSpec {
  pluginName: string;
  toolName: string;
  description: string;
  template: McpTemplateType;
  port: number;
  paramName: string;
  paramType: 'str' | 'int' | 'bool';
  endpointUrl?: string;
}

export interface ParsedSegment {
  type: 'text' | 'code';
  content: string;
  language?: string;
  fileHint?: string;
}

export const DEPLOYMENT_PROFILES: DeploymentProfile[] = [
  {
    id: 'oracle-arm',
    name: 'Oracle Cloud Always Free',
    subtitle: '4 ARM OCPU · 24 GB RAM · 200 GB disk',
    providerMode: 'bifrost',
    siteAddress: 'ship.example.org',
    cookieSecure: true,
    defaultModel: 'ollama/qwen3.5:7b',
    freeTierModel: 'qwen3.5:14b',
    freeTierBaseUrl: '',
    web3RpcUrl: 'https://ethereum-rpc.publicnode.com',
    composeNotes: 'Přidá paměťové limity (Ollama 10g, Postgres 4g, agent-core 2g) bezpečné pro 24 GB RAM.',
  },
  {
    id: 'kaggle-t4',
    name: 'Kaggle 2× T4 / Colab tunel',
    subtitle: '32 GB VRAM přes cloudflared bez API klíče',
    providerMode: 'free_tier',
    siteAddress: ':80',
    cookieSecure: false,
    defaultModel: 'ollama/qwen3.5:latest',
    freeTierModel: 'qwen3.5:14b',
    freeTierBaseUrl: 'https://xxxx.trycloudflare.com/v1',
    web3RpcUrl: 'https://ethereum-rpc.publicnode.com',
    composeNotes: 'Přepne AI_PROVIDER_MODE=free_tier a nasměruje inference na trycloudflare.com/v1 tunel.',
  },
  {
    id: 'local-gpu',
    name: 'Lokální PC / Mac Mini',
    subtitle: '100% lokální soukromí a vlastní GPU',
    providerMode: 'bifrost',
    siteAddress: ':80',
    cookieSecure: false,
    defaultModel: 'ollama/qwen3.5:latest',
    freeTierModel: 'qwen3.5:14b',
    freeTierBaseUrl: '',
    web3RpcUrl: 'https://ethereum-rpc.publicnode.com',
    composeNotes: 'Výchozí lokální konfigurace bez veřejné domény a bez externího tunelu.',
  },
  {
    id: 'web3-dev',
    name: 'Web3 Dev + Foundry Anvil',
    subtitle: 'Izolovaný lokální testnet v net_vault',
    providerMode: 'bifrost',
    siteAddress: ':80',
    cookieSecure: false,
    defaultModel: 'ollama/qwen3.5:latest',
    freeTierModel: 'qwen3.5:14b',
    freeTierBaseUrl: '',
    web3RpcUrl: 'http://anvil:8545',
    composeNotes: 'Směruje web3-broker přímo na lokální kontejner http://anvil:8545 (make up-web3dev).',
  },
];

export const BUILTIN_MCP_TOOLS: Array<{ name: string; service: string; category: string }> = [
  { name: 'osint_dns_and_email_auth', service: 'mcp-osint', category: 'OSINT' },
  { name: 'osint_rdap_lookup', service: 'mcp-osint', category: 'OSINT' },
  { name: 'osint_crtsh_subdomains', service: 'mcp-osint', category: 'OSINT' },
  { name: 'osint_shodan_internetdb', service: 'mcp-osint', category: 'OSINT' },
  { name: 'osint_wayback_snapshots', service: 'mcp-osint', category: 'OSINT' },
  { name: 'osint_http_and_tls_audit', service: 'mcp-osint', category: 'OSINT' },
  { name: 'osint_cve_lookup', service: 'mcp-osint', category: 'OSINT' },
  { name: 'osint_asn_bgp_lookup', service: 'mcp-osint', category: 'OSINT' },
  { name: 'osint_security_headers_grade', service: 'mcp-osint', category: 'OSINT' },
  { name: 'osint_robots_and_security_txt', service: 'mcp-osint', category: 'OSINT' },
  { name: 'osint_ip_reverse_ptr', service: 'mcp-osint', category: 'OSINT' },
  { name: 'osint_urlhaus_passive_check', service: 'mcp-osint', category: 'OSINT' },
  { name: 'osint_domain_risk_correlate', service: 'mcp-osint', category: 'OSINT' },
  { name: 'memory_store', service: 'mcp-memory', category: 'Paměť & S3' },
  { name: 'memory_search', service: 'mcp-memory', category: 'Paměť & S3' },
  { name: 'artifact_put', service: 'mcp-memory', category: 'Paměť & S3' },
  { name: 'artifact_get', service: 'mcp-memory', category: 'Paměť & S3' },
  { name: 'artifact_list', service: 'mcp-memory', category: 'Paměť & S3' },
  { name: 'web3_get_balance_and_gas', service: 'web3-broker', category: 'Web3' },
  { name: 'web3_simulate_eth_call', service: 'web3-broker', category: 'Web3' },
  { name: 'web3_sign_and_send_policy_checked', service: 'web3-broker', category: 'Web3' },
];

function splitLinesPreserve(text: string): string[] {
  if (text.length === 0) return [];
  return text.replace(/\r\n/g, '\n').split('\n');
}

/**
 * Computes a line-level LCS diff and unified patch string.
 */
export function computeUnifiedDiff(
  original: string,
  modified: string,
  filePath = 'file'
): FileDiffResult {
  const a = splitLinesPreserve(original);
  const b = splitLinesPreserve(modified);

  if (original === modified) {
    return { lines: [], added: 0, removed: 0, hasChanges: false, unifiedPatch: '' };
  }

  // Fallback for very large files to keep UI snappy
  const maxMatrix = 350000;
  let diffLines: DiffLine[] = [];

  if (a.length * b.length <= maxMatrix) {
    const m = a.length;
    const n = b.length;
    const dp = new Int32Array((m + 1) * (n + 1));
    const stride = n + 1;

    for (let i = m - 1; i >= 0; i--) {
      for (let j = n - 1; j >= 0; j--) {
        if (a[i] === b[j]) {
          dp[i * stride + j] = dp[(i + 1) * stride + (j + 1)] + 1;
        } else {
          const down = dp[(i + 1) * stride + j];
          const right = dp[i * stride + (j + 1)];
          dp[i * stride + j] = down >= right ? down : right;
        }
      }
    }

    let i = 0;
    let j = 0;
    while (i < m && j < n) {
      if (a[i] === b[j]) {
        diffLines.push({ type: 'context', content: a[i], oldLine: i + 1, newLine: j + 1 });
        i++;
        j++;
      } else if (dp[(i + 1) * stride + j] >= dp[i * stride + (j + 1)]) {
        diffLines.push({ type: 'removed', content: a[i], oldLine: i + 1 });
        i++;
      } else {
        diffLines.push({ type: 'added', content: b[j], newLine: j + 1 });
        j++;
      }
    }
    while (i < m) {
      diffLines.push({ type: 'removed', content: a[i], oldLine: i + 1 });
      i++;
    }
    while (j < n) {
      diffLines.push({ type: 'added', content: b[j], newLine: j + 1 });
      j++;
    }
  } else {
    // Prefix/suffix fallback for huge inputs
    let start = 0;
    while (start < a.length && start < b.length && a[start] === b[start]) start++;
    let endA = a.length - 1;
    let endB = b.length - 1;
    while (endA >= start && endB >= start && a[endA] === b[endB]) {
      endA--;
      endB--;
    }
    for (let i = 0; i < start; i++) {
      diffLines.push({ type: 'context', content: a[i], oldLine: i + 1, newLine: i + 1 });
    }
    for (let i = start; i <= endA; i++) {
      diffLines.push({ type: 'removed', content: a[i], oldLine: i + 1 });
    }
    for (let j = start; j <= endB; j++) {
      diffLines.push({ type: 'added', content: b[j], newLine: j + 1 });
    }
    for (let i = endA + 1, j = endB + 1; i < a.length; i++, j++) {
      diffLines.push({ type: 'context', content: a[i], oldLine: i + 1, newLine: j + 1 });
    }
  }

  let added = 0;
  let removed = 0;
  for (const line of diffLines) {
    if (line.type === 'added') added++;
    if (line.type === 'removed') removed++;
  }

  const patchHeader = [
    `--- a/${filePath}`,
    `+++ b/${filePath}`,
    `@@ -1,${a.length} +1,${b.length} @@`,
  ];
  const patchBody = diffLines.map((l) => {
    if (l.type === 'added') return `+${l.content}`;
    if (l.type === 'removed') return `-${l.content}`;
    return ` ${l.content}`;
  });

  return {
    lines: diffLines,
    added,
    removed,
    hasChanges: added > 0 || removed > 0,
    unifiedPatch: [...patchHeader, ...patchBody].join('\n'),
  };
}

export function buildFullPatch(
  baseFiles: ProjectFile[],
  overrides: Record<string, string>,
  customFiles: ProjectFile[] = []
): string {
  const sections: string[] = [];

  for (const file of baseFiles) {
    const effective = getEffectiveContent(file, overrides);
    if (effective !== file.content) {
      const diff = computeUnifiedDiff(file.content, effective, file.path);
      if (diff.unifiedPatch) sections.push(diff.unifiedPatch);
    }
  }

  for (const cf of customFiles) {
    const effective = getEffectiveContent(cf, overrides);
    const lines = splitLinesPreserve(effective);
    sections.push(
      [
        `--- /dev/null`,
        `+++ b/${cf.path}`,
        `@@ -0,0 +1,${lines.length} @@`,
        ...lines.map((l) => `+${l}`),
      ].join('\n')
    );
  }

  return sections.join('\n\n');
}

function validateYamlBasic(path: string, content: string): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const lines = splitLinesPreserve(content);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.trim() === '' || line.trimStart().startsWith('#')) continue;
    const leading = line.match(/^[ \t]*/)?.[0] ?? '';
    if (leading.includes('\t')) {
      issues.push({
        id: `${path}:yaml-tab:${i + 1}`,
        path,
        line: i + 1,
        severity: 'error',
        code: 'YAML_TAB_INDENT',
        message: 'YAML nesmí používat tabulátory k odsazení — nahraďte je mezerami.',
      });
    } else if (leading.length % 2 !== 0) {
      issues.push({
        id: `${path}:yaml-odd:${i + 1}`,
        path,
        line: i + 1,
        severity: 'warning',
        code: 'YAML_ODD_INDENT',
        message: `Lichý počet mezer v odsazení (${leading.length}). Doporučuje se násobek 2.`,
      });
    }
  }
  return issues;
}

function validateMakefile(path: string, content: string): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const lines = splitLinesPreserve(content);
  let inRecipe = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.trim() === '' || line.trimStart().startsWith('#')) continue;
    if (/^[A-Za-z0-9_.-]+:/.test(line) && !line.startsWith('\t')) {
      inRecipe = true;
      continue;
    }
    if (inRecipe) {
      if (line.startsWith('\t')) continue;
      if (/^ {2,}/.test(line)) {
        issues.push({
          id: `${path}:make-space:${i + 1}`,
          path,
          line: i + 1,
          severity: 'error',
          code: 'MAKEFILE_SPACE_RECIPE',
          message: 'Řádek receptu v Makefile musí začínat skutečným tabulátorem (\\t), ne mezerami.',
        });
      } else {
        inRecipe = false;
      }
    }
  }
  return issues;
}

function validateEnvText(path: string, content: string): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const kv: Record<string, string> = {};
  const lines = splitLinesPreserve(content);

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) {
      issues.push({
        id: `${path}:env-syntax:${i + 1}`,
        path,
        line: i + 1,
        severity: 'warning',
        code: 'ENV_SYNTAX',
        message: 'Řádek neobsahuje znak „=“. Očekává se formát KLÍČ=HODNOTA.',
      });
      continue;
    }
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim();
    kv[key] = val;

    if (
      /replace_with/i.test(val) ||
      (key.endsWith('_SECRET') || key.endsWith('_PASSWORD') || key.endsWith('_SECRET_KEY')) &&
        val.length > 0 &&
        val.length < 12 &&
        path === '.env'
    ) {
      issues.push({
        id: `${path}:env-secret:${i + 1}`,
        path,
        line: i + 1,
        severity: path === '.env' ? 'error' : 'warning',
        code: 'ENV_WEAK_SECRET',
        message: `Proměnná ${key} obsahuje zástupný text nebo příliš krátké heslo.`,
      });
    }
  }

  if (kv.COOKIE_SECURE === 'true' && (kv.SITE_ADDRESS === ':80' || kv.SITE_ADDRESS?.startsWith('http://'))) {
    issues.push({
      id: `${path}:env-cookie-https`,
      path,
      severity: 'warning',
      code: 'ENV_COOKIE_HTTP_MISMATCH',
      message: 'COOKIE_SECURE=true s HTTP adresou (:80) způsobí, že prohlížeč neuloží session cookie.',
    });
  }

  if (kv.AI_PROVIDER_MODE === 'free_tier' && !kv.FREE_TIER_BASE_URL) {
    issues.push({
      id: `${path}:env-free-url-missing`,
      path,
      severity: 'warning',
      code: 'ENV_FREE_TIER_URL_MISSING',
      message: 'AI_PROVIDER_MODE=free_tier vyžaduje vyplněnou adresu FREE_TIER_BASE_URL.',
    });
  }

  if (kv.FREE_TIER_BASE_URL && /xxxx\.trycloudflare\.com/i.test(kv.FREE_TIER_BASE_URL)) {
    issues.push({
      id: `${path}:env-tunnel-placeholder`,
      path,
      severity: 'warning',
      code: 'ENV_TUNNEL_PLACEHOLDER',
      message: 'FREE_TIER_BASE_URL stále obsahuje ukázkovou adresu xxxx.trycloudflare.com.',
    });
  }

  return issues;
}

export function validateProjectFiles(
  baseFiles: ProjectFile[],
  overrides: Record<string, string>,
  customFiles: ProjectFile[] = [],
  attachedEnvContent?: string | null
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const all = [...baseFiles, ...customFiles];

  for (const file of all) {
    const content = getEffectiveContent(file, overrides);

    if (file.path === 'config/bifrost/config.json') {
      issues.push(...validateBifrostRouterConfig(content, file.path));
    } else if (file.path.endsWith('.json')) {
      try {
        JSON.parse(content);
      } catch (err) {
        issues.push({
          id: `${file.path}:json`,
          path: file.path,
          severity: 'error',
          code: 'JSON_INVALID',
          message: `Neplatný JSON: ${err instanceof Error ? err.message : 'chyba syntaxe'}`,
        });
      }
    } else if (file.path.endsWith('.yml') || file.path.endsWith('.yaml')) {
      issues.push(...validateYamlBasic(file.path, content));
    } else if (file.path === 'Makefile') {
      issues.push(...validateMakefile(file.path, content));
    } else if (file.path === 'scripts/bootstrap.sh') {
      if (!content.startsWith('#!/usr/bin/env bash') && !content.startsWith('#!/bin/bash') && !content.startsWith('#!/bin/sh')) {
        issues.push({
          id: `${file.path}:shebang`,
          path: file.path,
          line: 1,
          severity: 'warning',
          code: 'SHELL_SHEBANG_MISSING',
          message: 'Skript bootstrap.sh postrádá standardní shebang hlavičku (#!/usr/bin/env bash).',
        });
      }
    } else if (file.path === '.env.example') {
      // Only warn on .env.example syntax issues, not expected replace_with_* template placeholders
      const envExampleIssues = validateEnvText(file.path, content).filter(
        (iss) => iss.code === 'ENV_SYNTAX'
      );
      issues.push(...envExampleIssues);
    } else if (file.path.startsWith('plugins/') && file.path.endsWith('.py')) {
      if (!content.includes('@mcp.tool')) {
        issues.push({
          id: `${file.path}:plugin-tool`,
          path: file.path,
          severity: 'warning',
          code: 'MCP_TOOL_DECORATOR_MISSING',
          message: 'Plugin v plugins/ neobsahuje dekorátor @mcp.tool() — mcp-runner nemusí nástroj vystavit.',
        });
      }
    }
  }

  if (attachedEnvContent) {
    issues.push(...validateEnvText('.env', attachedEnvContent));
  }

  return issues;
}

export function evaluateCelPolicy(
  toolNameRaw: string,
  scopes: string[],
  role: 'user' | 'admin'
): CelEvalResult {
  const toolName = toolNameRaw.trim();
  const isAdmin = role === 'admin';
  const hasScope = (s: string) => scopes.includes(s);

  if (!toolName) {
    return {
      toolName: '',
      allowed: false,
      ruleGroup: 'Neplatný požadavek',
      expression: 'size(mcp.tool.name) > 0',
      reason: 'Název nástroje nesmí být prázdný.',
      targetService: 'agentgateway',
      networkPath: ['net_edge', 'net_core'],
    };
  }

  if (toolName.startsWith('osint_')) {
    const allowed = hasScope('osint:run') || isAdmin;
    return {
      toolName,
      allowed,
      ruleGroup: 'OSINT nástroje',
      expression: 'mcp.tool.name.startsWith("osint_") && ("osint:run" in jwt.scopes || "admin" in jwt.roles)',
      reason: allowed
        ? 'JWT obsahuje scope osint:run nebo roli admin.'
        : 'Chybí scope osint:run (ani role admin není nastavena).',
      targetService: 'mcp-osint',
      networkPath: ['net_edge', 'net_core', 'net_egress'],
    };
  }

  const memoryTools = ['memory_store', 'memory_search', 'artifact_put', 'artifact_get', 'artifact_list'];
  if (memoryTools.includes(toolName)) {
    const allowed = hasScope('chat:write') || isAdmin;
    return {
      toolName,
      allowed,
      ruleGroup: 'Paměť a S3',
      expression:
        'mcp.tool.name in ["memory_store", "memory_search", "artifact_put", "artifact_get", "artifact_list"] && ("chat:write" in jwt.scopes || "admin" in jwt.roles)',
      reason: allowed
        ? 'Přístup do pgvectorscale a SeaweedFS S3 povolen díky chat:write nebo admin.'
        : 'Chybí scope chat:write pro zápis/čtení paměti a artefaktů.',
      targetService: 'mcp-memory',
      networkPath: ['net_edge', 'net_core'],
    };
  }

  if (toolName === 'web3_get_balance_and_gas' || toolName === 'web3_simulate_eth_call') {
    const allowed = hasScope('web3:read') || isAdmin;
    return {
      toolName,
      allowed,
      ruleGroup: 'Web3 čtení & simulace',
      expression:
        'mcp.tool.name in ["web3_get_balance_and_gas", "web3_simulate_eth_call"] && ("web3:read" in jwt.scopes || "admin" in jwt.roles)',
      reason: allowed
        ? 'Read-only simulace a čtení zůstatků povoleny.'
        : 'Chybí scope web3:read nebo role admin.',
      targetService: 'web3-broker',
      networkPath: ['net_edge', 'net_core', 'net_vault', 'net_egress'],
    };
  }

  if (toolName === 'web3_sign_and_send_policy_checked') {
    const allowed = hasScope('web3:sign');
    return {
      toolName,
      allowed,
      ruleGroup: 'Web3 podpis transakce',
      expression: 'mcp.tool.name == "web3_sign_and_send_policy_checked" && "web3:sign" in jwt.scopes',
      reason: allowed
        ? 'Pozor: přítomen vysoce rizikový scope web3:sign — podpis transakce projde jen po policy kontrole ve web3-broker.'
        : 'Správně zablokováno: samotná role admin nestačí, vyžaduje se explicitní scope web3:sign (obrana proti prompt injection).',
      targetService: 'web3-broker',
      networkPath: ['net_edge', 'net_core', 'net_vault'],
    };
  }

  const allowed = !toolName.startsWith('web3_') && (hasScope('chat:write') || isAdmin);
  return {
    toolName,
    allowed,
    ruleGroup: 'Dynamické pluginy',
    expression:
      '!mcp.tool.name.startsWith("osint_") && !mcp.tool.name.startsWith("web3_") && ... && ("chat:write" in jwt.scopes || "admin" in jwt.roles)',
    reason: toolName.startsWith('web3_')
      ? 'Neznámý Web3 nástroj je implicitně zamítnut pravidlem deny-by-default.'
      : allowed
        ? 'Dynamický plugin z mcp-runner povolen přes chat:write nebo admin.'
        : 'Pro spuštění dynamického MCP pluginu chybí scope chat:write nebo role admin.',
    targetService: 'mcp-runner',
    networkPath: ['net_edge', 'net_core', 'net_egress'],
  };
}

function sanitizeIdentifier(raw: string, fallback: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!cleaned) return fallback;
  return /^[0-9]/.test(cleaned) ? `p_${cleaned}` : cleaned;
}

export function generateMcpPluginCode(spec: McpPluginSpec): {
  path: string;
  content: string;
  description: string;
  gatewayHint: string;
} {
  const slug = sanitizeIdentifier(spec.pluginName, 'custom_plugin').replace(/_/g, '-');
  const fnName = sanitizeIdentifier(spec.toolName, 'run_custom_tool');
  const paramName = sanitizeIdentifier(spec.paramName, 'target');
  const port = Number.isFinite(spec.port) && spec.port >= 8100 && spec.port <= 8199 ? Math.round(spec.port) : 8101;
  const safeDesc = (spec.description.trim() || `Vlastní MCP nástroj ${fnName}`).replace(/"/g, "'");
  const endpoint = (spec.endpointUrl || 'https://api.example.org/data').trim();

  let body = '';
  let imports = 'import json\nfrom mcp.server import MCPServer\nfrom mcp.server.transport_security import TransportSecuritySettings';

  if (spec.template === 'http-json') {
    imports =
      'import ipaddress\nimport json\nimport socket\nfrom urllib.parse import urlparse\n\nimport httpx\nfrom mcp.server import MCPServer\nfrom mcp.server.transport_security import TransportSecuritySettings';
    body = `def _assert_public_url(url: str) -> None:
    parsed = urlparse(url)
    if parsed.scheme not in ("https", "http") or not parsed.hostname:
        raise ValueError("Neplatna URL adresa.")
    for info in socket.getaddrinfo(parsed.hostname, None):
        ip = ipaddress.ip_address(info[4][0])
        if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_multicast:
            raise ValueError(f"SSRF ochrana: zakazana IP {ip}")


@mcp.tool()
async def ${fnName}(${paramName}: ${spec.paramType}) -> str:
    """${safeDesc}"""
    url = f"${endpoint}?q={${paramName}}"
    _assert_public_url(url)
    async with httpx.AsyncClient(timeout=10.0, follow_redirects=False) as client:
        resp = await client.get(url)
        resp.raise_for_status()
        return resp.text[:8000]`;
  } else if (spec.template === 'dns-check') {
    imports =
      'import json\nimport dns.resolver\nfrom mcp.server import MCPServer\nfrom mcp.server.transport_security import TransportSecuritySettings';
    body = `@mcp.tool()
async def ${fnName}(${paramName}: ${spec.paramType}) -> str:
    """${safeDesc}"""
    resolver = dns.resolver.Resolver()
    resolver.timeout = 4.0
    resolver.lifetime = 6.0
    target = str(${paramName}).strip().lower().rstrip(".")
    records: dict[str, list[str]] = {}
    for rtype in ("A", "TXT", "MX"):
        try:
            records[rtype] = [r.to_text().strip('"') for r in resolver.resolve(target, rtype)]
        except Exception:
            records[rtype] = []
    return json.dumps({"target": target, "records": records}, ensure_ascii=False, indent=2)`;
  } else if (spec.template === 'data-transform') {
    body = `@mcp.tool()
async def ${fnName}(${paramName}: ${spec.paramType}) -> str:
    """${safeDesc}"""
    raw = str(${paramName})
    return json.dumps(
        {
            "tool": "${fnName}",
            "length": len(raw),
            "preview": raw[:240],
        },
        ensure_ascii=False,
        indent=2,
    )`;
  } else {
    body = `@mcp.tool()
async def ${fnName}(${paramName}: ${spec.paramType}) -> str:
    """${safeDesc}"""
    return json.dumps({"status": "ok", "input": ${paramName}}, ensure_ascii=False, indent=2)`;
  }

  const content = `${imports}

mcp = MCPServer("ship-plugin-${slug}")


${body}


if __name__ == "__main__":
    mcp.run(
        transport="streamable-http",
        host="0.0.0.0",
        port=${port},
        stateless_http=True,
        transport_security=TransportSecuritySettings(
            allowed_hosts=["localhost:*", "127.0.0.1:*", "mcp-runner:*", "agentgateway:*"]
        ),
    )
`;

  const gatewayHint = `- name: plugin-${slug}
  mcp:
    targets:
      - name: ${slug}
        mcp:
          host: http://mcp-runner:${port}/mcp`;

  return {
    path: `plugins/${slug}.py`,
    content,
    description: safeDesc,
    gatewayHint,
  };
}

export function applyComposeProfile(composeYaml: string, profileId: DeployProfileId): string {
  // Remove any previously injected comment marker at the top
  const stripped = composeYaml.replace(/^# Profile:.*\n/, '');
  const profile = DEPLOYMENT_PROFILES.find((p) => p.id === profileId);
  if (!profile) return stripped;

  let updated = `# Profile: ${profile.id} (${profile.name})\n${stripped}`;

  if (profileId === 'oracle-arm') {
    // Ensure safe memory limits exist for 24 GB RAM ARM host
    if (!updated.includes('mem_limit: 10g')) {
      updated = updated.replace(
        'container_name: ship-ollama\n    restart: unless-stopped',
        'container_name: ship-ollama\n    restart: unless-stopped\n    mem_limit: 10g'
      );
    }
    if (!updated.includes('mem_limit: 4g')) {
      updated = updated.replace(
        'container_name: ship-postgres\n    restart: unless-stopped',
        'container_name: ship-postgres\n    restart: unless-stopped\n    mem_limit: 4g'
      );
    }
    if (!updated.includes('mem_limit: 2g\n    environment:\n      AI_PROVIDER_MODE')) {
      updated = updated.replace(
        'container_name: ship-agent-core\n    restart: unless-stopped',
        'container_name: ship-agent-core\n    restart: unless-stopped\n    mem_limit: 2g'
      );
    }
  } else if (profileId === 'web3-dev') {
    updated = updated.replace(
      'RPC_URL: "${WEB3_RPC_URL:-https://ethereum-rpc.publicnode.com}"',
      'RPC_URL: "${WEB3_RPC_URL:-http://anvil:8545}"'
    );
  }

  return updated;
}

/**
 * Splits markdown response into plain text and fenced code blocks,
 * trying to detect a target repository file path from fence metadata or preceding lines.
 */
export function extractCodeBlocks(markdown: string, knownPaths: string[] = []): ParsedSegment[] {
  const segments: ParsedSegment[] = [];
  const regex = /```([^\n`]*)\n([\s\S]*?)```/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(markdown)) !== null) {
    if (match.index > lastIndex) {
      const textBefore = markdown.slice(lastIndex, match.index);
      if (textBefore.trim()) {
        segments.push({ type: 'text', content: textBefore.trim() });
      }
    }

    const info = (match[1] || '').trim();
    const code = match[2].replace(/\n$/, '');
    const tokens = info.split(/\s+/).filter(Boolean);
    const language = tokens[0] || '';
    let fileHint = tokens.find((t) => t.includes('/') || t.includes('.'));

    if (!fileHint && knownPaths.length > 0) {
      const windowStart = Math.max(lastIndex, match.index - 260);
      const contextWindow = markdown.slice(windowStart, match.index);
      let bestPos = -1;
      for (const p of knownPaths) {
        const base = p.split('/').pop() ?? '';
        const posFull = contextWindow.lastIndexOf(p);
        const posBase = base.length >= 6 ? contextWindow.lastIndexOf(base) : -1;
        const pos = Math.max(posFull, posBase);
        if (pos > bestPos) {
          bestPos = pos;
          fileHint = p;
        }
      }
    }

    segments.push({
      type: 'code',
      content: code,
      language: language || undefined,
      fileHint,
    });
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < markdown.length) {
    const rest = markdown.slice(lastIndex);
    if (rest.trim()) {
      segments.push({ type: 'text', content: rest.trim() });
    }
  }

  if (segments.length === 0 && markdown.trim()) {
    segments.push({ type: 'text', content: markdown.trim() });
  }

  return segments;
}
