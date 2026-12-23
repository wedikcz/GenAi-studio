import type { ProjectFile } from '../data/types.ts';
import { getEffectiveContent } from './archive.ts';
import { extractCodeBlocks, generateMcpPluginCode, validateProjectFiles } from './workbench.ts';

export type SuperSkillId =
  | 'osint_live'
  | 'file_patch'
  | 'plugin_forge'
  | 'runner_card'
  | 'all_visions'
  | 'self_reprogram'
  | 'module_assembler'
  | 'auto_regenerate';

export interface SuperSkillMeta {
  id: SuperSkillId;
  name: string;
  shortLabel: string;
  description: string;
  executionKind: 'server_live' | 'workspace_live' | 'simulated_preview';
}

export const SUPER_SKILLS: SuperSkillMeta[] = [
  {
    id: 'all_visions',
    name: 'All-Visions Multimodální',
    shortLabel: 'All-Visions',
    description: 'Zpracuje obrázky, diagramy, screenshoty UI, PDF a audio; umí Image-to-Code a Visual QA v RL smyčce.',
    executionKind: 'workspace_live',
  },
  {
    id: 'self_reprogram',
    name: 'Smart Reprogrammer',
    shortLabel: 'Reprogram',
    description: 'Automaticky vylepšuje systémové prompty, váhy dovedností a RL hloubku agentů se záložním rollbackem.',
    executionKind: 'workspace_live',
  },
  {
    id: 'module_assembler',
    name: 'Live Assembler & Grafy',
    shortLabel: 'Assembler',
    description: 'Syntetizuje nové MCP nástroje, moduly ZIP projektu a víceagentové workflow grafy ze zadání či diagramu.',
    executionKind: 'workspace_live',
  },
  {
    id: 'auto_regenerate',
    name: 'Auto-Regenerátor & Opravy',
    shortLabel: 'Regenerate',
    description: 'Samoléčba rozbitých konfigurací (JSON/YAML/Makefile), patchů, video scén a vizuálů nízkého kontrastu.',
    executionKind: 'workspace_live',
  },
  {
    id: 'osint_live',
    name: 'Živý OSINT & DNS/TLS',
    shortLabel: 'OSINT',
    description: 'Volá skutečný /api/v10/mcp/call (DNS/MX/TXT, PTR, HTTP hlavičky, robots.txt) s SSRF ochranou.',
    executionKind: 'server_live',
  },
  {
    id: 'file_patch',
    name: 'Čtení & patch souborů',
    shortLabel: 'Patch',
    description: 'Analyzuje skutečné soubory v repozitáři, extrahuje změny a umožní 1-klik aplikaci do ZIP archivu.',
    executionKind: 'workspace_live',
  },
  {
    id: 'plugin_forge',
    name: 'Generátor MCP pluginů',
    shortLabel: 'Plugin Forge',
    description: 'Vygeneruje Python MCP plugin pro mcp-runner, zkontroluje syntaxi a přidá jej do projektu.',
    executionKind: 'workspace_live',
  },
  {
    id: 'runner_card',
    name: 'Docker & Browser náhled',
    shortLabel: 'Runner karta',
    description: 'Simulovaná náhledová karta (neprovádí shell příkazy na serveru) s přesnými příkazy ke kopírování.',
    executionKind: 'simulated_preview',
  },
];

export interface SuperAgentDef {
  id: string;
  name: string;
  role: string;
  description: string;
  systemPrompt: string;
  skills: SuperSkillId[];
  rlIterations: number;
  modelPreference: string;
  isBuiltin?: boolean;
}

export interface WorkflowNodeDef {
  id: string;
  agentId: string;
  label: string;
  role: string;
  skills: SuperSkillId[];
  x: number;
  y: number;
}

export interface WorkflowEdgeDef {
  id: string;
  from: string;
  to: string;
  condition?: string;
}

export interface WorkflowGraphDef {
  id: string;
  name: string;
  description: string;
  nodes: WorkflowNodeDef[];
  edges: WorkflowEdgeDef[];
  rlEnabled: boolean;
  rlMaxIterations: number;
  isPreset?: boolean;
}

