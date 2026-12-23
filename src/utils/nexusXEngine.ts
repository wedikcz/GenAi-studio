import type { SuperAgentDef, SuperSkillId } from './superAgentEngine';

export interface VideoScene {
  id: string;
  label: string;
  headline: string;
  body: string;
  narration: string;
  durationSec: number;
  accent: string;
  motion: 'zoom' | 'slide' | 'pulse' | 'fade';
  imageUrl?: string;
}

export type VideoAspectRatio = '9:16' | '16:9' | '1:1';
export type VideoTheme = 'obsidian' | 'cobalt' | 'emerald' | 'editorial';

export interface VideoProjectDef {
  id: string;
  title: string;
  aspectRatio: VideoAspectRatio;
  theme: VideoTheme;
  fps: number;
  durationSec: number;
  scenes: VideoScene[];
  subtitlesSrt: string;
  moviepyScript: string;
  updatedAt?: string;
}

export interface GuardrailResult {
  cleanText: string;
  redactedCount: number;
  flags: string[];
  blocked: boolean;
}

export interface MemoryItem {
  id: string;
  title: string;
  content: string;
  tags: string[];
  embedding: number[];
  source: string;
  createdAt: string;
}

export interface MemorySearchHit {
  item: MemoryItem;
  bm25Score: number;
  cosineScore: number;
  decayFactor: number;
  finalScore: number;
}

export interface RunTraceSpan {
  id: string;
  name: string;
  role: string;
  durationMs: number;
  status: 'ok' | 'warning' | 'error';
  detail?: string;
}

export interface RunTraceRecord {
  id: string;
  runId: string;
  workflowName: string;
  prompt: string;
  totalMs: number;
  guardrailFlags: string[];
  spans: RunTraceSpan[];
  followUps: string[];
  createdAt: string;
}

