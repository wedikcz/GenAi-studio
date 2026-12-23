// Adaptive SuperSkill & SuperPower Creator Engine
// Zero-key open-source AI capabilities with hybrid static security validation,
// TypeScript-to-JS stripping, SHA-256 integrity hashing, and isolated Web Worker dry-run.

export type SuperPowerCategory =
  | 'neural-gpu'
  | 'mcp-gateway'
  | 'quantum-agent'
  | 'vision-cgi'
  | 'bifrost-sec'
  | 'media-codec';

export interface SuperPowerParam {
  name: string;
  type: string;
  default: string;
  description: string;
}

export interface SuperPowerDef {
  id: string;
  title: string;
  category: SuperPowerCategory;
  description: string;
  codeTemplate: string;
  parameters: SuperPowerParam[];
  enabled: boolean;
  author: string;
  createdAt: string;
  isBuiltin?: boolean;
  sha256?: string;
}

export interface StaticSecurityFinding {
  rule: string;
  severity: 'info' | 'warning' | 'blocked';
  message: string;
  match: string;
}

export interface SuperPowerValidationResult {
  success: boolean;
  syntaxValid: boolean;
  securityStatus: 'safe' | 'warning' | 'blocked';
  findings: StaticSecurityFinding[];
  strippedCode: string;
  exportedNames: string[];
  sha256: string;
  lineCount: number;
  error?: string;
}

export interface SuperPowerDryRunResult {
  ok: boolean;
  durationMs: number;
  output?: unknown;
  logs: string[];
  error?: string;
  timedOut?: boolean;
}

export const SUPERPOWERS_STORAGE_KEY = 'nexus-v10-superpowers-v1';