export interface RubricBreakdown {
  total: number;
  security: number;
  completeness: number;
  actionability: number;
  toolGrounding: number;
  clarity: number;
  critiques: string[];
}

export interface RlIterationTrace {
  iteration: number;
  phase: 'draft' | 'critique' | 'refine';
  score: number;
  delta: number;
  critiques: string[];
  summary: string;
}

export interface StudioArtifact {
  id: string;
  kind: 'patch' | 'plugin' | 'osint' | 'runner_card';
  title: string;
  path?: string;
  description?: string;
  content: string;
  simulated?: boolean;
  applied?: boolean;
}

export interface StudioStep {
  id: string;
  nodeId: string;
  agentName: string;
  role: string;
  status: 'running' | 'completed' | 'skipped' | 'warning';
  startedAt: string;
  durationMs: number;
  skillsUsed: SuperSkillId[];
  output: string;
  thoughts: string[];
  rlTrace?: RlIterationTrace[];
}

export interface StudioRunRecord {
  id: string;
  workflowId: string | null;
  workflowName: string;
  prompt: string;
  engineLabel: string;
  status: 'completed' | 'partial' | 'error';
  rlScoreInitial: number;
  rlScoreFinal: number;
  steps: StudioStep[];
  artifacts: StudioArtifact[];
  finalAnswer: string;
  createdAt: string;
  completedAt?: string;
}

export const BUILTIN_AGENTS: SuperAgentDef[] = [
  {
    id: 'builtin_planner',
    name: 'Hlavní architekt',
    role: 'planner',
    description: 'Rozloží úkol na konkrétní kroky, analyzuje All-Visions přílohy a sestavuje dynamické workflow grafy.',
    systemPrompt:
      'Jsi Hlavní architekt PAVELAI NEXUS V10. Rozlož zadání i multimodální All-Visions vstupy na jasné kroky, urči soubory, navrhni workflow graf a bezpečnostní rizika.',
    skills: ['all_visions', 'module_assembler', 'file_patch'],
    rlIterations: 2,
    modelPreference: 'auto',
    isBuiltin: true,
  },
  {
    id: 'builtin_osint',
    name: 'OSINT & Security Analytik',
    role: 'researcher',
    description: 'Provádí živý pasivní OSINT audit přes /api/v10/mcp/call s SSRF ochranou a multimodální inspekcí.',
    systemPrompt:
      'Jsi bezpečnostní analytik. Pracuješ výhradně pasivně, vyhodnocuješ DNS, TLS, HTTP hlavičky, SPF/DMARC i přiložené snímky či specifikace.',
    skills: ['osint_live', 'all_visions', 'runner_card'],
    rlIterations: 2,
    modelPreference: 'auto',
    isBuiltin: true,
  },
  {
    id: 'builtin_builder',
    name: 'Kódový & Assembler Inženýr',
    role: 'builder',
    description: 'Sestavuje nové moduly z vizuálních předloh (Image-to-Code), generuje MCP pluginy a léčí rozbité patche.',
    systemPrompt:
      'Jsi seniorní full-stack a Assembler inženýr. Převádíš UI obrázky, diagramy a PDF zadání do validního kódu a ZIP modulů bez hardcoded tajemství.',
    skills: ['all_visions', 'module_assembler', 'file_patch', 'plugin_forge', 'auto_regenerate', 'runner_card'],
    rlIterations: 2,
    modelPreference: 'auto',
    isBuiltin: true,
  },
  {
    id: 'builtin_critic',
    name: 'RL-Thinking Kritik & Reprogrammer',
    role: 'critic',
    description: 'Hodnotí kód i vizuály pomocí RL rubriky (Visual QA), přeprogramovává agenty a spouští regeneraci chyb.',
    systemPrompt:
      'Jsi přísný bezpečnostní, architektonický a Visual QA kritik. Vylepšuješ prompty agentů, opravuješ chyby v konfiguracích a vynucuješ čistý RL progres.',
    skills: ['all_visions', 'self_reprogram', 'auto_regenerate'],
    rlIterations: 3,
    modelPreference: 'auto',
    isBuiltin: true,
  },
  {
    id: 'builtin_synthesizer',
    name: 'Executive Syntezátor',
    role: 'synthesizer',
    description: 'Vytvoří stručný Manus-style souhrn, propojí All-Visions výstupy a připraví další kroky i rollback bod.',
    systemPrompt:
      'Shrň výstup všech agentů, evolucí a sestavených modulů do stručného českého manažerského přehledu s konkrétními dalšími kroky.',
    skills: ['all_visions', 'self_reprogram', 'runner_card'],
    rlIterations: 2,
    modelPreference: 'auto',
    isBuiltin: true,
  },
];