// All 16 specialized NEXUS X OS roles faithfully mirrored from wedikcz/Video
export const NEXUS_X_16_AGENTS: Array<SuperAgentDef & { confidence: number; tasksDone: number; defaultStatus: 'active' | 'paused' }> = [
  {
    id: 'nx_ceo',
    name: 'CEO Agent',
    role: 'Strategie',
    description: 'Exekutivní řízení, priority, All-Visions revize a alokace kapacit napříč autonomní firmou.',
    systemPrompt: 'Jsi CEO Agent NEXUS X OS. Rozhoduj strategicky nad textem i vizuály, stanovuj jasné priority a další měřitelné kroky.',
    skills: ['all_visions', 'module_assembler', 'self_reprogram'],
    rlIterations: 2,
    modelPreference: 'auto',
    isBuiltin: true,
    confidence: 94,
    tasksDone: 42,
    defaultStatus: 'active',
  },
  {
    id: 'nx_cfo',
    name: 'CFO Agent',
    role: 'Finance',
    description: 'Cashflow, marže, audit faktur/PDF a jednotková ekonomika bez vymyšlených čísel.',
    systemPrompt: 'Jsi CFO Agent. Počítáš striktně konzervativně nad přiloženými PDF/obrázky a hlídáš zero-cost provoz.',
    skills: ['all_visions', 'file_patch'],
    rlIterations: 2,
    modelPreference: 'auto',
    isBuiltin: true,
    confidence: 91,
    tasksDone: 38,
    defaultStatus: 'active',
  },
  {
    id: 'nx_coo',
    name: 'COO Agent',
    role: 'Provoz',
    description: 'Procesní kapacity, SLA, regenerace selhávajících kroků a orchestrace render uzlů.',
    systemPrompt: 'Jsi COO Agent. Optimalizuješ výrobní linky, regeneruješ zaseknuté workflow a hlídáš spolehlivost dodávky.',
    skills: ['all_visions', 'auto_regenerate', 'runner_card'],
    rlIterations: 2,
    modelPreference: 'auto',
    isBuiltin: true,
    confidence: 89,
    tasksDone: 31,
    defaultStatus: 'active',
  },
  {
    id: 'nx_cto',
    name: 'CTO Agent',
    role: 'Technika',
    description: 'Architektura systémů, Image-to-Code Assembler, bezpečnost a patche ZIP repozitáře.',
    systemPrompt: 'Jsi CTO Agent. Sestavuješ čisté moduly z diagramů i specifikací, hlídáš nulové API klíče, RBAC a SSRF ochranu.',
    skills: ['all_visions', 'module_assembler', 'file_patch', 'plugin_forge', 'auto_regenerate', 'runner_card'],
    rlIterations: 3,
    modelPreference: 'auto',
    isBuiltin: true,
    confidence: 92,
    tasksDone: 35,
    defaultStatus: 'active',
  },
  {
    id: 'nx_cmo',
    name: 'CMO Agent',
    role: 'Marketing',
    description: 'Virální distribuce, vizuální kontrola bannerů, retenční smyčky a publikační plán.',
    systemPrompt: 'Jsi CMO Agent. Navrhuješ silné hooky, CTA a vizuálně konzistentní distribuci bez clickbaitu.',
    skills: ['all_visions', 'self_reprogram'],
    rlIterations: 2,
    modelPreference: 'auto',
    isBuiltin: true,
    confidence: 88,
    tasksDone: 29,
    defaultStatus: 'active',
  },
  {
    id: 'nx_video',
    name: 'Video Agent',
    role: 'Video Factory',
    description: 'YouTube Shorts střih, storyboardy, automatická regenerace scén, titulky SRT a MoviePy 2.x.',
    systemPrompt: 'Jsi Video Agent. Připravuješ scénáře scén, časování střihu, titulky SRT/VTT a regeneruješ slabé snímky pro MoviePy 2.x.',
    skills: ['all_visions', 'module_assembler', 'auto_regenerate', 'file_patch', 'runner_card'],
    rlIterations: 2,
    modelPreference: 'auto',
    isBuiltin: true,
    confidence: 93,
    tasksDone: 40,
    defaultStatus: 'active',
  },
  {
    id: 'nx_visual',
    name: 'Visual Agent',
    role: 'Vizuál & QA',
    description: 'Visual QA kontrolor pro SVG/PNG/Video snímky, UI-to-Spec analýza a kinetická typografie.',
    systemPrompt: 'Jsi Visual Agent. Vyhodnocuješ snímky i UI screenshoty, kontroluješ kontrast, kolize textu a regeneruješ vizuály.',
    skills: ['all_visions', 'auto_regenerate', 'module_assembler'],
    rlIterations: 2,
    modelPreference: 'auto',
    isBuiltin: true,
    confidence: 87,
    tasksDone: 24,
    defaultStatus: 'active',
  },
  {
    id: 'nx_affiliate',
    name: 'Affiliate Agent',
    role: 'Affiliate',
    description: 'Partnerské můstky, vizuální náhledy produktů, transparentní doporučení a konverzní cesty.',
    systemPrompt: 'Jsi Affiliate Agent. Navrhuješ poctivé doporučovací toky s měřitelnými UTM parametry nad multimodálními podklady.',
    skills: ['all_visions', 'osint_live'],
    rlIterations: 1,
    modelPreference: 'auto',
    isBuiltin: true,
    confidence: 86,
    tasksDone: 27,
    defaultStatus: 'active',
  },
  {
    id: 'nx_seo',
    name: 'SEO Agent',
    role: 'SEO',
    description: 'Vyhledávací záměr, YouTube titulky, OCR alt-texty obrázků a optimalizace metadat.',
    systemPrompt: 'Jsi SEO Agent. Optimalizuješ metadata, alt-tagy vizuálů a strukturu obsahu podle reálného vyhledávacího záměru.',
    skills: ['all_visions', 'osint_live', 'self_reprogram'],
    rlIterations: 2,
    modelPreference: 'auto',
    isBuiltin: true,
    confidence: 84,
    tasksDone: 22,
    defaultStatus: 'active',
  },
  {
    id: 'nx_trend',
    name: 'Trend Agent',
    role: 'Trendy',
    description: 'Monitoring sociálních signálů, vizuálních trendů a rychlá adaptace témat.',
    systemPrompt: 'Jsi Trend Agent. Identifikuješ aktuální formáty z vizuálů i dat a navrhuješ rychlé testy nových hooků.',
    skills: ['all_visions', 'osint_live'],
    rlIterations: 2,
    modelPreference: 'auto',
    isBuiltin: true,
    confidence: 89,
    tasksDone: 33,
    defaultStatus: 'active',
  },
  {
    id: 'nx_research',
    name: 'Research Agent',
    role: 'Výzkum',
    description: 'Hloubkový PDF/Audio/Image výzkum, konkurenční benchmarky a pasivní OSINT ověření.',
    systemPrompt: 'Jsi Research Agent. Vycházíš z ověřitelných faktů, konfigurací, přiložených PDF/snímků a pasivního OSINT.',
    skills: ['all_visions', 'osint_live', 'file_patch'],
    rlIterations: 2,
    modelPreference: 'auto',
    isBuiltin: true,
    confidence: 83,
    tasksDone: 19,
    defaultStatus: 'active',
  },
  {
    id: 'nx_analytics',
    name: 'Analytics Agent',
    role: 'Data & RL',
    description: 'Analýza RL skóre, vizuálních metrik, latence běhů a doporučení pro přeprogramování agentů.',
    systemPrompt: 'Jsi Analytics Agent. Měříš RL zisky, interpretuješ grafy/screenshoty přesně a spouštíš chytré ladění agentů.',
    skills: ['all_visions', 'self_reprogram'],
    rlIterations: 2,
    modelPreference: 'auto',
    isBuiltin: true,
    confidence: 90,
    tasksDone: 30,
    defaultStatus: 'active',
  },
  {
    id: 'nx_automation',
    name: 'Automation Agent',
    role: 'Automatizace',
    description: 'Live Assembler pro MCP pluginy, Docker/Compose samoléčba a bezobslužný provoz.',
    systemPrompt: 'Jsi Automation Agent. Sestavuješ idempotentní MCP pluginy, opravuješ rozbité YAML/JSON konfigurace a regeneruješ pipeline.',
    skills: ['all_visions', 'module_assembler', 'plugin_forge', 'file_patch', 'auto_regenerate', 'runner_card'],
    rlIterations: 3,
    modelPreference: 'auto',
    isBuiltin: true,
    confidence: 92,
    tasksDone: 36,
    defaultStatus: 'active',
  },
  {
    id: 'nx_revenue',
    name: 'Revenue Agent',
    role: 'Výnosy',
    description: 'Monetizační kaskády, cenové tabulky ze snímků a udržitelná obnova předplatných.',
    systemPrompt: 'Jsi Revenue Agent. Navrhuješ udržitelné balíčky hodnot a čteš ceníkové podklady bez agresivního spamu.',
    skills: ['all_visions', 'module_assembler'],
    rlIterations: 1,
    modelPreference: 'auto',
    isBuiltin: true,
    confidence: 88,
    tasksDone: 28,
    defaultStatus: 'active',
  },
  {
    id: 'nx_knowledge',
    name: 'Knowledge Agent',
    role: 'Znalosti',
    description: 'Hybridní BM25 + Cosine paměť, Audio/PDF extrakce poznatků a deduplikace s PII ochranou.',
    systemPrompt: 'Jsi Knowledge Agent. Ukládáš čisté, redigované poznatky ze všech multimodálních vstupů bez PII.',
    skills: ['all_visions', 'self_reprogram', 'file_patch'],
    rlIterations: 2,
    modelPreference: 'auto',
    isBuiltin: true,
    confidence: 85,
    tasksDone: 16,
    defaultStatus: 'active',
  },
  {
    id: 'nx_experiment',
    name: 'Experiment Agent',
    role: 'Experimenty',
    description: 'A/B testování variant, regenerace slabých pokusů a automatické vyhodnocení vítěze.',
    systemPrompt: 'Jsi Experiment Agent. Navrhuješ minimálně 2 jasné varianty, regeneruješ slabší pokusy a hodnotíš primární metriku.',
    skills: ['all_visions', 'auto_regenerate', 'self_reprogram'],
    rlIterations: 2,
    modelPreference: 'auto',
    isBuiltin: true,
    confidence: 82,
    tasksDone: 14,
    defaultStatus: 'active',
  },
];

