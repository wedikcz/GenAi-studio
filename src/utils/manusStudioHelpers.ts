import { computeUnifiedDiff, type DiffLine } from './workbench';
import type { StudioArtifact } from './superAgentEngine';

export type ComputerPaneTab = 'steps' | 'diff' | 'video' | 'assembler' | 'memory' | 'terminal';

export type StudioEngineKind = 'endpoint' | 'webllm' | 'gemini_free';

export interface AutonomousSquadDef {
  id: 'osint' | 'video' | 'mcp' | 'patch';
  title: string;
  subtitle: string;
  workflowId: string;
  rlIterations: number;
  targetComputerTab: ComputerPaneTab;
  prompt: string;
}

export const AUTONOMOUS_SQUADS: AutonomousSquadDef[] = [
  {
    id: 'osint',
    title: 'OSINT & Bezpečnost',
    subtitle: 'DNS, MX, DMARC, TLS hlavičky & SSRF audit',
    workflowId: 'wf_osint_audit',
    rlIterations: 2,
    targetComputerTab: 'terminal',
    prompt: 'Proveď pasivní OSINT audit domény example.org, zkontroluj SPF/DMARC/TLS a navrhni prioritní hardening s RL-Thinking revizí.',
  },
  {
    id: 'video',
    title: 'Video Factory Shorts',
    subtitle: '9:16 storyboard, Canvas WebM/MP4 & MoviePy 2.x',
    workflowId: 'wf_video_factory',
    rlIterations: 2,
    targetComputerTab: 'video',
    prompt: 'Vytvoř 9:16 YouTube Shorts storyboard, SRT titulky a MoviePy 2.x skript pro téma Zero-Key Autonomous AI OS.',
  },
  {
    id: 'mcp',
    title: 'MCP Plugin Forge',
    subtitle: 'Nový Python MCP plugin + validace syntaxe',
    workflowId: 'wf_plugin_forge',
    rlIterations: 3,
    targetComputerTab: 'diff',
    prompt: 'Navrhni nový bezklíčový Python MCP plugin pro kontrolu security.txt a TLS certifikátů připravený pro mcp-runner.',
  },
  {
    id: 'patch',
    title: 'Repo Patch & Audit',
    subtitle: 'Revize Docker Compose, Caddyfile & ZIP diff',
    workflowId: 'wf_patch_review',
    rlIterations: 2,
    targetComputerTab: 'diff',
    prompt: 'Zkontroluj docker-compose.yml, Caddyfile a config/bifrost/config.json pro bezpečné produkční nasazení a navrhni patch.',
  },
];

export interface EndpointPreset {
  id: string;
  label: string;
  url: string;
  defaultModel: string;
}

export const ZERO_KEY_ENDPOINT_PRESETS: EndpointPreset[] = [
  { id: 'ollama', label: 'Ollama (:11434)', url: 'http://localhost:11434/v1', defaultModel: 'qwen3.5:latest' },
  { id: 'litellm', label: 'LiteLLM Proxy (:4000)', url: 'http://localhost:4000/v1', defaultModel: 'ollama/qwen2.5:7b' },
  { id: 'lmstudio', label: 'LM Studio (:1234)', url: 'http://localhost:1234/v1', defaultModel: 'local-model' },
  { id: 'vllm', label: 'vLLM (:8000)', url: 'http://localhost:8000/v1', defaultModel: 'Qwen/Qwen2.5-7B-Instruct' },
];

export const FREE_GEMINI_MODELS = [
  { id: 'gemini-helium', label: 'Gemini Helium (Thinking + Search + Tools)' },
  { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen (rychlé uvažování + Tools)' },
  { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash Lite (rychlý úsporný)' },
] as const;

export function inferComputerTabForWorkflow(
  workflowId: string,
  artifacts: StudioArtifact[] = [],
  preferred?: ComputerPaneTab
): ComputerPaneTab {
  if (preferred) return preferred;
  if (workflowId === 'wf_self_improve_assemble') return 'assembler';
  if (workflowId === 'wf_video_factory') return 'video';
  if (artifacts.some((a) => a.kind === 'patch' || a.kind === 'plugin')) return 'diff';
  if (artifacts.some((a) => a.kind === 'osint' || a.kind === 'runner_card')) return 'terminal';
  if (workflowId === 'wf_osint_audit') return 'terminal';
  if (workflowId === 'wf_patch_review' || workflowId === 'wf_plugin_forge') return 'diff';
  return 'steps';
}

export interface PatchDiffSummary {
  lines: DiffLine[];
  added: number;
  removed: number;
}

export function buildPatchDiffPreview(original: string, updated: string): PatchDiffSummary {
  const diff = computeUnifiedDiff(original, updated);
  return {
    lines: diff.lines,
    added: diff.added,
    removed: diff.removed,
  };
}
