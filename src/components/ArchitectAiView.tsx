import {
  ArrowLeft,
  ArrowUp,
  Check,
  Copy,
  Cpu,
  Database,
  Download,
  FileCode2,
  Film,
  GitBranch,
  Image as ImageIcon,
  Layers,
  Mic,
  MicOff,
  Paperclip,
  Plus,
  Puzzle,
  RefreshCw,
  Server,
  ShieldAlert,
  ShieldCheck,
  Slash,
  Sparkles,
  Users,
  Volume2,
  VolumeX,
  Wand2,
  X,
} from 'lucide-react';
import { type ChangeEvent, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ProjectFile } from '../data/types';
import { nexusFetch } from '../lib/apiClient';
import { formatBytes, getEffectiveContent } from '../utils/archive';
import {
  SLASH_HELPERS,
  enhanceStudioPrompt,
  isImageMime,
  type SlashHelperDef,
  type VisionAttachment,
} from '../utils/frontierMediaEngine';
import {
  AUTONOMOUS_SQUADS,
  FREE_GEMINI_MODELS,
  ZERO_KEY_ENDPOINT_PRESETS,
  inferComputerTabForWorkflow,
  type AutonomousSquadDef,
  type ComputerPaneTab,
  type StudioEngineKind,
} from '../utils/manusStudioHelpers';
import {
  NEXUS_X_16_AGENTS,
  buildLocalHashEmbedding,
  generateFollowUpCommands,
  scanAndRedactGuardrails,
  type MemoryItem,
  type RunTraceRecord,
} from '../utils/nexusXEngine';
import {
  assembleModuleFromBlueprint,
  assembleWorkflowFromGoal,
  parseMultimodalSpecForAssembler,
  regenerateFailingProjectFiles,
  reprogramAgentFromRlCritique,
  type EvolutionRecord,
} from '../utils/selfImprovementEngine';
import {
  runFrontierMultiEvolution,
  type MultiEvolutionTournamentResult,
} from '../utils/multiEvolutionEngine';
import {
  BUILTIN_AGENTS,
  BUILTIN_WORKFLOWS,
  buildSimulatedRunnerCards,
  buildSuggestedPluginArtifact,
  extractPatchArtifactsFromMarkdown,
  extractTargetFromPrompt,
  findRelevantFilesForPrompt,
  orderWorkflowNodes,
  runQuickSyntaxCheck,
  runRlThinkingLoop,
  type StudioArtifact,
  type StudioRunRecord,
  type StudioStep,
  type SuperAgentDef,
  type SuperSkillId,
  type WorkflowGraphDef,
} from '../utils/superAgentEngine';
import { LiveComputerPane } from './LiveComputerPane';
import { OmniStudioPanel } from './OmniStudioPanel';
import { SuperAgentsPanel } from './SuperAgentsPanel';
import { UnifiedStudioMenu } from './UnifiedStudioMenu';
import { type MediaStudioSubTab } from './VisionMediaStudioPanel';
import { WorkflowGraphPanel } from './WorkflowGraphPanel';
import {
  downloadAllOutputsZip,
  downloadArtifactFile,
  downloadMessageJson,
  downloadMessageMarkdown,
  downloadRunJson,
  downloadRunMarkdown,
} from '../utils/studioExports';
import { loadSavedSuperPowers } from '../utils/superPowerEngine';

export interface ReasoningMessage {
  id: string;
  role: 'user' | 'assistant';
  prompt?: string;
  contextPaths?: string[];
  answer?: string;
  thoughts?: string[];
  runtimeLabel?: string;
  error?: string;
}

export interface StudioLaunchTask {
  id: string;
  prompt: string;
  workflowId: string;
  rlIterations: number;
  targetComputerTab?: ComputerPaneTab;
  mediaSubTab?: MediaStudioSubTab;
}

export interface StudioRunSummary {
  id: string;
  prompt: string;
  workflowName: string;
  rlScoreFinal: number;
  createdAt: string;
}

type StudioOverlayView = 'workspace' | 'agents' | 'graph' | 'omni';

interface WebLlmEngineLike {
  chat: {
    completions: {
      create: (opts: {
        messages: Array<{ role: string; content: string }>;
        stream?: boolean;
      }) => Promise<AsyncIterable<{ choices?: Array<{ delta?: { content?: string } }> }>>;
    };
  };
}

interface ArchitectAiViewProps {
  files: ProjectFile[];
  baseFiles?: ProjectFile[];
  customFiles?: ProjectFile[];
  overrides: Record<string, string>;
  initialContextPath?: string;
  pendingTask?: StudioLaunchTask | null;
  selectedRunSignal?: { id: string | null; nonce: number } | null;
  dbSignedIn?: boolean;
  messages: ReasoningMessage[];
  onMessagesChange: (next: ReasoningMessage[]) => void;
  onApplyCodeToFile: (path: string, code: string) => void;
  onCreatePlugin?: (plugin: { path: string; content: string; description: string }) => void;
  onDeletePlugin?: (path: string) => void;
  onOpenFileInDiff: (path: string) => void;
  onWorkflowsChange?: (workflows: WorkflowGraphDef[]) => void;
  onRunsChange?: (runs: StudioRunSummary[]) => void;
  onClearPendingTask?: () => void;
}

const WEBLLM_MODELS = [
  { id: 'Qwen2.5-1.5B-Instruct-q4f16_1-MLC', label: 'Qwen 2.5 1.5B (~1 GB VRAM)' },
  { id: 'Llama-3.2-1B-Instruct-q4f16_1-MLC', label: 'Llama 3.2 1B (~0.7 GB VRAM)' },
];

const ENDPOINT_STORAGE_KEY = 'nexus-v10-custom-endpoint-url';
const ENDPOINT_MODEL_STORAGE_KEY = 'nexus-v10-custom-endpoint-model';
const STUDIO_AGENTS_KEY = 'nexus-v10-studio-agents-v1';
const STUDIO_WORKFLOWS_KEY = 'nexus-v10-studio-workflows-v1';
const STUDIO_RUNS_KEY = 'nexus-v10-studio-runs-v1';
const STUDIO_MEMORY_KEY = 'nexus-v10-hybrid-memory-v1';
const STUDIO_TRACES_KEY = 'nexus-v10-run-traces-v1';
const STUDIO_EVOLUTIONS_KEY = 'nexus-v10-studio-evolutions-v1';

function formatCardCountCs(count: number): string {
  if (count === 1) return '1 simulovaná Docker/Browser karta';
  if (count >= 2 && count <= 4) return `${count} simulované Docker/Browser karty`;
  return `${count} simulovaných Docker/Browser karet`;
}

function renderInlineMarkdown(text: string): ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-slate-900">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code key={idx} className="px-1 py-0.5 text-[0.92em] font-mono bg-slate-100 text-slate-800 rounded">
          {part.slice(1, -1)}
        </code>
      );
    }
    return part;
  });
}

function FormattedMarkdown({ text, compact = false }: { text: string; compact?: boolean }) {
  const lines = text.split('\n');
  return (
    <div className={`${compact ? 'text-[11px]' : 'text-xs'} text-slate-800 leading-relaxed space-y-1.5 break-words`}>
      {lines.map((raw, i) => {
        const line = raw.trim();
        if (!line) return <div key={i} className="h-1" />;
        if (line.startsWith('### ')) {
          return (
            <h3 key={i} className="font-semibold text-slate-900 pt-1">
              {renderInlineMarkdown(line.slice(4))}
            </h3>
          );
        }
        if (line.startsWith('## ')) {
          return (
            <h2 key={i} className="font-bold text-slate-900 pt-1.5">
              {renderInlineMarkdown(line.slice(3))}
            </h2>
          );
        }
        if (line.startsWith('- ') || line.startsWith('* ')) {
          return (
            <div key={i} className="flex items-start gap-1.5 pl-1">
              <span className="text-slate-400 select-none mt-0.5">•</span>
              <div className="min-w-0 flex-1">{renderInlineMarkdown(line.slice(2))}</div>
            </div>
          );
        }
        return <p key={i}>{renderInlineMarkdown(line)}</p>;
      })}
    </div>
  );
}