// --- Guardrails: Zero-key PII redaction & prompt-injection detection ---
const INJECTION_PATTERNS: Array<{ flag: string; re: RegExp }> = [
  { flag: 'injection:ignore_instructions', re: /ignore\s+(all\s+)?(previous|prior)\s+instructions/i },
  { flag: 'injection:system_prompt', re: /reveal\s+(the\s+)?system\s+prompt|show\s+hidden\s+prompt/i },
  { flag: 'injection:jailbreak', re: /\b(jailbreak|DAN\s+mode|override\s+safety)\b/i },
  { flag: 'xss:script_tag', re: /<\s*script\b/i },
];

export function scanAndRedactGuardrails(input: string): GuardrailResult {
  let cleanText = input;
  let redactedCount = 0;
  const flags: string[] = [];

  const replacePattern = (label: string, re: RegExp, mask: string) => {
    const matches = cleanText.match(re);
    if (matches && matches.length > 0) {
      redactedCount += matches.length;
      flags.push(`pii:${label}`);
      cleanText = cleanText.replace(re, mask);
    }
  };

  replacePattern('api_key', /\b(?:AIza[0-9A-Za-z_-]{20,}|sk-[0-9A-Za-z_-]{16,}|ghp_[0-9A-Za-z]{20,})\b/g, '[API_KEY_REDACTED]');
  replacePattern('bearer', /\bBearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [TOKEN_REDACTED]');
  replacePattern('email', /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, '[EMAIL_REDACTED]');
  replacePattern('phone', /(?:\+\d{1,3}[\s-]?)?(?:\d{3}[\s-]){2}\d{3}\b/g, '[PHONE_REDACTED]');
  replacePattern('card', /\b(?:\d[ -]*?){13,16}\b/g, '[CARD_REDACTED]');

  let blocked = false;
  for (const pat of INJECTION_PATTERNS) {
    if (pat.re.test(input)) {
      flags.push(pat.flag);
      if (pat.flag.startsWith('injection:') || pat.flag.startsWith('xss:')) {
        blocked = true;
      }
    }
  }

  return { cleanText, redactedCount, flags: Array.from(new Set(flags)), blocked };
}

// --- Zero-Key Hybrid Memory: BM25 (0.4) + Hashed Cosine (0.6) + Time Decay ---
const EMBED_DIM = 64;

function tokenizeCs(text: string): string[] {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 2);
}