export const BUILTIN_WORKFLOWS: WorkflowGraphDef[] = [
  {
    id: 'wf_autonomous_squad',
    name: 'Autonomous Architect Squad',
    description: 'Plný víceagentový tok: Plán → Živý OSINT → Kód/Plugin → RL-Thinking Kritik → Executive souhrn.',
    rlEnabled: true,
    rlMaxIterations: 2,
    isPreset: true,
    nodes: [
      { id: 'n1', agentId: 'builtin_planner', label: '1. Plánování', role: 'planner', skills: [], x: 40, y: 80 },
      { id: 'n2', agentId: 'builtin_osint', label: '2. OSINT Audit', role: 'researcher', skills: ['osint_live'], x: 250, y: 40 },
      { id: 'n3', agentId: 'builtin_builder', label: '3. Kód & Plugin', role: 'builder', skills: ['file_patch', 'plugin_forge'], x: 250, y: 150 },
      { id: 'n4', agentId: 'builtin_critic', label: '4. RL-Thinking Kritik', role: 'critic', skills: [], x: 480, y: 95 },
      { id: 'n5', agentId: 'builtin_synthesizer', label: '5. Executive Souhrn', role: 'synthesizer', skills: ['runner_card'], x: 690, y: 95 },
    ],
    edges: [
      { id: 'e1', from: 'n1', to: 'n2' },
      { id: 'e2', from: 'n1', to: 'n3' },
      { id: 'e3', from: 'n2', to: 'n4' },
      { id: 'e4', from: 'n3', to: 'n4' },
      { id: 'e5', from: 'n4', to: 'n5', condition: 'rubric >= target' },
    ],
  },
  {
    id: 'wf_osint_audit',
    name: 'OSINT & Security Audit',
    description: 'Rychlý pasivní audit domény/IP přes /api/v10/mcp/call s RL-Thinking vyhodnocením rizik.',
    rlEnabled: true,
    rlMaxIterations: 2,
    isPreset: true,
    nodes: [
      { id: 'n1', agentId: 'builtin_planner', label: '1. Cíl auditu', role: 'planner', skills: [], x: 40, y: 90 },
      { id: 'n2', agentId: 'builtin_osint', label: '2. Live OSINT', role: 'researcher', skills: ['osint_live'], x: 270, y: 90 },
      { id: 'n3', agentId: 'builtin_critic', label: '3. RL-Thinking Rizika', role: 'critic', skills: ['runner_card'], x: 500, y: 90 },
    ],
    edges: [
      { id: 'e1', from: 'n1', to: 'n2' },
      { id: 'e2', from: 'n2', to: 'n3' },
    ],
  },
  {
    id: 'wf_plugin_forge',
    name: 'MCP Plugin Forge',
    description: 'Navrhne nový Python MCP plugin, spustí validátor syntaxe a připraví Docker runner kartu.',
    rlEnabled: true,
    rlMaxIterations: 3,
    isPreset: true,
    nodes: [
      { id: 'n1', agentId: 'builtin_planner', label: '1. Specifikace', role: 'planner', skills: [], x: 40, y: 90 },
      { id: 'n2', agentId: 'builtin_builder', label: '2. Generovat plugin', role: 'builder', skills: ['plugin_forge', 'file_patch'], x: 270, y: 90 },
      { id: 'n3', agentId: 'builtin_critic', label: '3. RL-Thinking Audit', role: 'critic', skills: ['runner_card'], x: 500, y: 90 },
    ],
    edges: [
      { id: 'e1', from: 'n1', to: 'n2' },
      { id: 'e2', from: 'n2', to: 'n3' },
    ],
  },
  {
    id: 'wf_patch_review',
    name: 'Architektura & Patch Review',
    description: 'Porovná soubory projektu, navrhne bezpečný diff patch do ZIP a projde 2 RL iteracemi.',
    rlEnabled: true,
    rlMaxIterations: 2,
    isPreset: true,
    nodes: [
      { id: 'n1', agentId: 'builtin_builder', label: '1. Analýza & Patch', role: 'builder', skills: ['file_patch'], x: 80, y: 90 },
      { id: 'n2', agentId: 'builtin_critic', label: '2. RL-Thinking Revize', role: 'critic', skills: [], x: 340, y: 90 },
      { id: 'n3', agentId: 'builtin_synthesizer', label: '3. Shrnutí & Příkazy', role: 'synthesizer', skills: ['runner_card'], x: 590, y: 90 },
    ],
    edges: [
      { id: 'e1', from: 'n1', to: 'n2' },
      { id: 'e2', from: 'n2', to: 'n3' },
    ],
  },
  {
    id: 'wf_video_factory',
    name: 'Video Factory Shorts Pipeline',
    description: 'Trend → Video → Visual QA → SEO → RL-Thinking kontrola (bez API klíčů).',
    rlEnabled: true,
    rlMaxIterations: 2,
    isPreset: true,
    nodes: [
      { id: 'vf_1', agentId: 'nx_trend', label: 'Trend Agent', role: 'researcher', skills: ['all_visions', 'osint_live'], x: 40, y: 80 },
      { id: 'vf_2', agentId: 'nx_video', label: 'Video Agent', role: 'builder', skills: ['all_visions', 'file_patch', 'auto_regenerate', 'runner_card'], x: 240, y: 80 },
      { id: 'vf_3', agentId: 'nx_visual', label: 'Visual QA Agent', role: 'planner', skills: ['all_visions', 'auto_regenerate'], x: 440, y: 80 },
      { id: 'vf_4', agentId: 'nx_seo', label: 'SEO & Reprogram', role: 'critic', skills: ['all_visions', 'self_reprogram'], x: 640, y: 80 },
    ],
    edges: [
      { id: 'vfe_1', from: 'vf_1', to: 'vf_2' },
      { id: 'vfe_2', from: 'vf_2', to: 'vf_3' },
      { id: 'vfe_3', from: 'vf_3', to: 'vf_4' },
    ],
  },
  {
    id: 'wf_self_improve_assemble',
    name: 'Smart Reprogrammer & Assembler Squad',
    description: 'All-Visions parser → Assembler modulů → Auto-Regenerace → RL Reprogramming s rollbackem.',
    rlEnabled: true,
    rlMaxIterations: 3,
    isPreset: true,
    nodes: [
      { id: 'si_1', agentId: 'builtin_planner', label: '1. All-Visions Spec', role: 'planner', skills: ['all_visions', 'module_assembler'], x: 40, y: 90 },
      { id: 'si_2', agentId: 'builtin_builder', label: '2. Live Assembler', role: 'builder', skills: ['module_assembler', 'plugin_forge', 'file_patch', 'auto_regenerate'], x: 270, y: 90 },
      { id: 'si_3', agentId: 'builtin_critic', label: '3. RL Reprogrammer', role: 'critic', skills: ['all_visions', 'self_reprogram', 'auto_regenerate'], x: 510, y: 90 },
    ],
    edges: [
      { id: 'sie_1', from: 'si_1', to: 'si_2' },
      { id: 'sie_2', from: 'si_2', to: 'si_3' },
    ],
  },
];

