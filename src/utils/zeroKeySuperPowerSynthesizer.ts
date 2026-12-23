// Local Zero-Key SuperPower Synthesizer, Single-Pass Auto-Repair & 21-Agent Diff/Rollback Engine
// Runs 100% client-side with zero API keys or external requests.

import type { SuperAgentDef } from './superAgentEngine';
import {
  computeSyncFingerprint,
  validateSuperPowerCode,
  type SuperPowerCategory,
  type SuperPowerDef,
  type SuperPowerValidationResult,
} from './superPowerEngine';

export interface AutoRepairResult {
  repaired: boolean;
  originalCode: string;
  repairedCode: string;
  changes: string[];
}

export interface AgentSkillDiffItem {
  agentId: string;
  agentName: string;
  role: string;
  beforeSkills: string[];
  afterSkills: string[];
  addedSkillId: string | null;
  status: 'will_add' | 'already_present';
}

export interface InjectionSnapshot {
  id: string;
  superPowerId: string;
  superPowerTitle: string;
  sha256: string;
  timestamp: string;
  agentCount: number;
  addedCount: number;
  previousSkillsByAgent: Record<string, string[]>;
  nextSkillsByAgent: Record<string, string[]>;
  reverted: boolean;
}

export interface SynthesisResult {
  power: SuperPowerDef;
  inferredCategory: SuperPowerCategory;
  initialValidation: SuperPowerValidationResult;
  repair: AutoRepairResult;
  finalValidation: SuperPowerValidationResult;
  templateKey: string;
}

export const POLYMORPH_SNAPSHOTS_KEY = 'nexus-v10-polymorph-snapshots-v1';
export const POLYMORPH_INJECTED_MAP_KEY = 'nexus-v10-polymorph-injected-map-v1';

export const QUICK_SYNTH_PROMPTS: Array<{ label: string; prompt: string }> = [
  {
    label: 'Vektorový reranker',
    prompt: 'Rychlý lokální vektorový reranker pro hybridní paměť s kosinovou podobností a top-K limitem',
  },
  {
    label: 'Audit hlaviček & CSP',
    prompt: 'Pasivní bezpečnostní auditor HTTP hlaviček, CSP a cookie atributů s bodovým skóre',
  },
  {
    label: 'Retry & circuit breaker',
    prompt: 'Adaptivní MCP konektor s exponenciálním backoffem, jitterem a circuit breakerem',
  },
  {
    label: 'WebCodecs bitrate planer',
    prompt: 'Kalkulátor optimálního H.264 bitrate a keyframe intervalu pro WebCodecs MP4 export',
  },
  {
    label: '3D kamera interpolátor',
    prompt: 'Plynulý interpolátor kamery a osvětlení pro real-time Three.js 3D Vision scény',
  },
];

function slugifyId(input: string): string {
  const clean = input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 26);
  return clean || 'adaptive_skill';
}

function toCamelFnName(slug: string): string {
  const parts = slug.split('_').filter(Boolean);
  const body = parts
    .slice(0, 3)
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
    .join('');
  return `run${body || 'AdaptiveSkill'}`;
}

export function inferCategoryFromPrompt(prompt: string): SuperPowerCategory {
  const p = prompt.toLowerCase();
  if (/3d|three|camera|kamer|shader|light|svět|mesh|vision|cgi|render/.test(p)) return 'vision-cgi';
  if (/video|mp4|webm|h\.?264|codec|bitrate|frame|ffmpeg|audio|transcod/.test(p)) return 'media-codec';
  if (/secur|audit|hlavič|header|csp|jwt|tls|defense|bezp|ssrf|cookie|hash/.test(p)) return 'bifrost-sec';
  if (/mcp|connect|konekt|retry|backoff|circuit|rpc|api|webhook|route|mesh|sse/.test(p)) return 'mcp-gateway';
  if (/pareto|agent|prompt|rl|evolu|score|skóre|plan|workflow|dag/.test(p)) return 'quantum-agent';
  return 'neural-gpu';
}