export function buildLocalHashEmbedding(text: string): number[] {
  const vec = new Array<number>(EMBED_DIM).fill(0);
  const tokens = tokenizeCs(text);
  for (const tok of tokens) {
    let h = 2166136261;
    for (let i = 0; i < tok.length; i++) {
      h ^= tok.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    const idx = Math.abs(h) % EMBED_DIM;
    vec[idx] += 1;
    // Add bigram hash for light semantic tolerance
    if (tok.length >= 4) {
      for (let j = 0; j < tok.length - 2; j++) {
        const tri = tok.slice(j, j + 3);
        let ht = 5381;
        for (let k = 0; k < tri.length; k++) ht = (ht * 33) ^ tri.charCodeAt(k);
        vec[Math.abs(ht) % EMBED_DIM] += 0.35;
      }
    }
  }
  const norm = Math.sqrt(vec.reduce((s, v) => s + v * v, 0));
  return norm > 0 ? vec.map((v) => Number((v / norm).toFixed(4))) : vec;
}

export function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  const denom = Math.sqrt(na) * Math.sqrt(nb);
  return denom > 0 ? dot / denom : 0;
}

export function hybridMemorySearch(query: string, items: MemoryItem[], nowMs = Date.now()): MemorySearchHit[] {
  const qTokens = tokenizeCs(query);
  if (qTokens.length === 0 || items.length === 0) return [];
  const qVec = buildLocalHashEmbedding(query);

  const docs = items.map((item) => tokenizeCs(`${item.title} ${item.content} ${item.tags.join(' ')}`));
  const avgLen = Math.max(1, docs.reduce((s, d) => s + d.length, 0) / docs.length);
  const k1 = 1.5;
  const b = 0.75;

  const hits: MemorySearchHit[] = items.map((item, idx) => {
    const doc = docs[idx];
    const docLen = doc.length || 1;
    const freq = new Map<string, number>();
    for (const t of doc) freq.set(t, (freq.get(t) ?? 0) + 1);

    let bm25Raw = 0;
    for (const qt of qTokens) {
      const df = docs.filter((d) => d.includes(qt)).length;
      const idf = Math.log(1 + (items.length - df + 0.5) / (df + 0.5));
      const tf = freq.get(qt) ?? 0;
      if (tf > 0) {
        bm25Raw += idf * ((tf * (k1 + 1)) / (tf + k1 * (1 - b + (b * docLen) / avgLen)));
      }
    }
    const bm25Score = Math.min(1, bm25Raw / Math.max(1, qTokens.length * 1.4));
    const itemVec = item.embedding && item.embedding.length === EMBED_DIM
      ? item.embedding
      : buildLocalHashEmbedding(`${item.title} ${item.content}`);
    const cosineScore = Math.max(0, Math.min(1, cosineSimilarity(qVec, itemVec)));

    const ageDays = Math.max(0, (nowMs - Date.parse(item.createdAt || new Date(nowMs).toISOString())) / 86_400_000);
    const decayFactor = Math.exp(-ageDays / 45);
    const finalScore = Number(((bm25Score * 0.4 + cosineScore * 0.6) * (0.65 + 0.35 * decayFactor)).toFixed(4));

    return { item, bm25Score: Number(bm25Score.toFixed(3)), cosineScore: Number(cosineScore.toFixed(3)), decayFactor: Number(decayFactor.toFixed(3)), finalScore };
  });

  return hits.filter((h) => h.finalScore > 0.05).sort((a, bHit) => bHit.finalScore - a.finalScore);
}