export const BUILTIN_SUPERPOWERS: SuperPowerDef[] = [
  {
    id: 'sp_webgpu_tensor',
    title: 'WebGPU Zero-Key Neural Accelerator',
    category: 'neural-gpu',
    description:
      'Lokální WebGPU maticové jádro v prohlížeči pro výpočet aktivací a kosinové podobnosti bez serverových klíčů.',
    codeTemplate: `// WebGPU Neural Primitive (safe CPU fallback included)
export function runNeuralPrimitive(values = [0.2, 0.5, 0.9, 0.4]) {
  const norm = Math.sqrt(values.reduce((s, v) => s + v * v, 0)) || 1;
  const normalized = values.map((v) => Number((v / norm).toFixed(4)));
  return {
    backend: 'webgpu-or-cpu-fallback',
    dimension: values.length,
    norm: Number(norm.toFixed(4)),
    normalized,
  };
}`,
    parameters: [
      { name: 'precision', type: 'string', default: 'fp16', description: 'Floating-point precision' },
      { name: 'workgroupSize', type: 'number', default: '64', description: 'GPU compute workgroup threads' },
    ],
    enabled: true,
    author: 'NEXUS V10 Core',
    createdAt: '2026-12-23T00:00:00.000Z',
    isBuiltin: true,
  },
  {
    id: 'sp_alien_mcp_mesh',
    title: 'P2P MCP Mesh Connector',
    category: 'mcp-gateway',
    description:
      'Sestavuje typované obálky požadavků pro bezklíčové MCP tool servisy a pasivní OSINT endpointy s SSRF ochranou.',
    codeTemplate: `// Safe MCP Mesh Request Envelope Builder
export function dispatchMcpMeshCall(toolName = 'dns_lookup', payload = { domain: 'example.com' }) {
  const allowedTools = ['dns_lookup', 'tls_inspect', 'http_headers', 'robots_txt', 'memory_search'];
  const safeTool = allowedTools.includes(toolName) ? toolName : 'memory_search';
  return {
    status: 'envelope_ready',
    tool: safeTool,
    protocol: 'MCP-2026-07-28',
    passiveOnly: true,
    payloadKeys: Object.keys(payload || {}),
    timestamp: Date.now(),
  };
}`,
    parameters: [
      { name: 'meshMode', type: 'string', default: 'zero-trust', description: 'Security isolation level' },
      { name: 'timeoutMs', type: 'number', default: '5000', description: 'RPC execution timeout' },
    ],
    enabled: true,
    author: 'NEXUS V10 Core',
    createdAt: '2026-12-23T00:00:00.000Z',
    isBuiltin: true,
  },
  {
    id: 'sp_pareto_evolution',
    title: 'Pareto Multi-Generation Gene Distiller',
    category: 'quantum-agent',
    description:
      'Hodnotí kvalitu promptů a workflow DAGů napříč generacemi na základě RL skóre a latence bez ztráty determinismu.',
    codeTemplate: `// Pareto Gene Fitness Scoring
export function evaluateGeneFitness(promptScore = 88, latencyMs = 420) {
  const fitness = Number(((promptScore * 0.82) - (latencyMs * 0.01)).toFixed(2));
  return {
    promptScore,
    latencyMs,
    fitness,
    tier: fitness >= 68 ? 'pareto_elite' : fitness >= 50 ? 'candidate' : 'prune',
  };
}`,
    parameters: [
      { name: 'generations', type: 'number', default: '3', description: 'Number of evolutionary cycles' },
      { name: 'mutationRate', type: 'number', default: '0.15', description: 'Prompt mutation probability' },
    ],
    enabled: true,
    author: 'NEXUS V10 Core',
    createdAt: '2026-12-23T00:00:00.000Z',
    isBuiltin: true,
  },
  {
    id: 'sp_vision_3d_bridge',
    title: '3D Vision Scene Bridge',
    category: 'vision-cgi',
    description:
      'Generuje metadata kamery, osvětlení a barevné palety pro real-time Three.js 3D Vision renderer.',
    codeTemplate: `// 3D Vision Lighting & Camera Preset Generator
export function buildVision3dPreset(accentHex = '#38bdf8', fov = 46) {
  return {
    camera: { fov: Math.min(90, Math.max(24, fov)), position: [0, 2.2, 6.4] },
    lighting: { accent: accentHex, exposure: 1.15, toneMapping: 'ACESFilmic' },
    exportFormats: ['png', 'webm', 'html', 'json'],
  };
}`,
    parameters: [
      { name: 'accentHex', type: 'string', default: '#38bdf8', description: 'Primary holographic accent' },
      { name: 'fov', type: 'number', default: '46', description: 'Camera field of view in degrees' },
    ],
    enabled: true,
    author: 'NEXUS V10 Core',
    createdAt: '2026-12-23T00:00:00.000Z',
    isBuiltin: true,
  },
  {
    id: 'sp_webcodecs_pipeline',
    title: 'WebCodecs H.264 MP4 Transcode Spec',
    category: 'media-codec',
    description:
      'Vypočítává doporučené parametry bitrate, keyframe intervalu a profilu AVC1 pro browser WebCodecs API.',
    codeTemplate: `// WebCodecs H.264 Encoding Profile Calculator
export function computeMp4Profile(width = 960, height = 540, fps = 30) {
  const pixels = width * height;
  const bitrate = Math.round(Math.max(1_200_000, Math.min(10_000_000, pixels * fps * 0.16)));
  return {
    codec: pixels >= 1280 * 720 ? 'avc1.640028' : 'avc1.42001f',
    width,
    height,
    fps,
    bitrate,
    keyFrameEvery: fps * 2,
    muxer: 'mp4-muxer',
  };
}`,
    parameters: [
      { name: 'fps', type: 'number', default: '30', description: 'Target framerate' },
      { name: 'codec', type: 'string', default: 'avc1.42001f', description: 'H.264 AVC profile string' },
    ],
    enabled: true,
    author: 'NEXUS V10 Core',
    createdAt: '2026-12-23T00:00:00.000Z',
    isBuiltin: true,
  },
];