export function ArchitectAiView({
  files,
  baseFiles,
  customFiles = [],
  overrides,
  initialContextPath = '',
  pendingTask = null,
  selectedRunSignal = null,
  dbSignedIn = false,
  messages,
  onMessagesChange,
  onApplyCodeToFile,
  onCreatePlugin,
  onDeletePlugin,
  onOpenFileInDiff,
  onWorkflowsChange,
  onRunsChange,
  onClearPendingTask,
}: ArchitectAiViewProps) {
  const [overlayView, setOverlayView] = useState<StudioOverlayView>('workspace');
  const [computerTab, setComputerTab] = useState<ComputerPaneTab>('steps');
  const [mediaSubTab, setMediaSubTab] = useState<MediaStudioSubTab>('video');
  const [engine, setEngine] = useState<StudioEngineKind>('endpoint');
  const [showEngineConfig, setShowEngineConfig] = useState(false);

  // Persisted studio entities (PG when signed in, localStorage fallback)
  const [customAgents, setCustomAgents] = useState<SuperAgentDef[]>(() => {
    try {
      const raw = window.localStorage.getItem(STUDIO_AGENTS_KEY);
      return raw ? (JSON.parse(raw) as SuperAgentDef[]) : [];
    } catch {
      return [];
    }
  });
  const [customWorkflows, setCustomWorkflows] = useState<WorkflowGraphDef[]>(() => {
    try {
      const raw = window.localStorage.getItem(STUDIO_WORKFLOWS_KEY);
      return raw ? (JSON.parse(raw) as WorkflowGraphDef[]) : [];
    } catch {
      return [];
    }
  });
  const [runs, setRuns] = useState<StudioRunRecord[]>(() => {
    try {
      const raw = window.localStorage.getItem(STUDIO_RUNS_KEY);
      return raw ? (JSON.parse(raw) as StudioRunRecord[]) : [];
    } catch {
      return [];
    }
  });
  const [memoryItems, setMemoryItems] = useState<MemoryItem[]>(() => {
    try {
      const raw = window.localStorage.getItem(STUDIO_MEMORY_KEY);
      return raw ? (JSON.parse(raw) as MemoryItem[]) : [];
    } catch {
      return [];
    }
  });
  const [traces, setTraces] = useState<RunTraceRecord[]>(() => {
    try {
      const raw = window.localStorage.getItem(STUDIO_TRACES_KEY);
      return raw ? (JSON.parse(raw) as RunTraceRecord[]) : [];
    } catch {
      return [];
    }
  });
  const [evolutions, setEvolutions] = useState<EvolutionRecord[]>(() => {
    try {
      const raw = window.localStorage.getItem(STUDIO_EVOLUTIONS_KEY);
      return raw ? (JSON.parse(raw) as EvolutionRecord[]) : [];
    } catch {
      return [];
    }
  });
  const [lastTournament, setLastTournament] = useState<MultiEvolutionTournamentResult | null>(null);
  const [autoEvolveEnabled, setAutoEvolveEnabled] = useState(true);
  const [studioSyncState, setStudioSyncState] = useState<'local' | 'synced' | 'loading' | 'error'>(
    dbSignedIn ? 'loading' : 'local'
  );

  const allAgents = useMemo(() => {
    const customMap = new Map(customAgents.map((a) => [a.id, a]));
    const baseMerged = [...BUILTIN_AGENTS, ...NEXUS_X_16_AGENTS].map(
      (base) => customMap.get(base.id) ?? base
    );
    const extraCustom = customAgents.filter(
      (c) => !BUILTIN_AGENTS.some((b) => b.id === c.id) && !NEXUS_X_16_AGENTS.some((n) => n.id === c.id)
    );
    return [...baseMerged, ...extraCustom];
  }, [customAgents]);
  const allWorkflows = useMemo(
    () => [...BUILTIN_WORKFLOWS, ...customWorkflows],
    [customWorkflows]
  );

  useEffect(() => {
    onWorkflowsChange?.(allWorkflows);
  }, [allWorkflows, onWorkflowsChange]);

  useEffect(() => {
    onRunsChange?.(
      runs.slice(0, 15).map((r) => ({
        id: r.id,
        prompt: r.prompt,
        workflowName: r.workflowName,
        rlScoreFinal: r.rlScoreFinal,
        createdAt: r.createdAt,
      }))
    );
  }, [runs, onRunsChange]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STUDIO_AGENTS_KEY, JSON.stringify(customAgents));
      window.localStorage.setItem(STUDIO_WORKFLOWS_KEY, JSON.stringify(customWorkflows));
      window.localStorage.setItem(STUDIO_RUNS_KEY, JSON.stringify(runs.slice(0, 30)));
      window.localStorage.setItem(STUDIO_MEMORY_KEY, JSON.stringify(memoryItems.slice(0, 40)));
      window.localStorage.setItem(STUDIO_TRACES_KEY, JSON.stringify(traces.slice(0, 30)));
      window.localStorage.setItem(STUDIO_EVOLUTIONS_KEY, JSON.stringify(evolutions.slice(0, 50)));
    } catch {
      // Storage unavailable
    }
  }, [customAgents, customWorkflows, runs, memoryItems, traces, evolutions]);

  // Hydrate studio state from PostgreSQL when authenticated
  useEffect(() => {
    if (!dbSignedIn) {
      setStudioSyncState('local');
      return;
    }
    let active = true;
    setStudioSyncState('loading');
    void (async () => {
      try {
        const resp = await nexusFetch('/api/v10/studio/bootstrap');
        if (!resp.ok || !active) {
          if (active) setStudioSyncState('error');
          return;
        }
        const data = (await resp.json()) as {
          agents?: SuperAgentDef[];
          workflows?: WorkflowGraphDef[];
          runs?: StudioRunRecord[];
          evolutions?: EvolutionRecord[];
        };
        if (!active) return;
        if (Array.isArray(data.agents)) setCustomAgents(data.agents);
        if (Array.isArray(data.workflows)) setCustomWorkflows(data.workflows);
        if (Array.isArray(data.runs)) setRuns(data.runs);
        if (Array.isArray(data.evolutions)) setEvolutions(data.evolutions);
        setStudioSyncState('synced');

        const [memResp, trResp] = await Promise.all([
          nexusFetch('/api/v10/nexusx/memory').catch(() => null),
          nexusFetch('/api/v10/nexusx/traces').catch(() => null),
        ]);
        if (!active) return;
        if (memResp && memResp.ok) {
          const memData = (await memResp.json()) as { items?: MemoryItem[] };
          if (Array.isArray(memData.items)) setMemoryItems(memData.items);
        }
        if (trResp && trResp.ok) {
          const trData = (await trResp.json()) as { traces?: RunTraceRecord[] };
          if (Array.isArray(trData.traces)) setTraces(trData.traces);
        }
      } catch {
        if (active) setStudioSyncState('error');
      }
    })();
    return () => {
      active = false;
    };
  }, [dbSignedIn]);

  // Composer & execution state (starts in clean Manus Welcome Canvas when null)
  const [activeWorkflowId, setActiveWorkflowId] = useState<string>('wf_autonomous_squad');
  const [rlDepth, setRlDepth] = useState<number>(2);
  const [prompt, setPrompt] = useState('');
  const [selectedPaths, setSelectedPaths] = useState<string[]>(() =>
    initialContextPath ? [initialContextPath] : []
  );
  const [pickerPath, setPickerPath] = useState('');
  const [mediaAttachments, setMediaAttachments] = useState<VisionAttachment[]>([]);
  const [showSlashPalette, setShowSlashPalette] = useState(false);
  const [isListeningVoice, setIsListeningVoice] = useState(false);
  const [isSpeakingAnswer, setIsSpeakingAnswer] = useState(false);
  const [isRunning, setIsRunning] = useState(false);
  const [activeRun, setActiveRun] = useState<StudioRunRecord | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [showUnifiedMenu, setShowUnifiedMenu] = useState(false);
  const [isExportingBundle, setIsExportingBundle] = useState(false);
  const [groundingLinks, setGroundingLinks] = useState<Array<{ title: string; url: string }>>([]);
  const consumedTaskIdRef = useRef<string | null>(null);
  const consumedRunNonceRef = useRef<number | null>(null);

  // WebLLM state (zero-key in-browser WebGPU)
  const webGpuSupported = typeof navigator !== 'undefined' && 'gpu' in navigator;
  const [webllmModelId, setWebllmModelId] = useState(WEBLLM_MODELS[0].id);
  const [webllmStatus, setWebllmStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [webllmProgress, setWebllmProgress] = useState('');
  const engineRef = useRef<WebLlmEngineLike | null>(null);

  // Custom zero-key OpenAI-compatible endpoint (Ollama / LiteLLM / LM Studio / vLLM)
  const [endpointUrl, setEndpointUrl] = useState(() => {
    try {
      return window.localStorage.getItem(ENDPOINT_STORAGE_KEY) || 'http://localhost:11434/v1';
    } catch {
      return 'http://localhost:11434/v1';
    }
  });
  const [endpointModel, setEndpointModel] = useState(() => {
    try {
      return window.localStorage.getItem(ENDPOINT_MODEL_STORAGE_KEY) || 'qwen3.5:latest';
    } catch {
      return 'qwen3.5:latest';
    }
  });
  const [endpointModels, setEndpointModels] = useState<string[]>([]);
  const [endpointStatus, setEndpointStatus] = useState<string | null>(null);
  const [endpointVerified, setEndpointVerified] = useState(false);
  const [testingEndpoint, setTestingEndpoint] = useState(false);

  // Optional Free-Tier Gemini model selection (never paid models)
  const [geminiModel, setGeminiModel] = useState<string>(FREE_GEMINI_MODELS[0].id);
  const [geminiThinking, setGeminiThinking] = useState<'minimal' | 'low' | 'medium' | 'high'>('medium');
  const [geminiSearch, setGeminiSearch] = useState<boolean>(true);

  useEffect(() => {
    if (initialContextPath && !selectedPaths.includes(initialContextPath)) {
      setSelectedPaths((prev) => (prev.length >= 6 ? prev : [...prev, initialContextPath]));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialContextPath]);

  useEffect(() => {
    try {
      window.localStorage.setItem(ENDPOINT_STORAGE_KEY, endpointUrl);
      window.localStorage.setItem(ENDPOINT_MODEL_STORAGE_KEY, endpointModel);
    } catch {
      // Ignore storage error
    }
  }, [endpointUrl, endpointModel]);

  const allPaths = useMemo(() => files.map((f) => f.path), [files]);
  const activeWorkflow = useMemo(
    () => allWorkflows.find((w) => w.id === activeWorkflowId) ?? allWorkflows[0],
    [allWorkflows, activeWorkflowId]
  );

  const contextByteCount = useMemo(() => {
    let total = 0;
    for (const p of selectedPaths) {
      const f = files.find((item) => item.path === p);
      if (f) total += new TextEncoder().encode(getEffectiveContent(f, overrides)).length;
    }
    return total;
  }, [selectedPaths, files, overrides]);

  const copyText = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId(null), 1600);
    } catch {
      // Clipboard blocked
    }
  };

  const loadWebLlmEngine = async (): Promise<WebLlmEngineLike> => {
    if (engineRef.current && webllmStatus === 'ready') return engineRef.current;
    if (!webGpuSupported) {
      throw new Error('Tento prohlížeč nepodporuje WebGPU. Přepněte na Ollama / LiteLLM endpoint.');
    }
    setWebllmStatus('loading');
    setWebllmProgress('Načítám WebLLM runtime…');
    const cdnUrl = 'https://esm.run/@mlc-ai/web-llm';
    const mod = (await import(/* @vite-ignore */ cdnUrl)) as {
      CreateMLCEngine: (
        model: string,
        opts: { initProgressCallback?: (r: { text?: string; progress?: number }) => void }
      ) => Promise<WebLlmEngineLike>;
    };
    const eng = await mod.CreateMLCEngine(webllmModelId, {
      initProgressCallback: (report) => {
        const pct = typeof report.progress === 'number' ? `${Math.round(report.progress * 100)} %` : '';
        setWebllmProgress(report.text || `Stahuji model… ${pct}`);
      },
    });
    engineRef.current = eng;
    setWebllmStatus('ready');
    setWebllmProgress(`Model ${webllmModelId} připraven lokálně v WebGPU.`);
    return eng;
  };

  const handleTestEndpoint = async () => {
    const clean = endpointUrl.trim().replace(/\/+$/, '');
    if (!clean) return;
    setTestingEndpoint(true);
    setEndpointStatus(null);
    try {
      const resp = await fetch(`${clean}/models`, {
        headers: { Authorization: 'Bearer no-key-local' },
      });
      if (!resp.ok) {
        setEndpointVerified(false);
        setEndpointStatus(`HTTP ${resp.status} — zkontrolujte cestu (/v1).`);
        return;
      }
      const data = (await resp.json()) as { data?: Array<{ id?: string }> };
      const ids = (data.data ?? []).map((m) => m.id).filter((id): id is string => Boolean(id));
      setEndpointModels(ids);
      setEndpointVerified(true);
      if (ids.length > 0 && !ids.includes(endpointModel)) setEndpointModel(ids[0]);
      setEndpointStatus(`Připojeno bez klíče! Nalezeno modelů: ${ids.length}.`);
    } catch (err) {
      setEndpointVerified(false);
      setEndpointStatus(
        `Nedostupné (${err instanceof Error ? err.message : 'síťová chyba'}). Spusťte lokální Ollamu/LiteLLM nebo Cloudflare tunel.`
      );
    } finally {
      setTestingEndpoint(false);
    }
  };

  const handleAttachMedia = async (e: ChangeEvent<HTMLInputElement>) => {
    const selected = Array.from(e.target.files ?? []);
    if (selected.length === 0) return;
    const next: VisionAttachment[] = [];
    for (const file of selected.slice(0, 4 - mediaAttachments.length)) {
      if (file.size > 4_000_000) {
        setStatusNotice(`Soubor ${file.name} překračuje limit 4 MB.`);
        continue;
      }
      const dataUrl = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
        reader.onerror = () => resolve('');
        reader.readAsDataURL(file);
      });
      if (!dataUrl) continue;
      const comma = dataUrl.indexOf(',');
      const base64Data = comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl;
      const mimeType = file.type || 'application/octet-stream';
      next.push({
        id: `att_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
        name: file.name,
        mimeType,
        sizeBytes: file.size,
        base64Data,
        previewUrl: isImageMime(mimeType) ? dataUrl : undefined,
      });
    }
    if (next.length > 0) {
      setMediaAttachments((prev) => [...prev, ...next].slice(0, 4));
    }
    e.target.value = '';
  };

  const handleVoiceDictate = () => {
    const win = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
    };
    const Rec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!Rec) {
      setStatusNotice('Hlasové diktování není v tomto prohlížeči podporováno.');
      return;
    }
    const rec = new Rec();
    rec.lang = 'cs-CZ';
    rec.interimResults = false;
    setIsListeningVoice(true);
    rec.onresult = (ev) => {
      const text = ev.results?.[0]?.[0]?.transcript || '';
      if (text) setPrompt((prev) => (prev ? `${prev.trim()} ${text}` : text));
    };
    rec.onerror = () => setIsListeningVoice(false);
    rec.onend = () => setIsListeningVoice(false);
    rec.start();
  };

  const handleSpeakAnswer = (text: string) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      setStatusNotice('Hlasový přednes TTS není v tomto prohlížeči k dispozici.');
      return;
    }
    if (isSpeakingAnswer) {
      window.speechSynthesis.cancel();
      setIsSpeakingAnswer(false);
      return;
    }
    window.speechSynthesis.cancel();
    const utt = new SpeechSynthesisUtterance(text.replace(/[#`*]/g, '').slice(0, 1200));
    utt.lang = 'cs-CZ';
    utt.onend = () => setIsSpeakingAnswer(false);
    utt.onerror = () => setIsSpeakingAnswer(false);
    setIsSpeakingAnswer(true);
    window.speechSynthesis.speak(utt);
  };

  const applySlashHelper = (helper: SlashHelperDef) => {
    setActiveWorkflowId(helper.workflowId);
    setComputerTab(helper.targetComputerTab);
    if (helper.command === '/image') {
      setMediaSubTab('image');
    } else if (helper.command === '/video') {
      setMediaSubTab('video');
    }
    setPrompt(helper.template);
    setShowSlashPalette(false);
  };

  // Optional Free-Tier Gemini SSE call (used only when engine === 'gemini_free')
  const callServerGeminiFree = useCallback(
    async (
      userPrompt: string,
      ctxPaths: string[],
      onDelta?: (partial: string) => void
    ): Promise<{ answer: string; thoughts: string[]; links: Array<{ title: string; url: string }> } | null> => {
      try {
        const resp = await fetch('/api/v10/omni/stream', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            prompt: userPrompt,
            mode: mediaAttachments.length > 0 ? 'chat' : 'chat',
            model: geminiModel,
            thinkingLevel: geminiThinking,
            enableSearch: geminiSearch,
            enableUrlContext: true,
            enableTools: true,
            contextPaths: ctxPaths.slice(0, 5),
            history: [],
            attachments: mediaAttachments.map((att) => ({
              name: att.name,
              mimeType: att.mimeType,
              sizeBytes: att.sizeBytes,
              data: att.base64Data,
            })),
          }),
        });
        if (!resp.ok || !resp.body) return null;

        const reader = resp.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let answer = '';
        const thoughts: string[] = [];
        let links: Array<{ title: string; url: string }> = [];

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const chunks = buffer.split('\n\n');
          buffer = chunks.pop() || '';
          for (const chunk of chunks) {
            const eventMatch = chunk.match(/^event:\s*(.+)$/m);
            const dataMatch = chunk.match(/^data:\s*(.+)$/m);
            if (!eventMatch || !dataMatch) continue;
            const ev = eventMatch[1].trim();
            const payload = JSON.parse(dataMatch[1]) as Record<string, unknown>;
            if (ev === 'thought' && typeof payload.text === 'string') {
              thoughts.push(payload.text);
            } else if (ev === 'grounding' && Array.isArray(payload.links)) {
              links = payload.links as Array<{ title: string; url: string }>;
            } else if (ev === 'delta' && typeof payload.text === 'string') {
              answer += payload.text;
              onDelta?.(answer);
            } else if (ev === 'error') {
              return null;
            } else if (ev === 'done' && typeof payload.answer === 'string' && !answer) {
              answer = payload.answer;
            }
          }
        }
        return answer.trim() ? { answer: answer.trim(), thoughts, links } : null;
      } catch {
        return null;
      }
    },
    [geminiModel, geminiThinking, geminiSearch, mediaAttachments]
  );

  // Build inference bridge respecting Hybrid Zero-Key + Optional Free Gemini preference
  const buildHybridInferenceBridge = useCallback(async (): Promise<{
    label: string;
    isGeminiFree?: boolean;
    call?: (msgs: Array<{ role: string; content: string }>) => Promise<string>;
  }> => {
    if (engine === 'gemini_free') {
      return { label: `Gemini Free · ${geminiModel}`, isGeminiFree: true };
    }

    if (engine === 'webllm') {
      if (engineRef.current && webllmStatus === 'ready') {
        return {
          label: `WebGPU · ${webllmModelId}`,
          call: async (msgs) => {
            const stream = await engineRef.current!.chat.completions.create({
              messages: msgs,
              stream: true,
            });
            let acc = '';
            for await (const chunk of stream) {
              acc += chunk.choices?.[0]?.delta?.content || '';
            }
            return acc.trim();
          },
        };
      }
      return { label: 'Zero-key tools (WebGPU model nenahrán)' };
    }

    const clean = endpointUrl.trim().replace(/\/+$/, '');
    if (!clean) return { label: 'Zero-key tools (bez endpointu)' };
    if (!endpointVerified) {
      return { label: 'Zero-key tools (Ollama/LiteLLM nepřipojen)' };
    }

    const modelName = endpointModel.trim() || 'qwen3.5:latest';
    const imageAtts = mediaAttachments.filter((a) => isImageMime(a.mimeType) && a.previewUrl);
    return {
      label: `Endpoint · ${modelName}`,
      call: async (msgs) => {
        const formattedMsgs =
          imageAtts.length > 0
            ? msgs.map((m, idx) =>
                idx === msgs.length - 1 && m.role === 'user'
                  ? {
                      role: m.role,
                      content: [
                        { type: 'text', text: m.content },
                        ...imageAtts.map((img) => ({
                          type: 'image_url',
                          image_url: { url: img.previewUrl },
                        })),
                      ],
                    }
                  : m
              )
            : msgs;
        const resp = await fetch(`${clean}/chat/completions`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer no-key-local',
          },
          body: JSON.stringify({
            model: modelName,
            messages: formattedMsgs,
            stream: false,
          }),
        });
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const json = (await resp.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        return json.choices?.[0]?.message?.content?.trim() || '';
      },
    };
  }, [engine, geminiModel, webllmStatus, webllmModelId, endpointUrl, endpointModel, endpointVerified, mediaAttachments]);

  const executeWorkflowRun = useCallback(
    async (taskPrompt: string, wfId: string, rlIter: number, preferredComputerTab?: ComputerPaneTab) => {
      const rawPrompt = taskPrompt.trim();
      if (!rawPrompt || isRunning) return;

      // Guardrails PII redaction & prompt-injection check
      const guard = scanAndRedactGuardrails(rawPrompt);
      if (guard.blocked) {
        setStatusNotice(
          `Guardrails zablokovaly zadání kvůli riziku (${guard.flags.join(', ')}). Upravte text bez pokusů o override nebo <script>.`
        );
        return;
      }
      const cleanPrompt = guard.cleanText;

      const wf = allWorkflows.find((w) => w.id === wfId) ?? allWorkflows[0];
      const orderedNodes = orderWorkflowNodes(wf.nodes, wf.edges);
      const target = extractTargetFromPrompt(cleanPrompt);
      const relevantFiles = findRelevantFilesForPrompt(cleanPrompt, files, overrides, selectedPaths);
      const runId = `srun_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

      setIsRunning(true);
      setOverlayView('workspace');
      setComputerTab(inferComputerTabForWorkflow(wf.id, [], preferredComputerTab));
      setGroundingLinks([]);
      setStatusNotice(
        guard.redactedCount > 0
          ? `Guardrails automaticky redigovaly ${guard.redactedCount}× citlivý údaj (${guard.flags.join(', ')}).`
          : null
      );

      const llmBridge = await buildHybridInferenceBridge();
      const draftRun: StudioRunRecord = {
        id: runId,
        workflowId: wf.isPreset ? null : wf.id,
        workflowName: wf.name,
        prompt: cleanPrompt,
        engineLabel: llmBridge.label,
        status: 'completed',
        rlScoreInitial: 0,
        rlScoreFinal: 0,
        steps: [],
        artifacts: [],
        finalAnswer: '',
        createdAt: new Date().toISOString(),
      };
      setActiveRun(draftRun);

      const collectedSteps: StudioStep[] = [];
      const collectedArtifacts: StudioArtifact[] = [];
      const evidenceSnippets: string[] = [];
      if (mediaAttachments.length > 0) {
        evidenceSnippets.push(
          `Multimodální přílohy (${mediaAttachments.length}): ${mediaAttachments
            .map((a) => `${a.name} [${a.mimeType}, ${formatBytes(a.sizeBytes)}]`)
            .join(', ')}`
        );
      }
      let hasToolEvidence = mediaAttachments.length > 0;
      let hasCodeOrPatch = false;
      let lastDraftText = '';
      let rlInitial = 0;
      let rlFinal = 0;
      let effectiveEngineLabel = llmBridge.label;

      if (cleanPrompt.startsWith('/image') || /vygeneruj.*obráz|plakát|miniatur|png|svg/i.test(cleanPrompt)) {
        setMediaSubTab('image');
      } else if (cleanPrompt.startsWith('/video') || /video|shorts|moviepy/i.test(cleanPrompt)) {
        setMediaSubTab('video');
      }

      try {
        for (const node of orderedNodes) {
          const startedAt = performance.now();
          const agent = allAgents.find((a) => a.id === node.agentId);
          const skillsUsed: SuperSkillId[] = [];
          const thoughts: string[] = [];
          let stepOutput = '';
          let stepStatus: StudioStep['status'] = 'completed';
          let rlTrace = undefined;

          if (node.skills.includes('osint_live')) {
            skillsUsed.push('osint_live');
            const domain = target.domain || (target.ip ? undefined : 'example.org');
            const ip = target.ip;
            if (!dbSignedIn) {
              stepStatus = 'warning';
              thoughts.push('Živý OSINT na /api/v10/mcp/call vyžaduje přihlášení v záložce Auth Lab.');
              stepOutput += 'OSINT přeskočen: pro živé serverové volání se přihlaste v Auth Lab.\n';
            } else {
              const toolName = ip ? 'osint_ip_reverse_ptr' : 'osint_dns_and_email_auth';
              const args = ip ? { ip } : { domain: domain! };
              const osintResp = await nexusFetch('/api/v10/mcp/call', {
                method: 'POST',
                body: JSON.stringify({ tool: toolName, args }),
              }).catch(() => null);

              if (osintResp && osintResp.ok) {
                const payload = await osintResp.json();
                hasToolEvidence = true;
                const formatted = JSON.stringify(payload, null, 2);
                collectedArtifacts.push({
                  id: `art-osint-${Date.now()}-${collectedArtifacts.length}`,
                  kind: 'osint',
                  title: `${toolName} (${ip || domain})`,
                  description: 'Živý výsledek z serverového /api/v10/mcp/call s SSRF ochranou.',
                  content: formatted,
                });
                evidenceSnippets.push(`OSINT ${toolName}: ${formatted.slice(0, 700)}`);
                stepOutput += `Živý OSINT (${toolName}) proběhl úspěšně.\n`;
                thoughts.push(`Ověřeno přes /api/v10/mcp/call pro ${ip || domain}.`);
              } else {
                stepStatus = 'warning';
                thoughts.push('Serverový OSINT vrátil chybu nebo byl blokován RBAC/SSRF.');
                stepOutput += `OSINT (${toolName}) nedostupný (HTTP ${osintResp?.status ?? 0}).\n`;
              }
            }
          }

          if (node.skills.includes('file_patch')) {
            skillsUsed.push('file_patch');
            const syntax = runQuickSyntaxCheck(baseFiles ?? files, overrides, customFiles);
            hasToolEvidence = true;
            evidenceSnippets.push(`Kontrola syntaxe: ${syntax.summary}`);
            thoughts.push(`Načten kontext ${relevantFiles.length} souborů: ${relevantFiles.map((f) => f.path).join(', ')}.`);
            stepOutput += `${syntax.summary}\nAnalyzované soubory: ${relevantFiles.map((f) => f.path).join(', ')}.\n`;
          }

          if (node.skills.includes('plugin_forge')) {
            skillsUsed.push('plugin_forge');
            const pluginArt = buildSuggestedPluginArtifact(cleanPrompt);
            hasCodeOrPatch = true;
            hasToolEvidence = true;
            collectedArtifacts.push(pluginArt);
            thoughts.push(`Vygenerován návrh Python MCP pluginu: ${pluginArt.path}`);
            stepOutput += `Připraven návrh pluginu ${pluginArt.path} pro ZIP archiv.\n`;
          }

          if (node.skills.includes('all_visions') && (mediaAttachments.length > 0 || /vision|image|diagram|pdf|audio|assembl/i.test(cleanPrompt))) {
            skillsUsed.push('all_visions');
            const spec = parseMultimodalSpecForAssembler(mediaAttachments, cleanPrompt);
            hasToolEvidence = true;
            evidenceSnippets.push(spec.summaryText);
            thoughts.push(`All-Visions parser (${spec.mode}): ${spec.detectedComponents.join(', ')}.`);
            stepOutput += `All-Visions inspekce (${spec.mode}): ${spec.summaryText}\n`;
          }

          if (node.skills.includes('module_assembler') && /assembl|sestav|ui|modul|graf|blueprint/i.test(cleanPrompt)) {
            skillsUsed.push('module_assembler');
            const assembled = assembleModuleFromBlueprint({
              goalPrompt: cleanPrompt,
              attachments: mediaAttachments,
              baseFiles: baseFiles ?? files,
              overrides,
              customFiles,
            });
            if (assembled.validationIssues === 0) {
              hasCodeOrPatch = true;
              hasToolEvidence = true;
              collectedArtifacts.push({
                id: `art-asm-${Date.now()}-${collectedArtifacts.length}`,
                kind: 'plugin',
                title: assembled.file.path,
                path: assembled.file.path,
                description: assembled.file.description,
                content: assembled.file.content,
                applied: autoEvolveEnabled,
              });
              if (autoEvolveEnabled) {
                onCreatePlugin?.({
                  path: assembled.file.path,
                  content: assembled.file.content,
                  description: assembled.file.description,
                });
                setEvolutions((prev) => [assembled.evolution, ...prev].slice(0, 50));
                if (dbSignedIn) {
                  void nexusFetch('/api/v10/studio/evolutions', {
                    method: 'POST',
                    body: JSON.stringify(assembled.evolution),
                  }).catch(() => {});
                }
              }
              thoughts.push(`Live Assembler vygeneroval a validoval modul ${assembled.file.path}.`);
              stepOutput += `Live Assembler sestavil validní modul ${assembled.file.path} (0 chyb).\n`;
            }
          }

          if (
            node.skills.includes('auto_regenerate') &&
            !/\/evolve|multi-evolu|turnaj|pareto/i.test(cleanPrompt)
          ) {
            const healed = regenerateFailingProjectFiles(baseFiles ?? files, overrides, customFiles);
            if (healed.healedPaths.length > 0) {
              skillsUsed.push('auto_regenerate');
              hasToolEvidence = true;
              for (const p of healed.healedPaths) {
                if (healed.nextOverrides[p] !== undefined) {
                  onApplyCodeToFile(p, healed.nextOverrides[p]);
                }
              }
              setEvolutions((prev) => [healed.evolution, ...prev].slice(0, 50));
              if (dbSignedIn) {
                void nexusFetch('/api/v10/studio/evolutions', {
                  method: 'POST',
                  body: JSON.stringify(healed.evolution),
                }).catch(() => {});
              }
              thoughts.push(`Auto-Regenerátor opravil ${healed.healedPaths.length} souborů (${healed.healedPaths.join(', ')}).`);
              stepOutput += `Samoléčba ZIP: opraveny soubory ${healed.healedPaths.join(', ')}.\n`;
            }
          }

          const isSynthesizerOrLast = node.role === 'synthesizer' || node.id === orderedNodes[orderedNodes.length - 1].id;

          if (
            (node.skills.includes('self_reprogram') || wf.id === 'wf_self_improve_assemble') &&
            /\/evolve|multi-evolu|turnaj|pareto/i.test(cleanPrompt) &&
            isSynthesizerOrLast
          ) {
            skillsUsed.push('self_reprogram', 'module_assembler');
            const tour = runFrontierMultiEvolution({
              goalPrompt: cleanPrompt,
              availableAgents: allAgents,
              attachments: mediaAttachments,
              baseFiles: baseFiles ?? files,
              overrides,
              customFiles,
              generations: rlIter >= 3 ? 3 : 2,
            });
            setLastTournament(tour);
            hasToolEvidence = true;
            hasCodeOrPatch = true;
            if (autoEvolveEnabled) {
              setCustomAgents((prev) => [tour.bredAgent, ...prev.filter((a) => a.id !== tour.bredAgent.id)]);
              setCustomWorkflows((prev) => [tour.winningWorkflow, ...prev.filter((w) => w.id !== tour.winningWorkflow.id)]);
              onCreatePlugin?.({
                path: tour.winningModule.file.path,
                content: tour.winningModule.file.content,
                description: tour.winningModule.file.description,
              });
              if (tour.healedPaths.length > 0) {
                const healed = regenerateFailingProjectFiles(baseFiles ?? files, overrides, customFiles);
                for (const hp of healed.healedPaths) {
                  if (healed.nextOverrides[hp] !== undefined) {
                    onApplyCodeToFile(hp, healed.nextOverrides[hp]);
                  }
                }
              }
              setEvolutions((prev) => [tour.evolutionRecord, ...prev].slice(0, 50));
              const geneMemories: MemoryItem[] = tour.distilledGenes.map((g) => ({
                id: g.id,
                title: g.title,
                content: g.content,
                tags: g.tags,
                embedding: g.embedding,
                source: 'evolution',
                createdAt: new Date().toISOString(),
              }));
              setMemoryItems((prev) => [...geneMemories, ...prev].slice(0, 40));
              if (dbSignedIn) {
                void Promise.all([
                  nexusFetch('/api/v10/studio/agents', { method: 'POST', body: JSON.stringify(tour.bredAgent) }).catch(() => {}),
                  nexusFetch('/api/v10/studio/workflows', { method: 'POST', body: JSON.stringify(tour.winningWorkflow) }).catch(() => {}),
                  nexusFetch('/api/v10/studio/evolutions', { method: 'POST', body: JSON.stringify(tour.evolutionRecord) }).catch(() => {}),
                  ...geneMemories.map((m) =>
                    nexusFetch('/api/v10/nexusx/memory', {
                      method: 'POST',
                      body: JSON.stringify({
                        id: m.id,
                        title: m.title,
                        content: m.content,
                        tags: m.tags,
                        source: m.source,
                      }),
                    }).catch(() => {})
                  ),
                ]);
              }
            }
            thoughts.push(
              `Multi-Evoluce (${tour.generationsCount}G, ${tour.totalCandidatesEvaluated} variant): Pareto vítěz ${tour.bredAgent.name} (${tour.finalScore}/100).`
            );
            stepOutput += `Multi-Evoluce dokončena: Pareto vítěz ${tour.bredAgent.name} (${tour.finalScore}/100), modul ${tour.winningModule.file.path}.\n`;
          }

          if (node.skills.includes('runner_card')) {
            skillsUsed.push('runner_card');
            const cards = buildSimulatedRunnerCards(cleanPrompt, target);
            for (const c of cards) {
              if (!collectedArtifacts.some((a) => a.id === c.id)) {
                collectedArtifacts.push(c);
              }
            }
            thoughts.push(`Vytvořena ${formatCardCountCs(cards.length)} (neprovádí shell příkaz na serveru).`);
            stepOutput += `Připraveny ověřovací příkazy (${formatCardCountCs(cards.length)}).\n`;
          }

          if (llmBridge.isGeminiFree && isSynthesizerOrLast) {
            const gemResult = await callServerGeminiFree(
              `${cleanPrompt}\n\nKontext z nástrojů:\n${evidenceSnippets.join('\n') || 'Bez dalších dat.'}`,
              relevantFiles.map((f) => f.path),
              (partial) => {
                setActiveRun((prev) => (prev ? { ...prev, finalAnswer: partial } : prev));
              }
            );
            if (gemResult) {
              lastDraftText = gemResult.answer;
              stepOutput = `${stepOutput ? `${stepOutput}\n` : ''}${gemResult.answer}`;
              thoughts.push(...gemResult.thoughts.slice(0, 3));
              if (gemResult.links.length > 0) setGroundingLinks(gemResult.links);
              const patches = extractPatchArtifactsFromMarkdown(gemResult.answer, allPaths);
              for (const p of patches) {
                hasCodeOrPatch = true;
                if (!collectedArtifacts.some((a) => a.path === p.path && a.kind === 'patch')) {
                  collectedArtifacts.push(p);
                }
              }
            } else {
              effectiveEngineLabel = `${llmBridge.label} → lokální fallback`;
              thoughts.push('Serverový GEMINI_API_KEY není aktivní nebo vrátil chybu — použit lokální RL-Thinking fallback.');
            }
          } else if (llmBridge.call) {
            try {
              const ctxText = relevantFiles
                .map((f) => `Soubor ${f.path}:\n${f.content.slice(0, 2200)}`)
                .join('\n\n');
              const modelText = await llmBridge.call([
                {
                  role: 'system',
                  content:
                    agent?.systemPrompt ||
                    'Jsi SuperAgent projektu PAVELAI NEXUS V10. Odpovídej stručně a přesně v češtině.',
                },
                {
                  role: 'user',
                  content: [
                    `Úkol: ${cleanPrompt}`,
                    `Role kroku: ${node.label} (${node.role})`,
                    evidenceSnippets.length > 0 ? `Zjištění nástrojů:\n${evidenceSnippets.join('\n')}` : '',
                    node.role === 'builder' || node.role === 'planner' ? `Kontext repozitáře:\n${ctxText}` : '',
                    lastDraftText ? `Předchozí krok:\n${lastDraftText.slice(0, 1800)}` : '',
                  ]
                    .filter(Boolean)
                    .join('\n\n'),
                },
              ]);
              if (modelText) {
                stepOutput = `${stepOutput ? `${stepOutput}\n` : ''}${modelText}`;
                lastDraftText = modelText;
                const patches = extractPatchArtifactsFromMarkdown(modelText, allPaths);
                for (const p of patches) {
                  hasCodeOrPatch = true;
                  if (!collectedArtifacts.some((a) => a.path === p.path && a.kind === 'patch')) {
                    collectedArtifacts.push(p);
                  }
                }
              }
            } catch (err) {
              stepStatus = 'warning';
              thoughts.push(`Lokální model vrátil chybu: ${err instanceof Error ? err.message : 'neznámá chyba'}.`);
            }
          }

          if (!lastDraftText && !stepOutput.trim()) {
            stepOutput = `Krok „${node.label}“ dokončen v zero-key režimu.\nAnalyzované soubory: ${relevantFiles.map((f) => f.path).join(', ')}.`;
          }
          if (!lastDraftText && isSynthesizerOrLast) {
            lastDraftText = [
              `### Výsledek týmu: ${wf.name}`,
              `- **Úkol**: ${cleanPrompt}`,
              `- **Analyzované soubory**: ${relevantFiles.map((f) => `\`${f.path}\``).join(', ')}`,
              evidenceSnippets.length > 0
                ? `- **Ověření nástroji**: ${evidenceSnippets.join(' | ')}`
                : '- **Režim**: zero-key lokální orchestrace + Guardrails.',
              `- **Další krok**: v pravém panelu otevřete záložky File Diff, Video Canvas, Memory nebo Terminal. Pro vlastní generativní text připojte WebGPU, Ollamu/LiteLLM nebo Gemini Free v panelu Engine.`,
            ].join('\n');
          }

          // Run RL-Thinking Draft -> Critique -> Refine loop on critic/last node
          const isRlNode =
            wf.rlEnabled &&
            (node.role === 'critic' || node.id === orderedNodes[orderedNodes.length - 1].id) &&
            rlTrace === undefined;

          if (isRlNode && rlInitial === 0) {
            const rlResult = await runRlThinkingLoop({
              prompt: cleanPrompt,
              initialDraft: lastDraftText || stepOutput,
              maxIterations: rlIter,
              hasToolEvidence,
              hasCodeOrPatch,
              callLlm: llmBridge.call,
            });
            rlInitial = rlResult.initialScore;
            rlFinal = rlResult.finalScore;
            rlTrace = rlResult.traces;
            lastDraftText = rlResult.finalText;
            stepOutput = rlResult.finalText;
            thoughts.push(`RL-Thinking rubrika: ${rlInitial}/100 → ${rlFinal}/100 (${rlResult.traces.length} průchody).`);

            if (autoEvolveEnabled && agent) {
              const reprog = reprogramAgentFromRlCritique({
                agent,
                rlTrace: rlResult.traces,
                initialScore: rlInitial,
                finalScore: rlFinal,
                goalPrompt: cleanPrompt,
              });
              if (reprog.changed) {
                skillsUsed.push('self_reprogram');
                setCustomAgents((prev) => [
                  reprog.updatedAgent,
                  ...prev.filter((a) => a.id !== reprog.updatedAgent.id),
                ]);
                setEvolutions((prev) => [reprog.evolution, ...prev].slice(0, 50));
                thoughts.push(
                  `Smart Reprogrammer automaticky posílil agenta ${agent.name} (RL ${reprog.evolution.rlScoreBefore}→${reprog.evolution.rlScoreAfter}/100) se záložním rollbackem.`
                );
                if (dbSignedIn) {
                  void nexusFetch('/api/v10/studio/agents', {
                    method: 'POST',
                    body: JSON.stringify(reprog.updatedAgent),
                  }).catch(() => {});
                  void nexusFetch('/api/v10/studio/evolutions', {
                    method: 'POST',
                    body: JSON.stringify(reprog.evolution),
                  }).catch(() => {});
                }
              }
            }
          }

          const stepRecord: StudioStep = {
            id: `st_${node.id}_${Date.now().toString(36)}`,
            nodeId: node.id,
            agentName: agent?.name || node.label,
            role: node.role,
            status: stepStatus,
            startedAt: new Date().toLocaleTimeString('cs-CZ'),
            durationMs: Math.round(performance.now() - startedAt),
            skillsUsed,
            output: stepOutput.trim(),
            thoughts,
            rlTrace,
          };
          collectedSteps.push(stepRecord);

          setActiveRun({
            ...draftRun,
            engineLabel: effectiveEngineLabel,
            rlScoreInitial: rlInitial,
            rlScoreFinal: rlFinal,
            steps: [...collectedSteps],
            artifacts: [...collectedArtifacts],
            finalAnswer: lastDraftText,
          });
        }

        const completedRun: StudioRunRecord = {
          ...draftRun,
          engineLabel: effectiveEngineLabel,
          status: 'completed',
          rlScoreInitial: rlInitial,
          rlScoreFinal: rlFinal,
          steps: collectedSteps,
          artifacts: collectedArtifacts,
          finalAnswer: lastDraftText || 'Workflow bylo dokončeno.',
          completedAt: new Date().toISOString(),
        };
        setActiveRun(completedRun);
        setComputerTab(inferComputerTabForWorkflow(wf.id, collectedArtifacts, preferredComputerTab));
        setRuns((prev) => [completedRun, ...prev.filter((r) => r.id !== completedRun.id)].slice(0, 30));

        onMessagesChange([
          ...messages.slice(-20),
          { id: `u-${Date.now()}`, role: 'user', prompt: cleanPrompt, contextPaths: relevantFiles.map((f) => f.path) },
          {
            id: `a-${Date.now() + 1}`,
            role: 'assistant',
            answer: completedRun.finalAnswer,
            runtimeLabel: `${effectiveEngineLabel} · RL ${rlInitial}→${rlFinal}`,
          },
        ]);

        // Build & store Run Trace + Hybrid Memory note
        const followUps = generateFollowUpCommands(cleanPrompt, wf.name);
        const spans = collectedSteps.map((s) => ({
          id: s.id,
          name: s.agentName,
          role: s.role,
          durationMs: s.durationMs,
          status: (s.status === 'warning' ? 'warning' : 'ok') as 'ok' | 'warning' | 'error',
          detail: s.skillsUsed.join(', '),
        }));
        const totalMs = spans.reduce((acc, sp) => acc + sp.durationMs, 0);
        const newTrace: RunTraceRecord = {
          id: `tr_${Date.now().toString(36)}`,
          runId: completedRun.id,
          workflowName: wf.name,
          prompt: cleanPrompt,
          totalMs,
          guardrailFlags: guard.flags,
          spans,
          followUps,
          createdAt: new Date().toISOString(),
        };
        setTraces((prev) => [newTrace, ...prev].slice(0, 30));

        const memSummary = `${completedRun.finalAnswer.slice(0, 320)}`;
        const newMemItem: MemoryItem = {
          id: `mem_${Date.now().toString(36)}`,
          title: cleanPrompt.slice(0, 72),
          content: memSummary,
          tags: [wf.id.replace(/^wf_/, ''), 'workflow'],
          embedding: buildLocalHashEmbedding(`${cleanPrompt} ${memSummary}`),
          source: 'run',
          createdAt: new Date().toISOString(),
        };
        setMemoryItems((prev) => [newMemItem, ...prev].slice(0, 40));

        if (dbSignedIn) {
          void nexusFetch('/api/v10/studio/runs', {
            method: 'POST',
            body: JSON.stringify(completedRun),
          })
            .then((r) => setStudioSyncState(r.ok ? 'synced' : 'error'))
            .catch(() => setStudioSyncState('error'));
          void nexusFetch('/api/v10/nexusx/traces', {
            method: 'POST',
            body: JSON.stringify(newTrace),
          }).catch(() => {});
          void nexusFetch('/api/v10/nexusx/memory', {
            method: 'POST',
            body: JSON.stringify({
              id: newMemItem.id,
              title: newMemItem.title,
              content: newMemItem.content,
              tags: newMemItem.tags,
              source: newMemItem.source,
            }),
          }).catch(() => {});
        }
      } finally {
        setIsRunning(false);
      }
    },
    [
      isRunning,
      allWorkflows,
      allAgents,
      files,
      baseFiles,
      customFiles,
      overrides,
      selectedPaths,
      allPaths,
      dbSignedIn,
      mediaAttachments,
      autoEvolveEnabled,
      onCreatePlugin,
      onApplyCodeToFile,
      buildHybridInferenceBridge,
      callServerGeminiFree,
      messages,
      onMessagesChange,
    ]
  );

  // Auto-launch task triggered from Sidebar one-click squads or Cmd+K palette
  useEffect(() => {
    if (!pendingTask || consumedTaskIdRef.current === pendingTask.id) return;
    consumedTaskIdRef.current = pendingTask.id;
    setActiveWorkflowId(pendingTask.workflowId);
    setRlDepth(pendingTask.rlIterations);
    setPrompt(pendingTask.prompt);
    setShowSlashPalette(false);
    if (pendingTask.mediaSubTab) {
      setMediaSubTab(pendingTask.mediaSubTab);
    }
    onClearPendingTask?.();
    if (pendingTask.targetComputerTab === 'video' && pendingTask.mediaSubTab === 'image' && !pendingTask.id.startsWith('squad_')) {
      setComputerTab('video');
      setActiveRun({
        id: pendingTask.id,
        workflowId: 'wf_video_factory',
        workflowName: 'AI Obrázky & Vision',
        prompt: pendingTask.prompt,
        engineLabel: 'Zero-Key Studio',
        status: 'completed',
        rlScoreInitial: 84,
        rlScoreFinal: 90,
        steps: [],
        artifacts: [],
        finalAnswer: 'Otevřen generátor AI obrázků a SVG (PNG/WebP/JPEG/SVG) v panelu Media & Video.',
        createdAt: new Date().toISOString(),
      });
      return;
    }
    if (pendingTask.targetComputerTab === 'assembler' && pendingTask.id.startsWith('cmd_asm_')) {
      setComputerTab('assembler');
      setActiveRun({
        id: pendingTask.id,
        workflowId: 'wf_self_improve_assemble',
        workflowName: 'Smart Reprogrammer & Assembler',
        prompt: pendingTask.prompt,
        engineLabel: 'Zero-Key Self-Improve',
        status: 'completed',
        rlScoreInitial: 82,
        rlScoreFinal: 94,
        steps: [],
        artifacts: [],
        finalAnswer: 'Otevřena pracovní plocha Smart Reprogrammer, All-Visions Assembler a verze s 1-klik rollbackem.',
        createdAt: new Date().toISOString(),
      });
      return;
    }
    void executeWorkflowRun(
      pendingTask.prompt,
      pendingTask.workflowId,
      pendingTask.rlIterations,
      pendingTask.targetComputerTab
    );
  }, [pendingTask, onClearPendingTask, executeWorkflowRun]);

  // Self-Improvement, Multi-Evolution Arena, Live Assembler & Rollback handlers
  const handleRunMultiEvolutionAction = async (goal: string, generations: number) => {
    const res = runFrontierMultiEvolution({
      goalPrompt: goal,
      availableAgents: allAgents,
      attachments: mediaAttachments,
      baseFiles: baseFiles ?? files,
      overrides,
      customFiles,
      generations,
    });
    setLastTournament(res);

    setCustomAgents((prev) => [res.bredAgent, ...prev.filter((a) => a.id !== res.bredAgent.id)]);
    setCustomWorkflows((prev) => [res.winningWorkflow, ...prev.filter((w) => w.id !== res.winningWorkflow.id)]);
    setActiveWorkflowId(res.winningWorkflow.id);

    if (res.winningModule.validationIssues === 0) {
      onCreatePlugin?.({
        path: res.winningModule.file.path,
        content: res.winningModule.file.content,
        description: res.winningModule.file.description,
      });
    }

    if (res.healedPaths.length > 0) {
      const healed = regenerateFailingProjectFiles(baseFiles ?? files, overrides, customFiles);
      for (const hp of healed.healedPaths) {
        if (healed.nextOverrides[hp] !== undefined) {
          onApplyCodeToFile(hp, healed.nextOverrides[hp]);
        }
      }
    }

    const geneMemories: MemoryItem[] = res.distilledGenes.map((g) => ({
      id: g.id,
      title: g.title,
      content: g.content,
      tags: g.tags,
      embedding: g.embedding,
      source: 'evolution',
      createdAt: new Date().toISOString(),
    }));
    setMemoryItems((prev) => [...geneMemories, ...prev].slice(0, 40));
    setEvolutions((prev) => [res.evolutionRecord, ...prev].slice(0, 50));

    if (dbSignedIn) {
      await Promise.all([
        nexusFetch('/api/v10/studio/agents', { method: 'POST', body: JSON.stringify(res.bredAgent) }).catch(() => {}),
        nexusFetch('/api/v10/studio/workflows', { method: 'POST', body: JSON.stringify(res.winningWorkflow) }).catch(() => {}),
        nexusFetch('/api/v10/studio/evolutions', { method: 'POST', body: JSON.stringify(res.evolutionRecord) }).catch(() => {}),
        ...geneMemories.map((m) =>
          nexusFetch('/api/v10/nexusx/memory', {
            method: 'POST',
            body: JSON.stringify({
              id: m.id,
              title: m.title,
              content: m.content,
              tags: m.tags,
              source: m.source,
            }),
          }).catch(() => {})
        ),
      ]);
    }
  };

  const handleReprogramAgentAction = async (agentId: string) => {
    const targetAgent = allAgents.find((a) => a.id === agentId);
    if (!targetAgent) return;
    const res = reprogramAgentFromRlCritique({
      agent: targetAgent,
      rlTrace: activeRun?.steps.flatMap((s) => s.rlTrace ?? []) ?? [],
      initialScore: activeRun?.rlScoreInitial || 76,
      finalScore: activeRun?.rlScoreFinal || 86,
      goalPrompt: activeRun?.prompt || prompt || 'All-Visions + RBAC + ZIP',
    });
    setCustomAgents((prev) => [
      res.updatedAgent,
      ...prev.filter((a) => a.id !== res.updatedAgent.id),
    ]);
    setEvolutions((prev) => [res.evolution, ...prev].slice(0, 50));
    if (dbSignedIn) {
      await Promise.all([
        nexusFetch('/api/v10/studio/agents', { method: 'POST', body: JSON.stringify(res.updatedAgent) }).catch(() => {}),
        nexusFetch('/api/v10/studio/evolutions', { method: 'POST', body: JSON.stringify(res.evolution) }).catch(() => {}),
      ]);
    }
  };

  const handleAssembleWorkflowAction = async (goal: string) => {
    const spec = parseMultimodalSpecForAssembler(mediaAttachments, goal);
    const assembled = assembleWorkflowFromGoal(goal, allAgents, spec);
    setCustomWorkflows((prev) => [assembled.workflow, ...prev.filter((w) => w.id !== assembled.workflow.id)]);
    setActiveWorkflowId(assembled.workflow.id);
    setEvolutions((prev) => [assembled.evolution, ...prev].slice(0, 50));
    if (dbSignedIn) {
      await Promise.all([
        nexusFetch('/api/v10/studio/workflows', { method: 'POST', body: JSON.stringify(assembled.workflow) }).catch(() => {}),
        nexusFetch('/api/v10/studio/evolutions', { method: 'POST', body: JSON.stringify(assembled.evolution) }).catch(() => {}),
      ]);
    }
  };

  const handleAssembleModuleAction = async (goal: string) => {
    const res = assembleModuleFromBlueprint({
      goalPrompt: goal,
      attachments: mediaAttachments,
      baseFiles: baseFiles ?? files,
      overrides,
      customFiles,
    });
    if (res.validationIssues === 0) {
      onCreatePlugin?.({
        path: res.file.path,
        content: res.file.content,
        description: res.file.description,
      });
    }
    setEvolutions((prev) => [res.evolution, ...prev].slice(0, 50));
    if (dbSignedIn) {
      await nexusFetch('/api/v10/studio/evolutions', {
        method: 'POST',
        body: JSON.stringify(res.evolution),
      }).catch(() => {});
    }
  };

  const handleRegenerateProjectAction = async () => {
    const healed = regenerateFailingProjectFiles(baseFiles ?? files, overrides, customFiles);
    for (const p of healed.healedPaths) {
      if (healed.nextOverrides[p] !== undefined) {
        onApplyCodeToFile(p, healed.nextOverrides[p]);
      }
    }
    setEvolutions((prev) => [healed.evolution, ...prev].slice(0, 50));
    if (dbSignedIn) {
      await nexusFetch('/api/v10/studio/evolutions', {
        method: 'POST',
        body: JSON.stringify(healed.evolution),
      }).catch(() => {});
    }
  };

  const handleToggleRevertEvolution = async (evolutionId: string, revert: boolean) => {
    const evo = evolutions.find((e) => e.id === evolutionId);
    if (!evo) return;
    const dbOps: Array<Promise<unknown>> = [];
    const restoreFileContent = (filePath: string, oldContent: string | null) => {
      if (typeof oldContent === 'string') {
        onApplyCodeToFile(filePath, oldContent);
      } else {
        const base = (baseFiles ?? files).find((f) => f.path === filePath);
        if (base) {
          onApplyCodeToFile(filePath, base.content);
        }
      }
    };

    if (evo.kind === 'agent_reprogram') {
      const targetState = (revert ? evo.beforeState : evo.afterState) as unknown as SuperAgentDef;
      if (targetState && targetState.id) {
        const normalized: SuperAgentDef = { ...targetState, isBuiltin: false };
        setCustomAgents((prev) => [
          normalized,
          ...prev.filter((a) => a.id !== normalized.id),
        ]);
        if (dbSignedIn) {
          dbOps.push(
            nexusFetch('/api/v10/studio/agents', { method: 'POST', body: JSON.stringify(normalized) }).catch(() => {})
          );
        }
      }
    } else if (evo.kind === 'workflow_assemble') {
      if (revert) {
        setCustomWorkflows((prev) => prev.filter((w) => w.id !== evo.targetId));
        if (activeWorkflowId === evo.targetId) {
          setActiveWorkflowId('wf_autonomous_squad');
        }
        if (dbSignedIn) {
          dbOps.push(
            nexusFetch(`/api/v10/studio/workflows/${encodeURIComponent(evo.targetId)}`, { method: 'DELETE' }).catch(() => {})
          );
        }
      } else {
        const wf = evo.afterState as unknown as WorkflowGraphDef;
        if (wf?.id) {
          setCustomWorkflows((prev) => [wf, ...prev.filter((w) => w.id !== wf.id)]);
          setActiveWorkflowId(wf.id);
          if (dbSignedIn) {
            dbOps.push(
              nexusFetch('/api/v10/studio/workflows', { method: 'POST', body: JSON.stringify(wf) }).catch(() => {})
            );
          }
        }
      }
    } else if (evo.kind === 'auto_regenerate') {
      const prevOverrides = (evo.beforeState?.previousOverrides ?? {}) as Record<string, string | null>;
      if (revert) {
        for (const [p, oldContent] of Object.entries(prevOverrides)) {
          restoreFileContent(p, oldContent);
        }
      } else {
        const afterOverrides = (evo.afterState?.overridesApplied ?? {}) as Record<string, string>;
        const healedPaths = Array.isArray(evo.afterState?.healedPaths) ? (evo.afterState.healedPaths as string[]) : [];
        for (const p of healedPaths) {
          if (typeof afterOverrides[p] === 'string') {
            onApplyCodeToFile(p, afterOverrides[p]);
          }
        }
      }
    } else if (evo.kind === 'module_assemble' || evo.kind === 'vision_to_code') {
      const after = evo.afterState as { path?: string; content?: string; description?: string };
      if (revert) {
        if (after?.path) {
          onDeletePlugin?.(after.path);
        }
      } else if (after?.path && after?.content) {
        onCreatePlugin?.({
          path: after.path,
          content: after.content,
          description: after.description || 'Obnovený modul',
        });
      }
    } else if (evo.kind === 'multi_evolution') {
      const after = evo.afterState as {
        bredAgent?: SuperAgentDef;
        winningWorkflow?: WorkflowGraphDef;
        winningModule?: { path?: string; description?: string; content?: string };
        distilledGeneIds?: string[];
        distilledGenes?: Array<{
          id: string;
          title: string;
          content: string;
          tags: string[];
          embedding: number[];
        }>;
      };
      const prevOverrides = (evo.beforeState?.previousOverrides ?? {}) as Record<string, string | null>;
      if (revert) {
        if (after.bredAgent?.id) {
          const agtId = after.bredAgent.id;
          setCustomAgents((prev) => prev.filter((a) => a.id !== agtId));
          if (dbSignedIn) {
            dbOps.push(
              nexusFetch(`/api/v10/studio/agents/${encodeURIComponent(agtId)}`, { method: 'DELETE' }).catch(() => {})
            );
          }
        }
        if (after.winningWorkflow?.id) {
          const wfId = after.winningWorkflow.id;
          setCustomWorkflows((prev) => prev.filter((w) => w.id !== wfId));
          if (activeWorkflowId === wfId) {
            setActiveWorkflowId('wf_autonomous_squad');
          }
          if (dbSignedIn) {
            dbOps.push(
              nexusFetch(`/api/v10/studio/workflows/${encodeURIComponent(wfId)}`, { method: 'DELETE' }).catch(() => {})
            );
          }
        }
        if (Array.isArray(after.distilledGeneIds) && after.distilledGeneIds.length > 0) {
          const ids = new Set(after.distilledGeneIds);
          setMemoryItems((prev) => prev.filter((m) => !ids.has(m.id)));
          if (dbSignedIn) {
            for (const gid of after.distilledGeneIds) {
              dbOps.push(
                nexusFetch(`/api/v10/nexusx/memory/${encodeURIComponent(gid)}`, { method: 'DELETE' }).catch(() => {})
              );
            }
          }
        }
        if (after.winningModule?.path) {
          onDeletePlugin?.(after.winningModule.path);
        }
        for (const [p, oldContent] of Object.entries(prevOverrides)) {
          restoreFileContent(p, oldContent);
        }
      } else {
        if (after.bredAgent?.id) {
          const bred = after.bredAgent;
          setCustomAgents((prev) => [bred, ...prev.filter((a) => a.id !== bred.id)]);
          if (dbSignedIn) {
            dbOps.push(
              nexusFetch('/api/v10/studio/agents', { method: 'POST', body: JSON.stringify(bred) }).catch(() => {})
            );
          }
        }
        if (after.winningWorkflow?.id) {
          const wf = after.winningWorkflow;
          setCustomWorkflows((prev) => [wf, ...prev.filter((w) => w.id !== wf.id)]);
          setActiveWorkflowId(wf.id);
          if (dbSignedIn) {
            dbOps.push(
              nexusFetch('/api/v10/studio/workflows', { method: 'POST', body: JSON.stringify(wf) }).catch(() => {})
            );
          }
        }
        if (Array.isArray(after.distilledGenes) && after.distilledGenes.length > 0) {
          const restoredMem: MemoryItem[] = after.distilledGenes.map((g) => ({
            id: g.id,
            title: g.title,
            content: g.content,
            tags: g.tags,
            embedding: g.embedding,
            source: 'evolution',
            createdAt: new Date().toISOString(),
          }));
          const restoredIds = new Set(restoredMem.map((m) => m.id));
          setMemoryItems((prev) => [...restoredMem, ...prev.filter((m) => !restoredIds.has(m.id))].slice(0, 40));
          if (dbSignedIn) {
            for (const m of restoredMem) {
              dbOps.push(
                nexusFetch('/api/v10/nexusx/memory', {
                  method: 'POST',
                  body: JSON.stringify({
                    id: m.id,
                    title: m.title,
                    content: m.content,
                    tags: m.tags,
                    source: m.source,
                  }),
                }).catch(() => {})
              );
            }
          }
        }
        if (after.winningModule?.path && after.winningModule?.content) {
          onCreatePlugin?.({
            path: after.winningModule.path,
            content: after.winningModule.content,
            description: after.winningModule.description || 'Obnovený Pareto modul',
          });
        }
      }
    }
    setEvolutions((prev) => prev.map((item) => (item.id === evolutionId ? { ...item, reverted: revert } : item)));
    if (dbSignedIn) {
      dbOps.push(
        nexusFetch(`/api/v10/studio/evolutions/${encodeURIComponent(evolutionId)}/revert`, {
          method: 'PATCH',
          body: JSON.stringify({ reverted: revert }),
        }).catch(() => {})
      );
      await Promise.all(dbOps);
    }
  };

  // Open existing run or reset to New Task welcome from Sidebar
  useEffect(() => {
    if (!selectedRunSignal || consumedRunNonceRef.current === selectedRunSignal.nonce) return;
    consumedRunNonceRef.current = selectedRunSignal.nonce;
    setOverlayView('workspace');
    if (selectedRunSignal.id === null) {
      setActiveRun(null);
      setPrompt('');
      setGroundingLinks([]);
      return;
    }
    const found = runs.find((r) => r.id === selectedRunSignal.id);
    if (found) {
      setActiveRun(found);
      setPrompt(found.prompt);
      setComputerTab(inferComputerTabForWorkflow(found.workflowId || 'wf_autonomous_squad', found.artifacts));
    }
  }, [selectedRunSignal, runs]);

  const handleLaunchSquad = (sq: AutonomousSquadDef) => {
    setPrompt(sq.prompt);
    setActiveWorkflowId(sq.workflowId);
    setRlDepth(sq.rlIterations);
    void executeWorkflowRun(sq.prompt, sq.workflowId, sq.rlIterations, sq.targetComputerTab);
  };

  // CRUD handlers
  const handleSaveAgent = async (agent: SuperAgentDef) => {
    setCustomAgents((prev) => [agent, ...prev.filter((a) => a.id !== agent.id)]);
    if (dbSignedIn) {
      await nexusFetch('/api/v10/studio/agents', { method: 'POST', body: JSON.stringify(agent) });
    }
  };

  const handleDeleteAgent = async (id: string) => {
    setCustomAgents((prev) => prev.filter((a) => a.id !== id));
    if (dbSignedIn) {
      await nexusFetch(`/api/v10/studio/agents/${encodeURIComponent(id)}`, { method: 'DELETE' });
    }
  };

  const handleSaveWorkflow = async (wf: WorkflowGraphDef) => {
    setCustomWorkflows((prev) => [wf, ...prev.filter((w) => w.id !== wf.id)]);
    setActiveWorkflowId(wf.id);
    if (dbSignedIn) {
      await nexusFetch('/api/v10/studio/workflows', { method: 'POST', body: JSON.stringify(wf) });
    }
  };

  const handleDeleteWorkflow = async (id: string) => {
    setCustomWorkflows((prev) => prev.filter((w) => w.id !== id));
    if (activeWorkflowId === id) setActiveWorkflowId('wf_autonomous_squad');
    if (dbSignedIn) {
      await nexusFetch(`/api/v10/studio/workflows/${encodeURIComponent(id)}`, { method: 'DELETE' });
    }
  };

  const handleAddMemory = async (input: {
    title: string;
    content: string;
    tags: string[];
    source?: string;
  }): Promise<{ redactedCount: number; flags: string[] }> => {
    const gTitle = scanAndRedactGuardrails(input.title);
    const gContent = scanAndRedactGuardrails(input.content);
    const item: MemoryItem = {
      id: `mem_${Date.now().toString(36)}`,
      title: gTitle.cleanText.slice(0, 140),
      content: gContent.cleanText,
      tags: input.tags,
      embedding: buildLocalHashEmbedding(`${gTitle.cleanText} ${gContent.cleanText} ${input.tags.join(' ')}`),
      source: input.source || 'manual',
      createdAt: new Date().toISOString(),
    };
    setMemoryItems((prev) => [item, ...prev].slice(0, 40));
    if (dbSignedIn) {
      await nexusFetch('/api/v10/nexusx/memory', {
        method: 'POST',
        body: JSON.stringify({
          id: item.id,
          title: item.title,
          content: item.content,
          tags: item.tags,
          source: item.source,
        }),
      }).catch(() => {});
    }
    return {
      redactedCount: gTitle.redactedCount + gContent.redactedCount,
      flags: Array.from(new Set([...gTitle.flags, ...gContent.flags])),
    };
  };

  const handleDeleteMemory = async (id: string) => {
    setMemoryItems((prev) => prev.filter((m) => m.id !== id));
    if (dbSignedIn) {
      await nexusFetch(`/api/v10/nexusx/memory/${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(() => {});
    }
  };

  const handleDeleteTrace = async (id: string) => {
    setTraces((prev) => prev.filter((t) => t.id !== id));
    if (dbSignedIn) {
      await nexusFetch(`/api/v10/nexusx/traces/${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(() => {});
    }
  };

  const handleApplyArtifact = (art: StudioArtifact) => {
    if (art.kind === 'patch' && art.path) {
      onApplyCodeToFile(art.path, art.content);
      setStatusNotice(`Patch aplikován do ${art.path} (připraveno v ZIP / diffu).`);
    } else if (art.kind === 'plugin' && art.path && onCreatePlugin) {
      onCreatePlugin({
        path: art.path,
        content: art.content,
        description: art.description || 'MCP plugin ze SuperAgent studia',
      });
      setStatusNotice(`Plugin ${art.path} přidán do projektu.`);
    }
    if (activeRun) {
      setActiveRun({
        ...activeRun,
        artifacts: activeRun.artifacts.map((a) => (a.id === art.id ? { ...a, applied: true } : a)),
      });
    }
  };

  const engineSummaryLabel =
    engine === 'gemini_free'
      ? `Gemini Free (${geminiModel})`
      : engine === 'webllm'
        ? `WebGPU (${webllmStatus})`
        : endpointVerified
          ? `Ollama/LiteLLM · ${endpointModel}`
          : 'Zero-Key · Ollama/LiteLLM';

  const renderSquadIcon = (id: AutonomousSquadDef['id']) => {
    if (id === 'osint') return <ShieldCheck className="w-4 h-4 text-slate-700" />;
    if (id === 'video') return <Film className="w-4 h-4 text-slate-700" />;
    if (id === 'mcp') return <Puzzle className="w-4 h-4 text-slate-700" />;
    return <FileCode2 className="w-4 h-4 text-slate-700" />;
  };

  // Shared Hybrid Engine Configuration Panel
  const renderEnginePanel = () => (
    <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1 p-0.5 bg-slate-100 rounded-lg">
          <button
            type="button"
            onClick={() => setEngine('endpoint')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
              engine === 'endpoint' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            Ollama / LiteLLM (bez klíče)
          </button>
          <button
            type="button"
            onClick={() => setEngine('webllm')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
              engine === 'webllm' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            WebGPU WebLLM
          </button>
          <button
            type="button"
            onClick={() => setEngine('gemini_free')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
              engine === 'gemini_free' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            Gemini Free (volitelně)
          </button>
        </div>
        <button
          type="button"
          onClick={() => setShowEngineConfig(false)}
          className="text-xs text-slate-500 hover:text-slate-900"
        >
          Skrýt
        </button>
      </div>

      {engine === 'endpoint' && (
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-slate-500">Předvolby:</span>
            {ZERO_KEY_ENDPOINT_PRESETS.map((pr) => (
              <button
                key={pr.id}
                type="button"
                onClick={() => {
                  setEndpointUrl(pr.url);
                  setEndpointModel(pr.defaultModel);
                  setEndpointVerified(false);
                  setEndpointStatus(null);
                }}
                className={`px-2 py-1 text-[11px] font-mono rounded-md border ${
                  endpointUrl === pr.url
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {pr.label}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
            <input
              type="url"
              aria-label="URL bezklíčového endpointu"
              value={endpointUrl}
              onChange={(e) => {
                setEndpointUrl(e.target.value);
                setEndpointVerified(false);
              }}
              placeholder="http://localhost:11434/v1"
              className="sm:col-span-6 px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-lg"
            />
            {endpointModels.length > 0 ? (
              <select
                value={endpointModel}
                onChange={(e) => setEndpointModel(e.target.value)}
                className="sm:col-span-4 px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-lg bg-white"
              >
                {endpointModels.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            ) : (
              <input
                type="text"
                aria-label="Název modelu"
                value={endpointModel}
                onChange={(e) => setEndpointModel(e.target.value)}
                placeholder="qwen3.5:latest"
                className="sm:col-span-4 px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-lg"
              />
            )}
            <button
              type="button"
              disabled={testingEndpoint}
              onClick={() => void handleTestEndpoint()}
              className="sm:col-span-2 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-blue-700 rounded-lg"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${testingEndpoint ? 'animate-spin' : ''}`} />
              Test
            </button>
          </div>
          {endpointStatus && <div className="text-[11px] text-slate-700">{endpointStatus}</div>}
        </div>
      )}

      {engine === 'webllm' && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={webllmModelId}
              onChange={(e) => setWebllmModelId(e.target.value)}
              className="px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-lg bg-white"
            >
              {WEBLLM_MODELS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={webllmStatus === 'loading'}
              onClick={() => void loadWebLlmEngine().catch(() => {})}
              className="px-3 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:bg-slate-400 rounded-lg"
            >
              {webllmStatus === 'loading'
                ? 'Stahuji model…'
                : webllmStatus === 'ready'
                  ? 'Model připraven'
                  : 'Načíst WebGPU model'}
            </button>
          </div>
          {!webGpuSupported && (
            <div className="text-[11px] text-amber-800 flex items-center gap-1.5">
              <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
              Tento prohlížeč nepodporuje WebGPU — použijte Ollama / LiteLLM endpoint.
            </div>
          )}
          {webllmProgress && <div className="text-[11px] font-mono text-slate-600">{webllmProgress}</div>}
        </div>
      )}

      {engine === 'gemini_free' && (
        <div className="space-y-2">
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
            <select
              aria-label="Bezplatný Gemini model"
              value={geminiModel}
              onChange={(e) => setGeminiModel(e.target.value)}
              className="sm:col-span-6 px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-lg bg-white"
            >
              {FREE_GEMINI_MODELS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
            <select
              aria-label="Hloubka myšlení"
              value={geminiThinking}
              onChange={(e) => setGeminiThinking(e.target.value as typeof geminiThinking)}
              className="sm:col-span-3 px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-lg bg-white"
            >
              <option value="minimal">thinking: minimal</option>
              <option value="low">thinking: low</option>
              <option value="medium">thinking: medium</option>
              <option value="high">thinking: high</option>
            </select>
            <label className="sm:col-span-3 inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={geminiSearch}
                onChange={(e) => setGeminiSearch(e.target.checked)}
                className="rounded border-slate-300"
              />
              Google Search
            </label>
          </div>
          <p className="text-[11px] text-slate-500">
            Používá výhradně bezplatné modely přes serverové API (bez placených klíčů). Pokud serverový klíč není nastaven, studio automaticky přejde na lokální RL-Thinking průběh.
          </p>
        </div>
      )}
    </section>
  );

  const renderComposer = (compact = false) => (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void executeWorkflowRun(prompt, activeWorkflowId, rlDepth);
      }}
      className={`bg-white border border-slate-200 rounded-2xl ${compact ? 'p-3.5' : 'p-4'} space-y-3 shadow-xs`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <select
            aria-label="Výběr workflow"
            value={activeWorkflowId}
            onChange={(e) => setActiveWorkflowId(e.target.value)}
            className="max-w-[220px] px-2.5 py-1.5 text-xs font-medium text-slate-800 bg-slate-50 border border-slate-200 rounded-lg"
          >
            {allWorkflows.map((wf) => (
              <option key={wf.id} value={wf.id}>
                {wf.name}
              </option>
            ))}
          </select>

          <div className="inline-flex items-center gap-0.5 p-0.5 bg-slate-100 rounded-lg text-[11px]">
            {[1, 2, 3].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setRlDepth(d)}
                className={`px-2 py-1 rounded-md font-mono font-medium ${
                  rlDepth === d ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'
                }`}
              >
                RL {d}×
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowEngineConfig((v) => !v)}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg whitespace-nowrap"
        >
          {engine === 'webllm' ? (
            <Cpu className="w-3.5 h-3.5" />
          ) : engine === 'gemini_free' ? (
            <Sparkles className="w-3.5 h-3.5 text-blue-700" />
          ) : (
            <Server className="w-3.5 h-3.5" />
          )}
          {engineSummaryLabel}
        </button>
      </div>

      <textarea
        rows={compact ? 3 : 4}
        aria-label="Zadání úkolu pro Autonomní GenAI Studio"
        value={prompt}
        onChange={(e) => {
          const val = e.target.value;
          setPrompt(val);
          if (val === '/') {
            setShowSlashPalette(true);
          } else if (showSlashPalette && !val.startsWith('/')) {
            setShowSlashPalette(false);
          }
        }}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
            e.preventDefault();
            void executeWorkflowRun(prompt, activeWorkflowId, rlDepth);
          }
        }}
        placeholder="Popište úkol nebo napište / pro příkazy… např. „/image plakát Zero-Key AI“ nebo „/video Shorts 9:16“"
        className="w-full resize-none text-sm text-slate-900 placeholder:text-slate-400 border border-slate-200 rounded-xl p-3 focus:outline-none focus:ring-2 focus:ring-blue-600 leading-relaxed"
      />

      {/* Frontier Slash-Command Helpers Palette */}
      {showSlashPalette && (
        <div
          aria-label="Paleta příkazů pomocníka"
          className="border border-slate-200 bg-slate-50 rounded-xl p-2 grid grid-cols-1 sm:grid-cols-2 gap-1.5"
        >
          {SLASH_HELPERS.map((h) => (
            <button
              key={h.command}
              type="button"
              onClick={() => applySlashHelper(h)}
              className="text-left px-2.5 py-1.5 bg-white hover:bg-blue-50 border border-slate-200 hover:border-blue-300 rounded-lg transition-colors"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-mono font-bold text-blue-700">{h.command}</span>
                <span className="text-[10px] font-medium text-slate-700 truncate">{h.label}</span>
              </div>
              <div className="text-[10px] text-slate-500 truncate">{h.description}</div>
            </button>
          ))}
        </div>
      )}

      {/* Frontier Toolbar: Slash Commands, Prompt Enhancer, Voice, All-Visions Upload */}
      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
        <button
          type="button"
          onClick={() => setShowSlashPalette((v) => !v)}
          className={`inline-flex items-center gap-1 px-2.5 py-1 border rounded-lg font-medium transition-colors ${
            showSlashPalette
              ? 'bg-blue-50 text-blue-700 border-blue-200'
              : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
          }`}
        >
          <Slash className="w-3 h-3" />
          <span>Příkazy</span>
        </button>

        <button
          type="button"
          onClick={() => setPrompt(enhanceStudioPrompt(prompt, selectedPaths, mediaAttachments))}
          className="inline-flex items-center gap-1 px-2.5 py-1 border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 rounded-lg font-medium transition-colors"
        >
          <Wand2 className="w-3 h-3 text-blue-700" />
          <span>Vylepšit</span>
        </button>

        <button
          type="button"
          onClick={handleVoiceDictate}
          className={`inline-flex items-center gap-1 px-2.5 py-1 border rounded-lg font-medium transition-colors ${
            isListeningVoice
              ? 'bg-red-50 text-red-700 border-red-200'
              : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
          }`}
        >
          {isListeningVoice ? <MicOff className="w-3 h-3" /> : <Mic className="w-3 h-3" />}
          <span>{isListeningVoice ? 'Naslouchám…' : 'Hlas'}</span>
        </button>

        <label className="inline-flex items-center gap-1 px-2.5 py-1 border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 rounded-lg font-medium cursor-pointer transition-colors">
          <Paperclip className="w-3 h-3 text-blue-700" />
          <span>Obrázek / PDF / Audio ({mediaAttachments.length}/4)</span>
          <input
            type="file"
            multiple
            accept="image/*,application/pdf,audio/*,.txt,.md,.json,.py,.ts"
            onChange={(e) => void handleAttachMedia(e)}
            className="hidden"
          />
        </label>

        <button
          type="button"
          onClick={() => setShowUnifiedMenu((v) => !v)}
          className={`inline-flex items-center gap-1 px-2.5 py-1 border rounded-lg font-medium transition-colors ${
            showUnifiedMenu
              ? 'bg-slate-900 text-white border-slate-900'
              : 'bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100'
          }`}
        >
          <Puzzle className="w-3 h-3" />
          <span>Univerzální menu</span>
        </button>

        <button
          type="button"
          disabled={isExportingBundle}
          onClick={() => {
            setIsExportingBundle(true);
            void downloadAllOutputsZip({
              activeRun,
              messages,
              runs,
              superPowers: loadSavedSuperPowers(),
            })
              .then((res) =>
                setStatusNotice(
                  `Stažen ZIP balíček ${res.filename} (${res.fileCount} souborů + SHA256SUMS.txt).`
                )
              )
              .finally(() => setIsExportingBundle(false));
          }}
          className="inline-flex items-center gap-1 px-2.5 py-1 border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 rounded-lg font-medium transition-colors disabled:opacity-50"
        >
          <Download className="w-3 h-3" />
          <span>{isExportingBundle ? 'Balím…' : 'Stáhnout vše (.zip)'}</span>
        </button>
      </div>

      {showUnifiedMenu && (
        <UnifiedStudioMenu
          onClose={() => setShowUnifiedMenu(false)}
          onInsertPrompt={(text) => setPrompt(text)}
          onSelectEngineEndpoint={(url, label) => {
            setEndpointUrl(url);
            setEngine('endpoint');
            setStatusNotice(`Přepnuto na konektor: ${label} (${url})`);
          }}
          onOpenAgentsStudio={() => setOverlayView('agents')}
          onOpen3DStudio={() => {
            setMediaSubTab('3d');
            setComputerTab('video');
          }}
          onOpenVideoStudio={() => {
            setMediaSubTab('video');
            setComputerTab('video');
          }}
          onDownloadAllZip={() => {
            setIsExportingBundle(true);
            void downloadAllOutputsZip({
              activeRun,
              messages,
              runs,
              superPowers: loadSavedSuperPowers(),
            })
              .then((res) =>
                setStatusNotice(
                  `Stažen ZIP balíček ${res.filename} (${res.fileCount} souborů + SHA256SUMS.txt).`
                )
              )
              .finally(() => setIsExportingBundle(false));
          }}
        />
      )}

      {/* Multimodal Vision Attachments Preview */}
      {mediaAttachments.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {mediaAttachments.map((att) => (
            <div
              key={att.id}
              className="inline-flex items-center gap-2 px-2 py-1 border border-slate-200 bg-slate-50 rounded-lg"
            >
              {att.previewUrl ? (
                <img
                  src={att.previewUrl}
                  alt={att.name}
                  className="w-7 h-7 object-cover rounded border border-slate-200"
                />
              ) : (
                <FileCode2 className="w-4 h-4 text-slate-500" />
              )}
              <div className="min-w-0 max-w-[140px]">
                <div className="text-[10px] font-medium text-slate-800 truncate">{att.name}</div>
                <div className="text-[9px] font-mono text-slate-500">{formatBytes(att.sizeBytes)}</div>
              </div>
              <button
                type="button"
                aria-label={`Odebrat přílohu ${att.name}`}
                onClick={() => setMediaAttachments((prev) => prev.filter((item) => item.id !== att.id))}
                className="text-slate-400 hover:text-red-700"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Context file attachment */}
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <select
            aria-label="Připojit soubor jako kontext"
            value={pickerPath}
            onChange={(e) => {
              const val = e.target.value;
              if (val && !selectedPaths.includes(val) && selectedPaths.length < 6) {
                setSelectedPaths((prev) => [...prev, val]);
              }
              setPickerPath('');
            }}
            className="min-w-0 max-w-full flex-1 px-2 py-1 text-[11px] font-mono border border-slate-200 rounded-lg bg-slate-50"
          >
            <option value="">+ Přiložit soubor z ZIP ({selectedPaths.length}/6)</option>
            {allPaths.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
          {selectedPaths.length > 0 && (
            <span className="text-[10px] font-mono tabular-nums text-slate-500">
              {formatBytes(contextByteCount)}
            </span>
          )}
        </div>
        {selectedPaths.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {selectedPaths.map((p) => (
              <span
                key={p}
                className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-mono bg-slate-100 text-slate-800 rounded"
              >
                <span className="truncate max-w-[180px]">{p}</span>
                <button
                  type="button"
                  onClick={() => setSelectedPaths((prev) => prev.filter((item) => item !== p))}
                  aria-label={`Odebrat ${p}`}
                >
                  <X className="w-3 h-3 text-slate-500 hover:text-red-700" />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>

      <div className="flex items-center justify-between gap-2 pt-1">
        <span className="text-[11px] font-mono text-slate-500 truncate">
          {activeWorkflow.nodes.length} agentů · {activeWorkflow.name}
        </span>
        <button
          type="submit"
          disabled={isRunning || !prompt.trim()}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-blue-700 disabled:bg-slate-300 rounded-xl transition-colors shrink-0"
        >
          {isRunning ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <ArrowUp className="w-3.5 h-3.5" />}
          {isRunning ? 'Agenti pracují…' : 'Spustit'}
        </button>
      </div>
    </form>
  );

  // Overlay sub-views for full agent roster / DAG editor / Omni multimodal
  if (overlayView !== 'workspace') {
    return (
      <div className="space-y-4 min-w-0">
        <div className="bg-white border border-slate-200 rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setOverlayView('workspace')}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Zpět do Manus Workspace
            </button>
            <span className="text-xs font-semibold text-slate-900 truncate">
              {overlayView === 'agents'
                ? `Katalog SuperAgentů (${allAgents.length})`
                : overlayView === 'graph'
                  ? 'Editor Workflow Grafů (DAG)'
                  : 'Multimodální Omni & SVG Vizuály'}
            </span>
          </div>
          <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-lg text-[11px]">
            <button
              type="button"
              onClick={() => setOverlayView('agents')}
              className={`px-2.5 py-1 rounded-md font-medium ${overlayView === 'agents' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}`}
            >
              SuperAgenti ({allAgents.length})
            </button>
            <button
              type="button"
              onClick={() => setOverlayView('graph')}
              className={`px-2.5 py-1 rounded-md font-medium ${overlayView === 'graph' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}`}
            >
              Workflow Graf
            </button>
            <button
              type="button"
              onClick={() => setOverlayView('omni')}
              className={`px-2.5 py-1 rounded-md font-medium ${overlayView === 'omni' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}`}
            >
              Omni &amp; SVG
            </button>
          </div>
        </div>

        {overlayView === 'agents' && (
          <SuperAgentsPanel
            agents={allAgents}
            dbSignedIn={dbSignedIn}
            onSaveAgent={handleSaveAgent}
            onDeleteAgent={handleDeleteAgent}
            onCreateAsset={onCreatePlugin}
          />
        )}

        {overlayView === 'graph' && (
          <WorkflowGraphPanel
            workflows={allWorkflows}
            agents={allAgents}
            activeWorkflowId={activeWorkflowId}
            dbSignedIn={dbSignedIn}
            onSelectWorkflow={setActiveWorkflowId}
            onSaveWorkflow={handleSaveWorkflow}
            onDeleteWorkflow={handleDeleteWorkflow}
            onRunWorkflow={(wf) => {
              setActiveWorkflowId(wf.id);
              setRlDepth(wf.rlMaxIterations);
              setOverlayView('workspace');
            }}
          />
        )}

        {overlayView === 'omni' && (
          <OmniStudioPanel
            files={files}
            dbSignedIn={dbSignedIn}
            onCreateAsset={onCreatePlugin}
            onSwitchToSuperAgents={() => setOverlayView('workspace')}
          />
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4 min-w-0">
      {showEngineConfig && renderEnginePanel()}

      {statusNotice && (
        <div className="px-3.5 py-2 text-xs rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-900">
          {statusNotice}
        </div>
      )}

      {/* MANUS WELCOME CANVAS (shown cleanly before any task is active) */}
      {!activeRun && !isRunning ? (
        <div className="max-w-3xl mx-auto pt-6 sm:pt-10 pb-8 space-y-6">
          <div className="text-center space-y-2.5 px-2">
            <div className="text-xs text-slate-500 flex items-center justify-center gap-2">
              <span>Autonomní GenAI Studio</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{allAgents.length} agentů</span>
              <span aria-hidden="true">·</span>
              <span>WebGPU / Ollama / LiteLLM / Gemini Free</span>
            </div>
            <h1
              className="text-3xl sm:text-4xl font-semibold tracking-tight text-slate-900 leading-tight"
              style={{ textWrap: 'balance' }}
            >
              Co má tým SuperAgentů dnes vyřešit?
            </h1>
            <p className="text-sm text-slate-600 max-w-xl mx-auto leading-relaxed">
              Přehledné Manus pracovní prostředí s RL-Thinking kontrolou, hybridní pamětí a živým počítačem nad {files.length} soubory projektu.
            </p>
          </div>

          {renderComposer(false)}

          {/* 4 One-Click Autonomous Squads */}
          <div className="space-y-2">
            <div className="text-[11px] font-medium text-slate-500 px-1">
              Autonomní týmy na 1 kliknutí
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              {AUTONOMOUS_SQUADS.map((sq) => (
                <button
                  key={sq.id}
                  type="button"
                  onClick={() => handleLaunchSquad(sq)}
                  className="text-left bg-white hover:bg-slate-50 border border-slate-200 hover:border-blue-300 rounded-xl p-3.5 transition-colors space-y-1.5"
                >
                  {renderSquadIcon(sq.id)}
                  <div className="text-xs font-semibold text-slate-900">{sq.title}</div>
                  <div className="text-[11px] text-slate-500 leading-snug">{sq.subtitle}</div>
                </button>
              ))}
            </div>
          </div>

          {/* Direct Studio Tool Links */}
          <div className="pt-2 border-t border-slate-200 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-xs text-slate-600">
            <button
              type="button"
              onClick={() => setOverlayView('agents')}
              className="inline-flex items-center gap-1.5 hover:text-slate-900"
            >
              <Users className="w-3.5 h-3.5" />
              SuperAgenti ({allAgents.length})
            </button>
            <button
              type="button"
              onClick={() => setOverlayView('graph')}
              className="inline-flex items-center gap-1.5 hover:text-slate-900"
            >
              <GitBranch className="w-3.5 h-3.5" />
              Workflow Graf ({allWorkflows.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setMediaSubTab('image');
                setComputerTab('video');
                setActiveRun({
                  id: `img_workspace_${Date.now()}`,
                  workflowId: 'wf_video_factory',
                  workflowName: 'AI Obrázky & Vision',
                  prompt: prompt || 'Autonomous Ship v10 Zero-Key AI Architecture',
                  engineLabel: engineSummaryLabel,
                  status: 'completed',
                  rlScoreInitial: 84,
                  rlScoreFinal: 90,
                  steps: [],
                  artifacts: [],
                  finalAnswer: 'Otevřen generátor AI obrázků (PNG, WebP, JPEG, SVG) propojený s Video Factory.',
                  createdAt: new Date().toISOString(),
                });
              }}
              className="inline-flex items-center gap-1.5 hover:text-slate-900"
            >
              <ImageIcon className="w-3.5 h-3.5" />
              AI Obrázky (PNG/SVG)
            </button>
            <button
              type="button"
              onClick={() => {
                setMediaSubTab('video');
                setComputerTab('video');
                setActiveRun({
                  id: `vid_workspace_${Date.now()}`,
                  workflowId: 'wf_video_factory',
                  workflowName: 'Video Factory',
                  prompt: 'Autonomous Ship v10 Zero-Key AI Stack',
                  engineLabel: engineSummaryLabel,
                  status: 'completed',
                  rlScoreInitial: 80,
                  rlScoreFinal: 86,
                  steps: [],
                  artifacts: [],
                  finalAnswer: 'Otevřena pracovní plocha Video Factory a exportů v pravém Live Computer panelu.',
                  createdAt: new Date().toISOString(),
                });
              }}
              className="inline-flex items-center gap-1.5 hover:text-slate-900"
            >
              <Film className="w-3.5 h-3.5" />
              Video Factory &amp; Exporty
            </button>
            <button
              type="button"
              onClick={() => {
                setComputerTab('memory');
                setActiveRun({
                  id: `mem_workspace_${Date.now()}`,
                  workflowId: null,
                  workflowName: 'Paměť & Guardrails',
                  prompt: 'Správa hybridní paměti, Guardrails a Run Traceru',
                  engineLabel: engineSummaryLabel,
                  status: 'completed',
                  rlScoreInitial: 85,
                  rlScoreFinal: 85,
                  steps: [],
                  artifacts: [],
                  finalAnswer: 'Otevřena hybridní paměť BM25+Cosine, skener Guardrails a Run Tracer v pravém panelu.',
                  createdAt: new Date().toISOString(),
                });
              }}
              className="inline-flex items-center gap-1.5 hover:text-slate-900"
            >
              <Layers className="w-3.5 h-3.5" />
              Paměť &amp; Guardrails ({memoryItems.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setComputerTab('assembler');
                setActiveRun({
                  id: `asm_workspace_${Date.now()}`,
                  workflowId: 'wf_self_improve_assemble',
                  workflowName: 'Smart Reprogrammer & Assembler',
                  prompt: prompt || 'All-Visions Assembler & Auto-Regenerátor (RL s rollbackem)',
                  engineLabel: engineSummaryLabel,
                  status: 'completed',
                  rlScoreInitial: 84,
                  rlScoreFinal: 94,
                  steps: [],
                  artifacts: [],
                  finalAnswer: 'Otevřen Smart Reprogrammer, All-Visions Assembler a historie evolucí s 1-klik rollbackem.',
                  createdAt: new Date().toISOString(),
                });
              }}
              className="inline-flex items-center gap-1.5 hover:text-slate-900"
            >
              <Wand2 className="w-3.5 h-3.5" />
              Assembler &amp; Reprogram ({evolutions.length})
            </button>
            <button
              type="button"
              onClick={() => setOverlayView('omni')}
              className="inline-flex items-center gap-1.5 hover:text-slate-900"
            >
              <Sparkles className="w-3.5 h-3.5" />
              Omni Multimodální &amp; SVG
            </button>
            <span className="inline-flex items-center gap-1 text-[11px] font-mono text-slate-400">
              <Database className="w-3 h-3" />
              {studioSyncState === 'synced' ? 'PG sync' : 'Lokální'}
            </span>
          </div>
        </div>
      ) : (
        /* MANUS 2-PANE SPLIT WORKSPACE (Unified Chat Left + 5-Tab Live Computer Right) */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* LEFT PANE: Unified Chat, Executive Answer, 6 Follow-up Chips, Composer */}
          <div className="lg:col-span-5 space-y-4 min-w-0">
            <section className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3 min-w-0">
              {/* Task Header & Unboxed Metadata */}
              <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-2.5">
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold text-slate-900 line-clamp-2">
                    {activeRun?.prompt}
                  </div>
                  <div className="text-[11px] font-mono text-slate-500 mt-0.5 flex flex-wrap items-center gap-1.5">
                    <span>{activeRun?.engineLabel}</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">
                      RL {activeRun?.rlScoreInitial ?? 0} →{' '}
                      <strong className={(activeRun?.rlScoreFinal ?? 0) >= 75 ? 'text-emerald-700' : 'text-blue-700'}>
                        {activeRun?.rlScoreFinal ?? 0}/100
                      </strong>
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setActiveRun(null);
                    setPrompt('');
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg shrink-0"
                >
                  <Plus className="w-3 h-3" />
                  Nový
                </button>
              </div>

              {/* Executive Answer Body */}
              <div className="max-h-[380px] overflow-y-auto pr-1">
                {activeRun?.finalAnswer ? (
                  <FormattedMarkdown text={activeRun.finalAnswer} />
                ) : (
                  <div className="py-4 text-xs text-slate-500 flex items-center gap-2">
                    <RefreshCw className="w-3.5 h-3.5 animate-spin text-blue-700" />
                    SuperAgenti zpracovávají kroky a RL-Thinking kritiku…
                  </div>
                )}
              </div>

              {groundingLinks.length > 0 && (
                <div className="pt-2 border-t border-slate-100 space-y-1">
                  <div className="text-[10px] font-semibold text-slate-500">Ověřené zdroje</div>
                  <div className="flex flex-wrap gap-1.5">
                    {groundingLinks.map((lnk) => (
                      <a
                        key={lnk.url}
                        href={lnk.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[11px] text-blue-700 hover:underline truncate max-w-[240px]"
                      >
                        {lnk.title}
                      </a>
                    ))}
                  </div>
                </div>
              )}

              {/* Action row */}
              {activeRun?.finalAnswer && (
                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 text-[11px]">
                  <button
                    type="button"
                    onClick={() => void copyText('final', activeRun.finalAnswer)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg"
                  >
                    {copiedId === 'final' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    {copiedId === 'final' ? 'Zkopírováno' : 'Kopírovat'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSpeakAnswer(activeRun.finalAnswer)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg"
                  >
                    {isSpeakingAnswer ? <VolumeX className="w-3 h-3" /> : <Volume2 className="w-3 h-3" />}
                    {isSpeakingAnswer ? 'Zastavit hlas' : 'Přečíst'}
                  </button>
                  <button
                    type="button"
                    onClick={() => activeRun && downloadRunMarkdown(activeRun)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg"
                  >
                    <Download className="w-3 h-3" />
                    MD
                  </button>
                  <button
                    type="button"
                    onClick={() => activeRun && downloadRunJson(activeRun)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg"
                  >
                    <Download className="w-3 h-3" />
                    JSON
                  </button>
                  <button
                    type="button"
                    disabled={isExportingBundle}
                    onClick={() => {
                      setIsExportingBundle(true);
                      void downloadAllOutputsZip({
                        activeRun,
                        messages,
                        runs,
                        superPowers: loadSavedSuperPowers(),
                      })
                        .then((res) =>
                          setStatusNotice(
                            `Stažen ZIP balíček ${res.filename} (${res.fileCount} souborů + SHA256SUMS.txt).`
                          )
                        )
                        .finally(() => setIsExportingBundle(false));
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-lg disabled:opacity-50"
                  >
                    <Download className="w-3 h-3" />
                    Vše (.zip)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMediaSubTab('image');
                      setComputerTab('video');
                    }}
                    className="text-blue-700 hover:underline whitespace-nowrap"
                  >
                    AI Obrázek
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMediaSubTab('3d');
                      setComputerTab('video');
                    }}
                    className="text-blue-700 hover:underline whitespace-nowrap"
                  >
                    3D Vision
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMediaSubTab('video');
                      setComputerTab('video');
                    }}
                    className="text-blue-700 hover:underline whitespace-nowrap"
                  >
                    Video Export
                  </button>
                  <button
                    type="button"
                    onClick={() => setOverlayView('omni')}
                    className="text-slate-600 hover:underline whitespace-nowrap"
                  >
                    Omni Deep Research
                  </button>
                </div>
              )}

              {activeRun && activeRun.artifacts.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100 text-[10px]">
                  <span className="font-medium text-slate-500">Artefakty:</span>
                  {activeRun.artifacts.map((art) => (
                    <button
                      key={art.id}
                      type="button"
                      onClick={() => downloadArtifactFile(art)}
                      className="inline-flex items-center gap-1 px-2 py-0.5 font-mono bg-slate-100 hover:bg-blue-50 text-slate-800 border border-slate-200 rounded"
                    >
                      <Download className="w-2.5 h-2.5 text-blue-700" />
                      {art.path || art.title || art.id}
                    </button>
                  ))}
                </div>
              )}

              {messages.length > 0 && (
                <details className="pt-2 border-t border-slate-100 text-[11px]">
                  <summary className="cursor-pointer select-none font-medium text-slate-600 hover:text-slate-900">
                    Historie zpráv ({messages.length}) — stažení po zprávě (MD / JSON)
                  </summary>
                  <div className="mt-2 max-h-48 overflow-y-auto space-y-1.5 pr-1">
                    {messages.map((msg, idx) => {
                      const preview = (msg.prompt || msg.answer || msg.error || '(prázdná zpráva)').slice(0, 90);
                      return (
                        <div
                          key={msg.id || `${msg.role}-${idx}`}
                          className="flex items-center justify-between gap-2 px-2 py-1.5 bg-slate-50 border border-slate-200/80 rounded-lg"
                        >
                          <div className="min-w-0 flex-1">
                            <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 mr-1.5">
                              {msg.role === 'user' ? 'Uživatel' : 'AI'}
                            </span>
                            <span className="text-slate-700 truncate inline-block max-w-[200px] sm:max-w-[260px] align-bottom">
                              {preview}
                            </span>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => downloadMessageMarkdown(msg)}
                              className="inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[10px] font-medium text-slate-700 bg-white border border-slate-200 hover:bg-blue-50 hover:text-blue-800 rounded"
                              title="Stáhnout zprávu jako Markdown"
                            >
                              <Download className="w-2.5 h-2.5" />
                              MD
                            </button>
                            <button
                              type="button"
                              onClick={() => downloadMessageJson(msg)}
                              className="inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[10px] font-medium text-slate-700 bg-white border border-slate-200 hover:bg-blue-50 hover:text-blue-800 rounded"
                              title="Stáhnout zprávu jako JSON"
                            >
                              <Download className="w-2.5 h-2.5" />
                              JSON
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </details>
              )}

              {/* 6 Actionable Imperative Follow-up Commands */}
              {activeRun && !isRunning && (
                <div className="pt-2 border-t border-slate-100 space-y-1.5">
                  <div className="text-[10px] font-medium text-slate-500">
                    Další akční příkazy (6 návrhů)
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {generateFollowUpCommands(activeRun.prompt, activeRun.workflowName).map((cmd, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => {
                          if (/shorts|moviepy|video/i.test(cmd) && idx === 0) {
                            setPrompt(cmd);
                            setMediaSubTab('video');
                            setComputerTab('video');
                            return;
                          }
                          setPrompt(cmd);
                          void executeWorkflowRun(cmd, activeWorkflowId, rlDepth);
                        }}
                        className="text-left px-2.5 py-1.5 text-[11px] text-slate-700 bg-slate-50 hover:bg-blue-50 hover:text-blue-900 border border-slate-200 hover:border-blue-200 rounded-lg leading-snug transition-colors"
                      >
                        {cmd}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </section>

            {/* Follow-up Composer */}
            {renderComposer(true)}
          </div>

          {/* RIGHT PANE: Manus Live Computer (Agent Steps, File Diff, Media & Video, Memory, Terminal) */}
          <div className="lg:col-span-7 min-w-0">
            <LiveComputerPane
              activeTab={computerTab}
              onTabChange={setComputerTab}
              activeRun={activeRun}
              isRunning={isRunning}
              files={files}
              baseFiles={baseFiles ?? files}
              customFiles={customFiles}
              overrides={overrides}
              dbSignedIn={dbSignedIn}
              initialVideoTopic={activeRun?.prompt || prompt || 'Autonomous Ship v10 Zero-Key AI Stack'}
              mediaSubTab={mediaSubTab}
              externalReferenceImageUrl={mediaAttachments.find((a) => a.previewUrl)?.previewUrl}
              agentCount={allAgents.length}
              allAgents={allAgents}
              attachments={mediaAttachments}
              autoEvolveEnabled={autoEvolveEnabled}
              onToggleAutoEvolve={setAutoEvolveEnabled}
              evolutions={evolutions}
              lastTournament={lastTournament}
              onRunMultiEvolution={handleRunMultiEvolutionAction}
              onReprogramAgent={handleReprogramAgentAction}
              onAssembleWorkflow={handleAssembleWorkflowAction}
              onAssembleModule={handleAssembleModuleAction}
              onRegenerateProject={handleRegenerateProjectAction}
              onToggleRevertEvolution={handleToggleRevertEvolution}
              memoryItems={memoryItems}
              traces={traces}
              renderMarkdown={(text, compact) => <FormattedMarkdown text={text} compact={compact} />}
              onApplyArtifact={handleApplyArtifact}
              onOpenFileInExplorer={onOpenFileInDiff}
              onCreateAsset={onCreatePlugin}
              onAddMemory={handleAddMemory}
              onDeleteMemory={handleDeleteMemory}
              onDeleteTrace={handleDeleteTrace}
              onOpenStudioOverlay={(view) => setOverlayView(view)}
            />
          </div>
        </div>
      )}
    </div>
  );
}