function buildSynthesizedCode(
  prompt: string,
  category: SuperPowerCategory,
  fnName: string,
  title: string
): { code: string; templateKey: string } {
  const safeTitle = title.replace(/['"`\\]/g, '');
  const safeGoal = prompt.replace(/[\r\n*`\\]/g, ' ').slice(0, 120);

  if (category === 'bifrost-sec') {
    return {
      templateKey: 'passive-security-audit',
      code: `// ${safeTitle} — generated locally (zero-key)
// Goal: ${safeGoal}
export function ${fnName}(headers = { 'x-content-type-options': 'nosniff', 'strict-transport-security': 'max-age=31536000', 'referrer-policy': 'no-referrer' }) {
  const required = [
    { key: 'x-content-type-options', expected: 'nosniff', weight: 20 },
    { key: 'strict-transport-security', expected: 'max-age', weight: 25 },
    { key: 'content-security-policy', expected: 'default-src', weight: 30 },
    { key: 'referrer-policy', expected: 'no-referrer', weight: 15 },
    { key: 'permissions-policy', expected: '=', weight: 10 },
  ];
  const lower = Object.fromEntries(
    Object.entries(headers || {}).map(([k, v]) => [String(k).toLowerCase(), String(v || '').toLowerCase()])
  );
  let score = 0;
  const passed = [];
  const missing = [];
  for (const rule of required) {
    const val = lower[rule.key] || '';
    if (val && val.includes(rule.expected)) {
      score += rule.weight;
      passed.push(rule.key);
    } else {
      missing.push(rule.key);
    }
  }
  return {
    skill: '${safeTitle}',
    passiveOnly: true,
    score,
    grade: score >= 85 ? 'A' : score >= 60 ? 'B' : score >= 40 ? 'C' : 'D',
    passed,
    missing,
  };
}`,
    };
  }

  if (category === 'mcp-gateway') {
    return {
      templateKey: 'adaptive-retry-circuit',
      code: `// ${safeTitle} — generated locally (zero-key)
// Goal: ${safeGoal}
export function ${fnName}(config = { attempt: 2, baseDelayMs: 250, maxDelayMs: 4000, failures: 1, threshold: 3 }) {
  const attempt = Math.max(0, Math.min(8, Number(config.attempt) || 0));
  const base = Math.max(50, Number(config.baseDelayMs) || 250);
  const cap = Math.max(base, Number(config.maxDelayMs) || 4000);
  const delayMs = Math.min(cap, Math.round(base * Math.pow(2, attempt)));
  const failures = Math.max(0, Number(config.failures) || 0);
  const threshold = Math.max(1, Number(config.threshold) || 3);
  const circuitState = failures >= threshold ? 'open' : failures > 0 ? 'half-open' : 'closed';
  return {
    skill: '${safeTitle}',
    protocol: 'MCP-2026-07-28',
    attempt,
    nextRetryDelayMs: delayMs,
    circuitState,
    allowDispatch: circuitState !== 'open',
  };
}`,
    };
  }

  if (category === 'media-codec') {
    return {
      templateKey: 'webcodecs-bitrate-planner',
      code: `// ${safeTitle} — generated locally (zero-key)
// Goal: ${safeGoal}
export function ${fnName}(spec = { width: 960, height: 540, fps: 30, durationSec: 12 }) {
  const even = (n) => {
    const v = Math.max(16, Math.round(n));
    return v % 2 === 0 ? v : v - 1;
  };
  const width = even(Number(spec.width) || 960);
  const height = even(Number(spec.height) || 540);
  const fps = Math.max(12, Math.min(60, Math.round(Number(spec.fps) || 30)));
  const durationSec = Math.max(1, Number(spec.durationSec) || 12);
  const pixels = width * height;
  const bitrateBps = Math.round(Math.max(1200000, Math.min(10000000, pixels * fps * 0.14)));
  const estimatedMb = Number(((bitrateBps * durationSec) / 8 / 1024 / 1024).toFixed(2));
  return {
    skill: '${safeTitle}',
    codec: pixels >= 1280 * 720 ? 'avc1.640028' : 'avc1.42001f',
    width,
    height,
    fps,
    bitrateBps,
    keyFrameIntervalFrames: fps * 2,
    estimatedMb,
  };
}`,
    };
  }

  if (category === 'vision-cgi') {
    return {
      templateKey: 'vision-3d-camera-rig',
      code: `// ${safeTitle} — generated locally (zero-key)
// Goal: ${safeGoal}
export function ${fnName}(params = { progress: 0.35, radius: 6.2, elevation: 1.8, accent: '#38bdf8' }) {
  const t = Math.max(0, Math.min(1, Number(params.progress) || 0));
  const smooth = t * t * (3 - 2 * t);
  const angle = smooth * Math.PI * 1.25;
  const r = Math.max(2.5, Number(params.radius) || 6.2);
  const y = Number(((Number(params.elevation) || 1.8) + Math.sin(angle * 2) * 0.35).toFixed(3));
  return {
    skill: '${safeTitle}',
    position: [Number((Math.sin(angle) * r).toFixed(3)), y, Number((Math.cos(angle) * r).toFixed(3))],
    target: [0, 1.35, 0],
    exposure: Number((1.05 + Math.sin(smooth * Math.PI) * 0.2).toFixed(2)),
    accentHex: String(params.accent || '#38bdf8'),
    toneMapping: 'ACESFilmic',
  };
}`,
    };
  }

  if (category === 'quantum-agent') {
    return {
      templateKey: 'pareto-agent-scorer',
      code: `// ${safeTitle} — generated locally (zero-key)
// Goal: ${safeGoal}
export function ${fnName}(candidates = [{ id: 'v1', quality: 82, latencyMs: 650, safety: 95 }, { id: 'v2', quality: 91, latencyMs: 480, safety: 98 }]) {
  const scored = (candidates || []).map((c) => {
    const quality = Number(c.quality) || 0;
    const safety = Number(c.safety) || 0;
    const latencyPenalty = Math.min(25, (Number(c.latencyMs) || 0) / 100);
    const fitness = Number((quality * 0.5 + safety * 0.5 - latencyPenalty).toFixed(2));
    return { id: String(c.id || 'item'), fitness, quality, safety };
  });
  scored.sort((a, b) => b.fitness - a.fitness);
  return {
    skill: '${safeTitle}',
    winner: scored[0] || null,
    ranking: scored,
  };
}`,
    };
  }

  // Default: neural-gpu vector reranker & normalizer
  return {
    templateKey: 'vector-reranker',
    code: `// ${safeTitle} — generated locally (zero-key)
// Goal: ${safeGoal}
export function ${fnName}(input = { query: [0.6, 0.8, 0.2, 0.4], docs: [{ id: 'a', vec: [0.5, 0.7, 0.2, 0.3] }, { id: 'b', vec: [0.1, 0.2, 0.9, 0.5] }], topK: 2 }) {
  const cosine = (a, b) => {
    let dot = 0;
    let na = 0;
    let nb = 0;
    const len = Math.min(a.length, b.length);
    for (let i = 0; i < len; i++) {
      dot += a[i] * b[i];
      na += a[i] * a[i];
      nb += b[i] * b[i];
    }
    const denom = Math.sqrt(na) * Math.sqrt(nb);
    return denom ? Number((dot / denom).toFixed(4)) : 0;
  };
  const q = Array.isArray(input.query) ? input.query : [1, 0];
  const docs = Array.isArray(input.docs) ? input.docs : [];
  const topK = Math.max(1, Number(input.topK) || 3);
  const ranked = docs
    .map((d) => ({ id: String(d.id || 'doc'), score: cosine(q, Array.isArray(d.vec) ? d.vec : []) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, topK);
  return {
    skill: '${safeTitle}',
    backend: 'webgpu-or-cpu-cosine',
    topK,
    ranked,
  };
}`,
  };
}

// Single-pass deterministic auto-repair for common syntax & static security violations
export function autoRepairSuperPowerCode(
  source: string,
  validation?: SuperPowerValidationResult
): AutoRepairResult {
  const initial = validation ?? validateSuperPowerCode({ codeTemplate: source });
  if (initial.success && initial.securityStatus === 'safe') {
    return {
      repaired: false,
      originalCode: source,
      repairedCode: source,
      changes: [],
    };
  }

  let next = source;
  const changes: string[] = [];

  // 1. Neutralize blocked browser/runtime APIs
  const replacements: Array<{ pattern: RegExp; replacement: string; note: string }> = [
    { pattern: /\beval\s*\([^)]*\)/g, replacement: 'null /* auto-repaired: dynamic call removed */', note: 'Nahrazeno nebezpečné dynamické vyhodnocení kódu.' },
    { pattern: /\bnew\s+Function\s*\([^)]*\)/g, replacement: '(() => null) /* auto-repaired: dynamic constructor removed */', note: 'Nahrazen konstruktor dynamického kódu.' },
    { pattern: /\bdocument\.cookie\b/g, replacement: "'' /* auto-repaired: cookie access removed */", note: 'Odstraněn přístup k document.cookie.' },
    { pattern: /\blocalStorage\b/g, replacement: 'undefined /* auto-repaired: storage access removed */', note: 'Odstraněn přístup k localStorage.' },
    { pattern: /\bsessionStorage\b/g, replacement: 'undefined /* auto-repaired: storage access removed */', note: 'Odstraněn přístup k sessionStorage.' },
    { pattern: /\bindexedDB\b/g, replacement: 'undefined /* auto-repaired: db access removed */', note: 'Odstraněn přístup k indexedDB.' },
    { pattern: /\.\s*innerHTML\s*=/g, replacement: '.textContent =', note: 'Zaměněno innerHTML za bezpečné textContent.' },
    { pattern: /\.\s*outerHTML\s*=/g, replacement: '.textContent =', note: 'Zaměněno outerHTML za bezpečné textContent.' },
    { pattern: /\bdocument\.write\s*\([^)]*\)/g, replacement: '/* auto-repaired: write removed */', note: 'Odstraněno document.write().' },
    { pattern: /\bimportScripts\s*\([^)]*\)/g, replacement: '/* auto-repaired: loader removed */', note: 'Odstraněno importScripts().' },
  ];

  for (const r of replacements) {
    if (r.pattern.test(next)) {
      next = next.replace(r.pattern, r.replacement);
      changes.push(r.note);
    }
  }

  // 2. Balance unmatched curly braces / parentheses
  const openCurly = (next.match(/\{/g) || []).length;
  const closeCurly = (next.match(/\}/g) || []).length;
  if (openCurly > closeCurly) {
    next += '\n' + '}'.repeat(openCurly - closeCurly);
    changes.push(`Doplněno ${openCurly - closeCurly} chybějících uzavíracích složených závorek.`);
  }

  const openParen = (next.match(/\(/g) || []).length;
  const closeParen = (next.match(/\)/g) || []).length;
  if (openParen > closeParen) {
    next += ')'.repeat(openParen - closeParen);
    changes.push(`Doplněno ${openParen - closeParen} chybějících uzavíracích závorek.`);
  }

  // 3. Ensure at least one exported function exists
  if (!/\bexport\s+(?:async\s+)?function\s+[A-Za-z_$]/.test(next)) {
    const trimmed = next.trim();
    next = `// Auto-repaired wrapper export\nexport function runRepairedSkill(input = {}) {\n  ${
      trimmed ? `${trimmed}\n  return { ok: true, input };` : 'return { ok: true, input };'
    }\n}`;
    changes.push('Obaleno do bezpečné exportované funkce runRepairedSkill().');
  }

  return {
    repaired: changes.length > 0,
    originalCode: source,
    repairedCode: next,
    changes,
  };
}

export function synthesizeZeroKeySuperPower(options: {
  prompt: string;
  category?: SuperPowerCategory | 'auto';
  titleOverride?: string;
  rawCodeOverride?: string;
}): SynthesisResult {
  const prompt = options.prompt.trim() || 'Adaptivní bezklíčový AI pomocník pro všech 21 SuperAgentů';
  const inferredCategory: SuperPowerCategory =
    options.category && options.category !== 'auto'
      ? options.category
      : inferCategoryFromPrompt(prompt);

  const slug = slugifyId(options.titleOverride || prompt);
  const title =
    options.titleOverride?.trim() ||
    prompt.slice(0, 48).replace(/\s+\S*$/, '') ||
    prompt.slice(0, 48);
  const fnName = toCamelFnName(slug);

  const generated = options.rawCodeOverride
    ? { code: options.rawCodeOverride, templateKey: 'custom-code' }
    : buildSynthesizedCode(prompt, inferredCategory, fnName, title);

  const initialValidation = validateSuperPowerCode({ codeTemplate: generated.code });
  // Auto-repair once if initial validation fails syntax or hits a blocked security rule
  const repair =
    !initialValidation.success
      ? autoRepairSuperPowerCode(generated.code, initialValidation)
      : { repaired: false, originalCode: generated.code, repairedCode: generated.code, changes: [] };

  const finalValidation = repair.repaired
    ? validateSuperPowerCode({ codeTemplate: repair.repairedCode })
    : initialValidation;

  const id = `sp_gen_${slug}_${computeSyncFingerprint(`${prompt}:${Date.now()}`).slice(0, 4)}`;
  const power: SuperPowerDef = {
    id,
    title: title.trim() || 'Generated SuperSkill',
    category: inferredCategory,
    description: `Zero-key syntéza: ${prompt.slice(0, 180)}`,
    codeTemplate: repair.repairedCode,
    parameters: [],
    enabled: true,
    author: 'Zero-Key Local Synthesizer',
    createdAt: new Date().toISOString(),
    isBuiltin: false,
    sha256: finalValidation.sha256,
  };

  return {
    power,
    inferredCategory,
    initialValidation,
    repair,
    finalValidation,
    templateKey: generated.templateKey,
  };
}

export function buildUniformInjectionDiff(
  agents: SuperAgentDef[],
  power: SuperPowerDef,
  currentInjectedMap: Record<string, string[]> = {}
): { items: AgentSkillDiffItem[]; willAddCount: number; alreadyPresentCount: number } {
  let willAddCount = 0;
  let alreadyPresentCount = 0;

  const items: AgentSkillDiffItem[] = agents.map((agent) => {
    const extra = currentInjectedMap[agent.id] || [];
    const beforeSkills = Array.from(new Set([...agent.skills, ...extra]));
    const alreadyPresent = beforeSkills.includes(power.id);
    const afterSkills = alreadyPresent ? beforeSkills : [...beforeSkills, power.id];
    if (alreadyPresent) alreadyPresentCount++;
    else willAddCount++;

    return {
      agentId: agent.id,
      agentName: agent.name,
      role: agent.role,
      beforeSkills,
      afterSkills,
      addedSkillId: alreadyPresent ? null : power.id,
      status: alreadyPresent ? 'already_present' : 'will_add',
    };
  });

  return { items, willAddCount, alreadyPresentCount };
}

export function createInjectionSnapshot(
  agents: SuperAgentDef[],
  power: SuperPowerDef,
  currentInjectedMap: Record<string, string[]>
): { snapshot: InjectionSnapshot; nextInjectedMap: Record<string, string[]> } {
  const previousSkillsByAgent: Record<string, string[]> = {};
  const nextSkillsByAgent: Record<string, string[]> = {};
  const nextInjectedMap: Record<string, string[]> = { ...currentInjectedMap };
  let addedCount = 0;

  for (const agent of agents) {
    const prevExtras = [...(currentInjectedMap[agent.id] || [])];
    previousSkillsByAgent[agent.id] = prevExtras;
    if (!prevExtras.includes(power.id) && !agent.skills.includes(power.id as never)) {
      const updated = [...prevExtras, power.id];
      nextInjectedMap[agent.id] = updated;
      nextSkillsByAgent[agent.id] = updated;
      addedCount++;
    } else {
      nextSkillsByAgent[agent.id] = prevExtras;
    }
  }

  const snapshot: InjectionSnapshot = {
    id: `snap_${Date.now().toString(36)}`,
    superPowerId: power.id,
    superPowerTitle: power.title,
    sha256: power.sha256 || computeSyncFingerprint(power.codeTemplate),
    timestamp: new Date().toISOString(),
    agentCount: agents.length,
    addedCount,
    previousSkillsByAgent,
    nextSkillsByAgent,
    reverted: false,
  };

  return { snapshot, nextInjectedMap };
}

export function applyRollbackSnapshot(
  snapshot: InjectionSnapshot,
  currentInjectedMap: Record<string, string[]>
): Record<string, string[]> {
  const nextMap: Record<string, string[]> = { ...currentInjectedMap };
  for (const agentId of Object.keys(snapshot.previousSkillsByAgent)) {
    nextMap[agentId] = [...(snapshot.previousSkillsByAgent[agentId] || [])].filter(
      (id) => id !== snapshot.superPowerId
    );
  }
  return nextMap;
}

export function loadSnapshots(): InjectionSnapshot[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(POLYMORPH_SNAPSHOTS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveSnapshots(list: InjectionSnapshot[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(POLYMORPH_SNAPSHOTS_KEY, JSON.stringify(list.slice(0, 20)));
  } catch {
    // ignore quota errors
  }
}

export function loadInjectedSkillMap(): Record<string, string[]> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(POLYMORPH_INJECTED_MAP_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export function saveInjectedSkillMap(map: Record<string, string[]>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(POLYMORPH_INJECTED_MAP_KEY, JSON.stringify(map));
  } catch {
    // ignore quota errors
  }
}

export function buildZipAssetForSuperPower(
  power: SuperPowerDef,
  validation: SuperPowerValidationResult
): { path: string; content: string; description: string } {
  const slug = slugifyId(power.id);
  const header = [
    `// SuperPower ID: ${power.id}`,
    `// Title: ${power.title}`,
    `// Category: ${power.category}`,
    `// SHA-256: ${validation.sha256}`,
    `// Security: ${validation.securityStatus} | Syntax: ${validation.syntaxValid ? 'PASS' : 'FAIL'}`,
    '',
  ].join('\n');
  return {
    path: `superpowers/${slug}.ts`,
    content: header + power.codeTemplate + '\n',
    description: `Zero-key SuperPower: ${power.title}`,
  };
}