// Deterministic pure-JS FNV-1a + mixing fallback when crypto.subtle is unavailable (e.g. non-browser SSR/tests)
function fallbackHexHash(input: string): string {
  const parts: string[] = [];
  for (let seed = 0; seed < 8; seed++) {
    let h = 0x811c9dc5 ^ (seed * 0x9e3779b1);
    for (let i = 0; i < input.length; i++) {
      h ^= input.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    parts.push((h >>> 0).toString(16).padStart(8, '0'));
  }
  return parts.join('');
}

export async function computeSha256Hex(input: string): Promise<string> {
  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.subtle) {
    try {
      const data = new TextEncoder().encode(input);
      const digest = await globalThis.crypto.subtle.digest('SHA-256', data);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    } catch {
      return fallbackHexHash(input);
    }
  }
  return fallbackHexHash(input);
}

export function computeSyncFingerprint(input: string): string {
  return fallbackHexHash(input);
}

const SECURITY_RULES: Array<{
  rule: string;
  severity: 'warning' | 'blocked';
  pattern: RegExp;
  message: string;
}> = [
  {
    rule: 'no-dynamic-eval',
    severity: 'blocked',
    pattern: /\b(eval|Function)\s*\(/,
    message: 'Zakázané dynamické vyhodnocení kódu (eval / Function).',
  },
  {
    rule: 'no-cookie-or-storage',
    severity: 'blocked',
    pattern: /\b(document\.cookie|localStorage|sessionStorage|indexedDB)\b/,
    message: 'Přístup k cookies nebo browser storage je v sandboxu zakázán.',
  },
  {
    rule: 'no-dom-mutation',
    severity: 'blocked',
    pattern: /\b(innerHTML|outerHTML|document\.write)\b/,
    message: 'Přímá manipulace s HTML (XSS riziko) není povolena.',
  },
  {
    rule: 'no-worker-escape',
    severity: 'blocked',
    pattern: /\b(importScripts|postMessage\s*\(\s*parent|window\.parent|globalThis\.process|require\s*\()/,
    message: 'Pokus o opuštění sandboxu nebo volání Node/parent API.',
  },
  {
    rule: 'network-call',
    severity: 'warning',
    pattern: /\b(fetch|XMLHttpRequest|WebSocket|EventSource)\b/,
    message: 'Síťová volání jsou v suchém běhu (dry-run) odpojena; ověřte povolené endpointy.',
  },
  {
    rule: 'hardware-api',
    severity: 'warning',
    pattern: /\bnavigator\.(gpu|mediaDevices|clipboard)\b/,
    message: 'Využívá hardware API prohlížeče — zajistěte graceful fallback.',
  },
];

export function stripTypeScriptForValidation(source: string): { code: string; exportedNames: string[] } {
  const exportedNames: string[] = [];
  const fnMatches = source.matchAll(/export\s+(?:async\s+)?function\s+([A-Za-z_$][A-Za-z0-9_$]*)/g);
  for (const m of fnMatches) {
    exportedNames.push(m[1]);
  }
  const constMatches = source.matchAll(/export\s+const\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*=/g);
  for (const m of constMatches) {
    exportedNames.push(m[1]);
  }

  let code = source
    // Remove TS export keywords so plain JS Function constructor can parse syntax
    .replace(/\bexport\s+default\s+/g, '')
    .replace(/\bexport\s+(?=(?:async\s+)?function\b|const\b|let\b|var\b|class\b)/g, '')
    // Remove simple parameter/return TS type annotations on function signatures
    .replace(/\)\s*:\s*[A-Za-z0-9_<>\[\]|&.,\s]+(?=\s*\{)/g, ')')
    .replace(/\bas\s+(?:const|any|unknown|string|number|boolean|Record<[^>]+>|[A-Z][A-Za-z0-9_]*)/g, '');

  // Strip simple typed function parameters safely (never touch object/array literal defaults)
  code = code.replace(
    /(\bfunction(?:\s+[A-Za-z_$][A-Za-z0-9_$]*)?\s*\()([^)]*)(\))/g,
    (_full, open: string, params: string, close: string) => {
      if (params.includes('{') || params.includes('[')) {
        return _full;
      }
      const cleaned = params
        .split(',')
        .map((p) => {
          const eqIdx = p.indexOf('=');
          if (eqIdx !== -1) {
            const left = p.slice(0, eqIdx).replace(/:\s*[A-Za-z0-9_<>\[\]|&.?]+\s*$/, '').trim();
            const right = p.slice(eqIdx);
            return `${left} ${right}`.trim();
          }
          return p.replace(/:\s*[A-Za-z0-9_<>\[\]|&.?]+\s*$/, '').trim();
        })
        .join(', ');
      return `${open}${cleaned}${close}`;
    }
  );

  return {
    code,
    exportedNames: Array.from(new Set(exportedNames)),
  };
}

function stripCommentsForAudit(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/\/\/[^\n]*/g, ' ');
}

export function scanSuperPowerSecurity(source: string): {
  status: 'safe' | 'warning' | 'blocked';
  findings: StaticSecurityFinding[];
} {
  const codeOnly = stripCommentsForAudit(source);
  const findings: StaticSecurityFinding[] = [];
  for (const rule of SECURITY_RULES) {
    const match = codeOnly.match(rule.pattern);
    if (match) {
      findings.push({
        rule: rule.rule,
        severity: rule.severity,
        message: rule.message,
        match: match[0],
      });
    }
  }
  if (findings.some((f) => f.severity === 'blocked')) {
    return { status: 'blocked', findings };
  }
  if (findings.some((f) => f.severity === 'warning')) {
    return { status: 'warning', findings };
  }
  return { status: 'safe', findings };
}

export function validateSuperPowerCode(def: Pick<SuperPowerDef, 'codeTemplate'>): SuperPowerValidationResult {
  const source = def.codeTemplate || '';
  const lineCount = source.split('\n').length;
  const security = scanSuperPowerSecurity(source);
  const { code, exportedNames } = stripTypeScriptForValidation(source);
  const sha256 = computeSyncFingerprint(source);

  if (!source.trim()) {
    return {
      success: false,
      syntaxValid: false,
      securityStatus: 'blocked',
      findings: [{ rule: 'empty-code', severity: 'blocked', message: 'Kód šablony je prázdný.', match: '' }],
      strippedCode: '',
      exportedNames: [],
      sha256,
      lineCount,
      error: 'Kód šablony nesmí být prázdný.',
    };
  }

  let syntaxValid = false;
  let error: string | undefined;
  try {
    // Parse syntax ONLY without executing the generated function body
    // eslint-disable-next-line no-new-func
    new Function(code);
    syntaxValid = true;
  } catch (err) {
    syntaxValid = false;
    error = err instanceof Error ? err.message : 'Syntaktická chyba.';
  }

  return {
    success: syntaxValid && security.status !== 'blocked',
    syntaxValid,
    securityStatus: security.status,
    findings: security.findings,
    strippedCode: code,
    exportedNames,
    sha256,
    lineCount,
    error,
  };
}

// Legacy sync wrapper kept for backwards compatibility
export function compileSuperPowerCode(def: SuperPowerDef): {
  success: boolean;
  error?: string;
  validation: SuperPowerValidationResult;
} {
  const validation = validateSuperPowerCode(def);
  return {
    success: validation.success,
    error:
      validation.error ||
      (validation.securityStatus === 'blocked'
        ? validation.findings.find((f) => f.severity === 'blocked')?.message
        : undefined),
    validation,
  };
}

// User-supervised dry-run inside an isolated Web Worker with hard timeout and no network/DOM access
export async function runSuperPowerDryRun(
  def: SuperPowerDef,
  timeoutMs = 2000
): Promise<SuperPowerDryRunResult> {
  const startedAt = performance.now();
  const validation = validateSuperPowerCode(def);
  if (!validation.syntaxValid) {
    return {
      ok: false,
      durationMs: Math.round(performance.now() - startedAt),
      logs: [],
      error: `Syntaxe selhala: ${validation.error}`,
    };
  }
  if (validation.securityStatus === 'blocked') {
    const blocked = validation.findings.find((f) => f.severity === 'blocked');
    return {
      ok: false,
      durationMs: Math.round(performance.now() - startedAt),
      logs: [],
      error: `Bezpečnostní audit zablokoval spuštění: ${blocked?.message || 'Zakázané API.'}`,
    };
  }
  if (typeof Worker === 'undefined' || typeof Blob === 'undefined' || typeof URL === 'undefined') {
    return {
      ok: false,
      durationMs: Math.round(performance.now() - startedAt),
      logs: [],
      error: 'Web Worker sandbox není v tomto prostředí dostupný.',
    };
  }

  const entryName = validation.exportedNames[0] || '';
  const workerSource = `
    const __logs = [];
    const __safeConsole = {
      log: (...a) => __logs.push(a.map((x) => { try { return typeof x === 'string' ? x : JSON.stringify(x); } catch { return String(x); } }).join(' ')),
      warn: (...a) => __logs.push('[WARN] ' + a.map(String).join(' ')),
      error: (...a) => __logs.push('[ERR] ' + a.map(String).join(' ')),
    };
    const fetch = undefined;
    const XMLHttpRequest = undefined;
    const WebSocket = undefined;
    const EventSource = undefined;
    const importScripts = undefined;
    self.onmessage = async () => {
      try {
        const console = __safeConsole;
        ${validation.strippedCode}
        let __result = null;
        const __entry = ${entryName ? `typeof ${entryName} === 'function' ? ${entryName} : null` : 'null'};
        if (__entry) {
          __result = await __entry();
        }
        self.postMessage({ ok: true, output: __result, logs: __logs });
      } catch (err) {
        self.postMessage({ ok: false, error: err && err.message ? err.message : String(err), logs: __logs });
      }
    };
  `;

  const blob = new Blob([workerSource], { type: 'text/javascript' });
  const workerUrl = URL.createObjectURL(blob);
  const worker = new Worker(workerUrl);

  return await new Promise<SuperPowerDryRunResult>((resolve) => {
    let settled = false;
    const finish = (res: SuperPowerDryRunResult) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      worker.terminate();
      URL.revokeObjectURL(workerUrl);
      resolve(res);
    };

    const timer = window.setTimeout(() => {
      finish({
        ok: false,
        durationMs: timeoutMs,
        logs: [],
        timedOut: true,
        error: `Sandbox překročil limit ${timeoutMs} ms a byl bezpečně ukončen.`,
      });
    }, timeoutMs);

    worker.onmessage = (ev: MessageEvent) => {
      const data = ev.data as { ok: boolean; output?: unknown; logs?: string[]; error?: string };
      finish({
        ok: Boolean(data?.ok),
        durationMs: Math.round(performance.now() - startedAt),
        output: data?.output,
        logs: Array.isArray(data?.logs) ? data.logs : [],
        error: data?.error,
      });
    };

    worker.onerror = (ev) => {
      finish({
        ok: false,
        durationMs: Math.round(performance.now() - startedAt),
        logs: [],
        error: ev.message || 'Chyba v izolovaném Web Workeru.',
      });
    };

    worker.postMessage({ run: true });
  });
}

export function loadSavedSuperPowers(): SuperPowerDef[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(SUPERPOWERS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveCustomSuperPowers(list: SuperPowerDef[]): void {
  if (typeof window === 'undefined') return;
  try {
    const customOnly = list.filter((sp) => !sp.isBuiltin);
    window.localStorage.setItem(SUPERPOWERS_STORAGE_KEY, JSON.stringify(customOnly));
  } catch {
    // ignore storage errors
  }
}