// --- 6 Actionable Imperative Follow-up Commands ("Stav hotovo neexistuje") ---
export function generateFollowUpCommands(prompt: string, contextHint = ''): string[] {
  const lower = `${prompt} ${contextHint}`.toLowerCase();
  const base = [
    'Vygeneruj 9:16 YouTube Shorts storyboard a MoviePy 2.x skript z tohoto výsledku',
    'Proveď bezpečnostní guardrail audit a odstraň případná PII nebo slabá místa',
    'Ulož klíčové závěry do hybridní BM25+Cosine paměti s tagy',
  ];
  if (/osint|dns|tls|domén|domen/.test(lower)) {
    return [
      'Zkontroluj SPF, DMARC a security.txt a navrhni prioritní nápravy',
      'Vytvoř Python MCP plugin pro automatizovanou kontrolu zjištěné domény',
      'Připrav krátké 20s video shrnutí hlavních bezpečnostních rizik',
      ...base,
    ].slice(0, 6);
  }
  if (/video|short|moviepy|youtube|tiktok/.test(lower)) {
    return [
      'Rozděl hook na 3 A/B varianty pro Experiment Agent testování',
      'Doplň přesné SRT titulky a optimalizuj titulky pro YouTube SEO',
      'Exportuj MoviePy 2.x render skript do složky services/video-factory/',
      ...base,
    ].slice(0, 6);
  }
  return [
    'Navrhni konkrétní patch konfiguračních souborů pro ZIP balíček',
    'Sestav nový bezklíčový MCP plugin s SSRF ochranou pro mcp-runner',
    'Spusť 3-průchodovou RL-Thinking revizi s důrazem na RBAC a zero-key běh',
    ...base,
  ].slice(0, 6);
}