export function orderWorkflowNodes(nodes: WorkflowNodeDef[], edges: WorkflowEdgeDef[]): WorkflowNodeDef[] {
  const byId = new Map<string, WorkflowNodeDef>();
  const inDegree = new Map<string, number>();
  const outgoing = new Map<string, string[]>();

  for (const n of nodes) {
    byId.set(n.id, n);
    inDegree.set(n.id, 0);
    outgoing.set(n.id, []);
  }
  for (const e of edges) {
    if (!byId.has(e.from) || !byId.has(e.to)) continue;
    outgoing.get(e.from)!.push(e.to);
    inDegree.set(e.to, (inDegree.get(e.to) ?? 0) + 1);
  }

  const queue: WorkflowNodeDef[] = [];
  for (const n of nodes) {
    if ((inDegree.get(n.id) ?? 0) === 0) queue.push(n);
  }

  const ordered: WorkflowNodeDef[] = [];
  const seen = new Set<string>();
  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (seen.has(cur.id)) continue;
    seen.add(cur.id);
    ordered.push(cur);
    for (const nextId of outgoing.get(cur.id) ?? []) {
      const deg = (inDegree.get(nextId) ?? 1) - 1;
      inDegree.set(nextId, deg);
      if (deg <= 0) {
        const nextNode = byId.get(nextId);
        if (nextNode && !seen.has(nextId)) queue.push(nextNode);
      }
    }
  }

  // Append any remaining nodes (in case of cycles)
  for (const n of nodes) {
    if (!seen.has(n.id)) ordered.push(n);
  }
  return ordered;
}