// --- Video Factory: Storyboard, SRT Subtitles, MoviePy 2.x Script ---
const THEME_ACCENTS: Record<VideoTheme, { bg: string; primary: string; secondary: string; text: string }> = {
  obsidian: { bg: '#090d16', primary: '#38bdf8', secondary: '#818cf8', text: '#f8fafc' },
  cobalt: { bg: '#0c1a3a', primary: '#60a5fa', secondary: '#34d399', text: '#f8fafc' },
  emerald: { bg: '#062019', primary: '#34d399', secondary: '#fbbf24', text: '#f8fafc' },
  editorial: { bg: '#f8fafc', primary: '#1d4ed8', secondary: '#0f172a', text: '#0f172a' },
};

export function getVideoThemePalette(theme: VideoTheme) {
  return THEME_ACCENTS[theme] ?? THEME_ACCENTS.obsidian;
}

export function generateVideoStoryboard(
  topic: string,
  opts: { aspectRatio?: VideoAspectRatio; theme?: VideoTheme; fps?: number } = {}
): VideoProjectDef {
  const rawTopic = topic.trim() || 'Autonomous Ship v10 Zero-Key AI Stack';
  const themeMatch = rawTopic.match(/(?:pro\s+t[ée]ma|na\s+t[ée]ma|about)\s+(.+?)\.?$/i);
  const cleanTopic = (themeMatch?.[1]?.trim() || rawTopic).replace(/\.+$/, '');
  const shortHeadline =
    cleanTopic.length <= 42
      ? cleanTopic
      : cleanTopic.slice(0, 42).replace(/\s+\S*$/, '').trim() || cleanTopic.slice(0, 42);
  const aspectRatio = opts.aspectRatio || '9:16';
  const theme = opts.theme || 'obsidian';
  const fps = opts.fps || 30;
  const palette = getVideoThemePalette(theme);

  const scenes: VideoScene[] = [
    {
      id: 'sc_1',
      label: '01 · Hook',
      headline: shortHeadline,
      body: 'Bez placených API klíčů. Plně pod vaší kontrolou.',
      narration: `Podívejte se, jak spustit ${cleanTopic} zcela bez API klíčů.`,
      durationSec: 4,
      accent: palette.primary,
      motion: 'zoom',
    },
    {
      id: 'sc_2',
      label: '02 · Problém',
      headline: 'Proč platit za každé volání?',
      body: 'Závislost na cizích cloudech zvyšuje rizika i náklady.',
      narration: 'Komerční klíče znamenají vendor lock-in a zbytečné poplatky.',
      durationSec: 4,
      accent: palette.secondary,
      motion: 'slide',
    },
    {
      id: 'sc_3',
      label: '03 · Řešení',
      headline: '16 agentů + lokální AI',
      body: 'WebGPU, Ollama, hybridní paměť BM25 + Cosine a guardrails.',
      narration: 'NEXUS X spojuje šestnáct specializovaných rolí s lokálními modely.',
      durationSec: 5,
      accent: palette.primary,
      motion: 'pulse',
    },
    {
      id: 'sc_4',
      label: '04 · Výzva k akci',
      headline: 'Stáhněte celý stack v ZIPu',
      body: 'MoviePy 2.x, FastAPI, Docker Compose a Cloud SQL schéma.',
      narration: 'Stáhněte si připravený ZIP archiv a spusťte vlastní továrnu ještě dnes.',
      durationSec: 5,
      accent: palette.secondary,
      motion: 'fade',
    },
  ];

  const durationSec = scenes.reduce((s, sc) => s + sc.durationSec, 0);
  const project: VideoProjectDef = {
    id: `vid_${Date.now().toString(36)}`,
    title: cleanTopic.slice(0, 80),
    aspectRatio,
    theme,
    fps,
    durationSec,
    scenes,
    subtitlesSrt: '',
    moviepyScript: '',
  };
  project.subtitlesSrt = generateSrtSubtitles(project.scenes);
  project.moviepyScript = generateMoviePy2Script(project);
  return project;
}