export function extractTargetFromPrompt(prompt: string): { domain?: string; ip?: string } {
  const ipMatch = prompt.match(/\b(\d{1,3}(?:\.\d{1,3}){3})\b/);
  const matches = prompt.match(/\b([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+)\b/gi) ?? [];
  const ip = ipMatch?.[1];
  const domain = matches
    .map((m) => m.toLowerCase())
    .find(
      (cand) =>
        cand !== ip &&
        /\.[a-z]{2,24}$/i.test(cand) &&
        !/\.(yml|yaml|json|py|ts|tsx|js|mjs|sh|md|env|toml|sql|txt|srt|mp4|webm|svg)$/i.test(cand)
    );
  return { domain, ip };
}

export function evaluateRubricScore(
  text: string,
  opts: {
    hasToolEvidence?: boolean;
    hasCodeOrPatch?: boolean;
    promptRequiresSecurity?: boolean;
  } = {}
): RubricBreakdown {
  const lower = text.toLowerCase();
  const critiques: string[] = [];

  // 1. Security awareness (0-25)
  const securityHits = ['ssrf', 'rbac', 'rs256', 'jwt', 'hmac', 'csp', 'tls', 'scope', 'bezklíč', 'audit', 'validac', 'secret', 'fail-closed']
    .filter((kw) => lower.includes(kw)).length;
  let security = Math.min(25, 10 + securityHits * 4);
  if (opts.promptRequiresSecurity && securityHits < 2) {
    security = Math.max(8, security - 4);
    critiques.push('Doplňte konkrétní bezpečnostní kontrolu (RBAC scope, SSRF ochrana, žádné hardcoded secrets).');
  }

  // 2. Completeness & structure (0-25)
  const hasHeadingsOrSteps = /(^|\n)(#{1,3}\s|[-*]\s|\d+\.\s)/m.test(text);
  const len = text.trim().length;
  let completeness = len >= 600 ? 22 : len >= 260 ? 18 : len >= 100 ? 13 : 8;
  if (hasHeadingsOrSteps) completeness = Math.min(25, completeness + 3);
  else critiques.push('Rozdělte odpověď do přehledných bodů nebo očíslovaných kroků.');

  // 3. Actionability / code / commands (0-20)
  const hasCode = /```/.test(text) || Boolean(opts.hasCodeOrPatch);
  const hasCommand = /(make |docker |curl |python |pytest |npm |npx )/i.test(text);
  let actionability = 10 + (hasCode ? 6 : 0) + (hasCommand ? 4 : 0);
  if (!hasCode && !hasCommand) {
    critiques.push('Přidejte konkrétní příkaz, cestu k souboru nebo patch pro okamžité použití.');
  }

  // 4. Tool grounding (0-15)
  const toolGrounding = opts.hasToolEvidence ? 15 : 8;
  if (!opts.hasToolEvidence) {
    critiques.push('Podložte závěry výstupem reálného nástroje (OSINT / kontrola syntaxe / souborový kontext).');
  }

  // 5. Clarity & conciseness (0-15)
  const sentences = text.split(/[.!?]+/).filter((s) => s.trim().length > 0).length;
  let clarity = sentences >= 3 ? 13 : 10;
  if (len <= 3500 && hasHeadingsOrSteps) clarity = 15;
  if (len > 5500) {
    clarity = 10;
    critiques.push('Zkraťte opakující se pasáže pro rychlejší rozhodování.');
  }

  const total = Math.max(0, Math.min(100, security + completeness + actionability + toolGrounding + clarity));
  return { total, security, completeness, actionability, toolGrounding, clarity, critiques };
}

const PLUGIN_STOPWORDS = new Set([
  'novy',
  'nove',
  'nova',
  'vytvor',
  'navrhni',
  'plugin',
  'mcp',
  'pro',
  'jako',
  'bezklicovy',
  'bezklicove',
  'kontrolu',
  'kontrola',
  'zaznam',
  'zaznamu',
  'pripraveny',
  'pripraven',
  'runner',
  'proved',
  'audit',
  'nad',
  'pod',
  'bez',
  'ktery',
  'ktera',
  'txt',
]);

export function slugifyPluginName(prompt: string): string {
  const cleaned = prompt
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  const parts = cleaned.split('_').filter((w) => w.length >= 3 && !PLUGIN_STOPWORDS.has(w));
  const slug = (parts.slice(0, 3).join('_') || 'custom_check').slice(0, 28);
  return slug;
}

export function buildSuggestedPluginArtifact(prompt: string): StudioArtifact {
  const slug = slugifyPluginName(prompt);
  const generated = generateMcpPluginCode({
    pluginName: slug,
    toolName: `check_${slug}`,
    description: `Automaticky navržený MCP plugin pro: ${prompt.slice(0, 90)}`,
    template: 'http-json',
    port: 8105,
    paramName: 'target',
    paramType: 'str',
    endpointUrl: 'https://example.org/.well-known/security.txt',
  });
  return {
    id: `art-plugin-${slug}`,
    kind: 'plugin',
    title: generated.path.split('/').pop() || `${slug}.py`,
    path: generated.path,
    description: `MCP plugin (${slug}) připravený pro mcp-runner s vestavěnou SSRF ochranou.`,
    content: generated.content,
    applied: false,
  };
}

export function buildSimulatedRunnerCards(
  prompt: string,
  target: { domain?: string; ip?: string }
): StudioArtifact[] {
  const host = target.domain || 'example.org';
  const cards: StudioArtifact[] = [
    {
      id: 'art-runner-docker',
      kind: 'runner_card',
      title: 'Simulovaná Docker kontrola stacku',
      description: 'Náhledový běh (na serveru se neprovádí shell příkaz) — zkopírujte pro lokální terminál.',
      simulated: true,
      content: [
        '# Ověření stavu kontejnerů a zdraví API (spusťte lokálně)',
        'docker compose ps',
        'curl -fsS http://localhost:8080/health || true',
        'make test',
        '',
        `# Kontext úkolu: ${prompt.slice(0, 100)}`,
      ].join('\n'),
    },
  ];
  if (target.domain || /osint|dns|tls|http|domén|domen|audit/i.test(prompt)) {
    cards.push({
      id: 'art-runner-browser',
      kind: 'runner_card',
      title: `Simulovaný Browser / TLS check (${host})`,
      description: 'Náhledový scénář ověření hlaviček a security.txt (neprovádí bezhlavý prohlížeč na serveru).',
      simulated: true,
      content: [
        `curl -sSI https://${host}/ | grep -iE 'strict-transport|content-security|x-content-type|referrer'`,
        `curl -fsS https://${host}/.well-known/security.txt | head -n 10`,
      ].join('\n'),
    });
  }
  return cards;
}

export function findRelevantFilesForPrompt(
  prompt: string,
  files: ProjectFile[],
  overrides: Record<string, string>,
  explicitPaths: string[] = []
): Array<{ path: string; content: string }> {
  const chosen = new Map<string, string>();
  for (const p of explicitPaths) {
    const f = files.find((item) => item.path === p);
    if (f) chosen.set(f.path, getEffectiveContent(f, overrides));
  }

  const lower = prompt.toLowerCase();
  const hints: Array<[RegExp, string]> = [
    [/docker|compose|oracle|ram|cpu|arm/, 'docker-compose.yml'],
    [/caddy|proxy|hlavič|header|ssl|tls/, 'Caddyfile'],
    [/auth|jwt|rs256|refresh|ws|ticket|hesl|login/, 'services/agent-core/app/auth.py'],
    [/api|sse|stream|endpoint|fastapi/, 'services/agent-core/app/api_v10.py'],
    [/cel|rbac|gateway|agentgateway|web3/, 'config/agentgateway/config.yaml'],
    [/bifrost|ollama|brain|model|llm/, 'config/bifrost/config.json'],
    [/osint|dns|ssrf|rdap|crt/, 'services/mcp-osint/app/osint_server.py'],
    [/plugin|runner|sandbox/, 'services/mcp-runner/app/runner.py'],
    [/worker|cloudflare|edge|wrangler/, 'edge/cloudflare-worker/src/index.ts'],
  ];
  for (const [re, p] of hints) {
    if (chosen.size >= 4) break;
    if (re.test(lower) && !chosen.has(p)) {
      const f = files.find((item) => item.path === p);
      if (f) chosen.set(f.path, getEffectiveContent(f, overrides));
    }
  }
  if (chosen.size === 0) {
    const fallback = files.find((item) => item.path === 'docker-compose.yml');
    if (fallback) chosen.set(fallback.path, getEffectiveContent(fallback, overrides));
  }
  return Array.from(chosen.entries()).map(([path, content]) => ({ path, content }));
}