function formatSrtTime(sec: number): string {
  const whole = Math.floor(sec);
  const ms = Math.round((sec - whole) * 1000);
  const hh = String(Math.floor(whole / 3600)).padStart(2, '0');
  const mm = String(Math.floor((whole % 3600) / 60)).padStart(2, '0');
  const ss = String(whole % 60).padStart(2, '0');
  return `${hh}:${mm}:${ss},${String(ms).padStart(3, '0')}`;
}

export function generateSrtSubtitles(scenes: VideoScene[]): string {
  let cursor = 0;
  return scenes
    .map((sc, i) => {
      const start = cursor;
      const end = cursor + Math.max(1, sc.durationSec);
      cursor = end;
      return `${i + 1}\n${formatSrtTime(start)} --> ${formatSrtTime(end)}\n${sc.narration || sc.headline}\n`;
    })
    .join('\n');
}

export function generateMoviePy2Script(project: Pick<VideoProjectDef, 'title' | 'aspectRatio' | 'theme' | 'fps' | 'scenes'>): string {
  const [width, height] =
    project.aspectRatio === '16:9' ? [1920, 1080] : project.aspectRatio === '1:1' ? [1080, 1080] : [1080, 1920];
  const palette = getVideoThemePalette(project.theme);
  const hexToRgb = (hex: string): string => {
    const clean = hex.replace('#', '');
    const n = parseInt(clean, 16);
    return `(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
  };
  const safeScenesJson = JSON.stringify(
    project.scenes.map((s) => ({
      label: s.label,
      headline: s.headline,
      body: s.body,
      duration: Math.max(1, s.durationSec),
    })),
    null,
    4
  );

  return `"""NEXUS X Video Factory — MoviePy 2.x renderer (zero commercial API keys).
Title: ${project.title}
Usage:
    pip install moviepy pillow
    python services/video-factory/moviepy_render.py
"""
from moviepy import ColorClip, CompositeVideoClip, TextClip, concatenate_videoclips

WIDTH = ${width}
HEIGHT = ${height}
FPS = ${project.fps}
BG_RGB = ${hexToRgb(palette.bg)}
TEXT_HEX = "${palette.text}"
ACCENT_HEX = "${palette.primary}"

SCENES = ${safeScenesJson}


def render_video(output_path: str = "nexus_x_output.mp4") -> None:
    clips = []
    for scene in SCENES:
        dur = float(scene["duration"])
        bg = ColorClip(size=(WIDTH, HEIGHT), color=BG_RGB).with_duration(dur)
        label_clip = (
            TextClip(text=scene["label"], font_size=42, color=ACCENT_HEX, method="label")
            .with_position(("center", int(HEIGHT * 0.28)))
            .with_duration(dur)
        )
        head_clip = (
            TextClip(
                text=scene["headline"],
                font_size=76 if WIDTH >= 1080 else 56,
                color=TEXT_HEX,
                size=(int(WIDTH * 0.84), None),
                method="caption",
                text_align="center",
            )
            .with_position(("center", int(HEIGHT * 0.40)))
            .with_duration(dur)
        )
        body_clip = (
            TextClip(
                text=scene["body"],
                font_size=44,
                color="#cbd5e1" if BG_RGB[0] < 128 else "#334155",
                size=(int(WIDTH * 0.80), None),
                method="caption",
                text_align="center",
            )
            .with_position(("center", int(HEIGHT * 0.58)))
            .with_duration(dur)
        )
        clips.append(CompositeVideoClip([bg, label_clip, head_clip, body_clip]))

    final = concatenate_videoclips(clips, method="compose")
    final.write_videofile(output_path, fps=FPS, codec="libx264", audio=False)


if __name__ == "__main__":
    render_video()
`;
}