export function extractPatchArtifactsFromMarkdown(
  answer: string,
  allPaths: string[]
): StudioArtifact[] {
  const segments = extractCodeBlocks(answer, allPaths);
  const out: StudioArtifact[] = [];
  let idx = 0;
  for (const seg of segments) {
    if (seg.type !== 'code' || !seg.fileHint) continue;
    idx++;
    out.push({
      id: `art-patch-${idx}-${seg.fileHint}`,
      kind: 'patch',
      title: `Návrh změny: ${seg.fileHint}`,
      path: seg.fileHint,
      description: `Extrahovaný blok (${seg.language || 'text'}) připravený k aplikaci do workspace a ZIP.`,
      content: seg.content,
      applied: false,
    });
  }
  return out;
}

export function runQuickSyntaxCheck(
  baseFiles: ProjectFile[],
  overrides: Record<string, string>,
  customFiles: ProjectFile[]
): { errorCount: number; warningCount: number; summary: string } {
  const issues = validateProjectFiles(baseFiles, overrides, customFiles, null);
  const errorCount = issues.filter((i) => i.severity === 'error').length;
  const warningCount = issues.filter((i) => i.severity === 'warning').length;
  return {
    errorCount,
    warningCount,
    summary:
      errorCount === 0 && warningCount === 0
        ? 'Validace projektu prošla bez chyb a bez varování.'
        : `Validace nalezla ${errorCount} chyb a ${warningCount} varování.`,
  };
}

export interface RlLoopResult {
  finalText: string;
  initialScore: number;
  finalScore: number;
  traces: RlIterationTrace[];
}

export async function runRlThinkingLoop(params: {
  prompt: string;
  initialDraft: string;
  maxIterations: number;
  hasToolEvidence: boolean;
  hasCodeOrPatch: boolean;
  callLlm?: (messages: Array<{ role: string; content: string }>) => Promise<string>;
}): Promise<RlLoopResult> {
  const iterations = Math.max(1, Math.min(3, params.maxIterations));
  const promptRequiresSecurity = /auth|jwt|rbac|ssrf|osint|bezp|sec|web3|webhook|plugin|docker/i.test(
    params.prompt
  );

  let currentText = params.initialDraft;
  const firstEval = evaluateRubricScore(currentText, {
    hasToolEvidence: params.hasToolEvidence,
    hasCodeOrPatch: params.hasCodeOrPatch,
    promptRequiresSecurity,
  });

  const traces: RlIterationTrace[] = [
    {
      iteration: 1,
      phase: 'draft',
      score: firstEval.total,
      delta: 0,
      critiques: firstEval.critiques,
      summary: `Rubrika: bezpečnost ${firstEval.security}/25 · úplnost ${firstEval.completeness}/25 · akčnost ${firstEval.actionability}/20 · nástroje ${firstEval.toolGrounding}/15 · srozumitelnost ${firstEval.clarity}/15.`,
    },
  ];

  let prevScore = firstEval.total;

  for (let i = 2; i <= iterations; i++) {
    const prevCritiques = traces[traces.length - 1].critiques;
    if (prevCritiques.length === 0 && prevScore >= 92) {
      break;
    }

    if (params.callLlm) {
      const critiquePrompt = `Zhodnoť předchozí návrh a vytkni konkrétní nedostatky.\nPůvodní úkol: ${params.prompt}\nRubrikové připomínky:\n${prevCritiques.map((c) => `- ${c}`).join('\n') || '- Zpřesni bezpečnost a stručnost.'}\n\nNávrh:\n${currentText.slice(0, 5000)}`;
      const critiqueText = await params.callLlm([
        { role: 'system', content: 'Jsi RL-Thinking kritik projektu PAVELAI NEXUS V10. Odpovídej stručně česky v bodech.' },
        { role: 'user', content: critiquePrompt },
      ]);

      const refinePrompt = `Vylepši předchozí návrh přesně podle kritiky a zachovej formát s konkrétními kroky a cestami k souborům.\nPůvodní úkol: ${params.prompt}\nKritika:\n${critiqueText.slice(0, 2500)}\n\nPředchozí návrh:\n${currentText.slice(0, 5000)}`;
      const refined = await params.callLlm([
        { role: 'system', content: 'Jsi Principal AI & Security Architect. Vrať vylepšenou finální odpověď v češtině.' },
        { role: 'user', content: refinePrompt },
      ]);
      if (refined.trim().length > 40) {
        currentText = refined.trim();
      }
      const nextEval = evaluateRubricScore(currentText, {
        hasToolEvidence: params.hasToolEvidence,
        hasCodeOrPatch: params.hasCodeOrPatch,
        promptRequiresSecurity,
      });
      traces.push({
        iteration: i,
        phase: 'refine',
        score: nextEval.total,
        delta: nextEval.total - prevScore,
        critiques: nextEval.critiques,
        summary: critiqueText.slice(0, 260) || `Iterace ${i} dokončena modelem.`,
      });
      prevScore = nextEval.total;
    } else {
      // Honest deterministic checklist refinement (without pretending an LLM generated it)
      const additions: string[] = [];
      if (prevCritiques.some((c) => c.includes('bezpečnost'))) {
        additions.push('- **Bezpečnostní kontrola**: zachovat RS256 JWKS, per-tool RBAC scope, SSRF filtraci veřejných IP a žádné hardcoded sekrety.');
      }
      if (prevCritiques.some((c) => c.includes('příkaz'))) {
        additions.push('- **Ověření**: spustit `make test` a zkontrolovat stav v záložce Soubory (`Kontrola syntaxe`).');
      }
      if (prevCritiques.some((c) => c.includes('nástroje'))) {
        additions.push('- **Nástrojové podložení**: pro živý OSINT se přihlaste v Auth Lab a spusťte `/api/v10/mcp/call`.');
      }
      if (additions.length > 0) {
        currentText = `${currentText}\n\n### Doplněno RL-Thinking revizí (iterace ${i})\n${additions.join('\n')}`;
      }
      const nextEval = evaluateRubricScore(currentText, {
        hasToolEvidence: params.hasToolEvidence,
        hasCodeOrPatch: params.hasCodeOrPatch,
        promptRequiresSecurity,
      });
      traces.push({
        iteration: i,
        phase: 'critique',
        score: nextEval.total,
        delta: nextEval.total - prevScore,
        critiques: nextEval.critiques,
        summary: `Deterministický kontrolní průchod bez připojeného LLM (doplněno ${additions.length} bodů rubriky).`,
      });
      prevScore = nextEval.total;
    }
  }

  return {
    finalText: currentText,
    initialScore: firstEval.total,
    finalScore: prevScore,
    traces,
  };
}
