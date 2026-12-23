import {
  ArrowRight,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  FileCode2,
  FolderOpen,
  Layers,
  Puzzle,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { useState } from 'react';
import { ARCHITECTURE_SERVICES, PROJECT_ROOT_NAME } from '../data/projectManifest';
import { formatBytes } from '../utils/archive';
import { BUILTIN_WORKFLOWS, type WorkflowGraphDef } from '../utils/superAgentEngine';
import type { ValidationIssue } from '../utils/workbench';

export interface LaunchTaskPayload {
  prompt: string;
  workflowId: string;
  rlIterations: number;
  autoRun: boolean;
}

interface OverviewViewProps {
  stats: {
    fileCount: number;
    totalLines: number;
    totalBytes: number;
    modifiedCount: number;
  };
  customFileCount: number;
  issues: ValidationIssue[];
  isDownloading: boolean;
  hasCustomEnv: boolean;
  workflows?: WorkflowGraphDef[];
  onDownloadZip: () => void;
  onOpenExplorer: (filePath?: string) => void;
  onNavigateTab: (tab: 'architecture' | 'deploy' | 'ai' | 'auth' | 'brain') => void;
  onLaunchTask?: (task: LaunchTaskPayload) => void;
}

const QUICK_START_CMD = 'cd autonomous-ship && make bootstrap && make pull-models && make up && make test';
const QUICK_START_DISPLAY = `cd autonomous-ship && \\
make bootstrap && \\
make pull-models && \\
make up && make test`;

const ADAPTIVE_PRESETS: Array<{
  id: string;
  title: string;
  subtitle: string;
  workflowId: string;
  rlIterations: number;
  prompt: string;
  icon: 'osint' | 'patch' | 'plugin' | 'arch';
}> = [
  {
    id: 'osint',
    title: 'OSINT audit domény',
    subtitle: 'DNS, MX, TLS hlavičky & rizika',
    workflowId: 'wf_osint_audit',
    rlIterations: 2,
    prompt: 'Proveď pasivní OSINT audit domény example.org a vyhodnoť bezpečnostní hlavičky s RL-Thinking revizí.',
    icon: 'osint',
  },
  {
    id: 'patch',
    title: 'Patch souboru do ZIP',
    subtitle: 'Oracle ARM / Compose / Caddyfile',
    workflowId: 'wf_patch_review',
    rlIterations: 2,
    prompt: 'Zkontroluj docker-compose.yml a Caddyfile pro produkční nasazení a navrhni bezpečný patch.',
    icon: 'patch',
  },
  {
    id: 'plugin',
    title: 'Nový MCP plugin',
    subtitle: 'Python plugin + kontrola syntaxe',
    workflowId: 'wf_plugin_forge',
    rlIterations: 3,
    prompt: 'Navrhni nový bezklíčový MCP plugin pro kontrolu DMARC a security.txt záznamů připravený pro mcp-runner.',
    icon: 'plugin',
  },
  {
    id: 'video',
    title: 'Video Factory (Shorts)',
    subtitle: '9:16 Canvas + MoviePy 2.x',
    workflowId: 'wf_video_factory',
    rlIterations: 2,
    prompt: 'Vytvoř 9:16 YouTube Shorts storyboard a MoviePy 2.x skript pro téma Zero-Key AI Agent OS.',
    icon: 'arch',
  },
];

export function OverviewView({
  stats,
  customFileCount,
  issues,
  isDownloading,
  hasCustomEnv,
  workflows,
  onDownloadZip,
  onOpenExplorer,
  onNavigateTab,
  onLaunchTask,
}: OverviewViewProps) {
  const availableWorkflows = workflows && workflows.length > 0 ? workflows : BUILTIN_WORKFLOWS;
  const [prompt, setPrompt] = useState('');
  const [workflowId, setWorkflowId] = useState<string>(availableWorkflows[0]?.id || 'wf_autonomous_squad');
  const [rlIterations, setRlIterations] = useState<number>(2);
  const [copiedCmd, setCopiedCmd] = useState(false);
  const [showPackageDetails, setShowPackageDetails] = useState(false);

  const errorCount = issues.filter((i) => i.severity === 'error').length;
  const warningCount = issues.filter((i) => i.severity === 'warning').length;

  const handleSubmit = (overridePrompt?: string, overrideWorkflowId?: string, overrideRl?: number) => {
    const clean = (overridePrompt ?? prompt).trim();
    if (!clean) return;
    if (onLaunchTask) {
      onLaunchTask({
        prompt: clean,
        workflowId: overrideWorkflowId ?? workflowId,
        rlIterations: overrideRl ?? rlIterations,
        autoRun: true,
      });
    } else {
      onNavigateTab('ai');
    }
  };

  const handleCopyQuickStart = async () => {
    try {
      await navigator.clipboard.writeText(QUICK_START_CMD);
      setCopiedCmd(true);
      window.setTimeout(() => setCopiedCmd(false), 1800);
    } catch {
      // Clipboard API unavailable
    }
  };

  const renderPresetIcon = (kind: 'osint' | 'patch' | 'plugin' | 'arch') => {
    if (kind === 'osint') return <ShieldCheck className="w-4 h-4 text-slate-600" />;
    if (kind === 'patch') return <FileCode2 className="w-4 h-4 text-slate-600" />;
    if (kind === 'plugin') return <Puzzle className="w-4 h-4 text-slate-600" />;
    return <Layers className="w-4 h-4 text-slate-600" />;
  };

  return (
    <div className="space-y-10 pb-8">
      {/* Manus-like Centered Executive Home & Adaptive Chat Composer */}
      <section className="max-w-3xl mx-auto pt-8 sm:pt-14 pb-2 space-y-6">
        <div className="text-center space-y-2.5 px-2">
          <div className="text-xs font-medium tracking-wide text-slate-500">
            Autonomous Ship v10 · Zero-Key SuperAgent Studio
          </div>
          <h1
            className="text-3xl sm:text-4xl font-semibold tracking-tight text-slate-900 leading-tight"
            style={{ textWrap: 'balance' }}
          >
            Co mají SuperAgenti dnes vyřešit?
          </h1>
          <p className="text-sm text-slate-600 max-w-xl mx-auto leading-relaxed">
            Zero-API-Key rozhraní nad {stats.fileCount} soubory projektu: 21 SuperAgentů (vč. 16 NEXUS X rolí), Video Factory, hybridní paměť a lokální WebGPU / Ollama běh.
          </p>
        </div>

        {/* Elevated Manus Command Surface */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSubmit();
          }}
          className="bg-white border border-slate-200/90 rounded-2xl shadow-sm focus-within:border-blue-500/70 focus-within:shadow-md transition-all p-3.5 sm:p-4 space-y-3"
        >
          <label htmlFor="manus-home-prompt" className="sr-only">
            Zadání úkolu pro SuperAgenty
          </label>
          <textarea
            id="manus-home-prompt"
            rows={3}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                e.preventDefault();
                handleSubmit();
              }
            }}
            placeholder="Popište úkol… např. „Proveď OSINT audit example.org“ nebo „Navrhni MCP plugin pro kontrolu DMARC“"
            className="w-full resize-none bg-transparent text-sm sm:text-[15px] text-slate-900 placeholder:text-slate-400 focus:outline-none leading-relaxed"
          />

          <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <label className="sr-only" htmlFor="manus-home-workflow">
                Výběr workflow grafu
              </label>
              <select
                id="manus-home-workflow"
                value={workflowId}
                onChange={(e) => setWorkflowId(e.target.value)}
                className="max-w-[230px] px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                {availableWorkflows.map((wf) => (
                  <option key={wf.id} value={wf.id}>
                    {wf.name}
                  </option>
                ))}
              </select>

              <div
                role="group"
                aria-label="Hloubka RL-Thinking"
                className="inline-flex items-center gap-0.5 p-0.5 bg-slate-100 rounded-lg text-[11px]"
              >
                {[1, 2, 3].map((depth) => (
                  <button
                    key={depth}
                    type="button"
                    onClick={() => setRlIterations(depth)}
                    title={`RL-Thinking iterace: ${depth}`}
                    className={`px-2 py-1 rounded-md font-mono font-medium transition-colors ${
                      rlIterations === depth
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-500 hover:text-slate-900'
                    }`}
                  >
                    RL {depth}×
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <span className="hidden sm:inline text-[11px] text-slate-400">
                ⌘/Ctrl + Enter
              </span>
              <button
                type="submit"
                disabled={!prompt.trim()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-blue-700 disabled:bg-slate-300 rounded-xl transition-colors"
              >
                <span>Spustit</span>
                <ArrowUp className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </form>

        {/* Adaptive Quick-Action Menu */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          {ADAPTIVE_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => {
                setPrompt(preset.prompt);
                setWorkflowId(preset.workflowId);
                setRlIterations(preset.rlIterations);
                handleSubmit(preset.prompt, preset.workflowId, preset.rlIterations);
              }}
              className="group text-left bg-white hover:bg-slate-50 border border-slate-200 hover:border-slate-300 rounded-xl p-3.5 transition-all flex flex-col gap-1.5"
            >
              <div className="flex items-center justify-between">
                {renderPresetIcon(preset.icon)}
                <ArrowRight className="w-3.5 h-3.5 text-slate-300 group-hover:text-blue-700 group-hover:translate-x-0.5 transition-all" />
              </div>
              <div className="text-xs font-semibold text-slate-900">{preset.title}</div>
              <div className="text-[11px] text-slate-500 leading-snug">{preset.subtitle}</div>
            </button>
          ))}
        </div>

        {/* Quiet typographic workspace status & direct links */}
        <div className="pt-2 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-xs text-slate-500">
          <span className="font-mono tabular-nums text-slate-700">
            {stats.fileCount} souborů · {formatBytes(stats.totalBytes)}
          </span>
          <span aria-hidden="true">·</span>
          <span className={errorCount > 0 ? 'text-red-700 font-medium' : warningCount > 0 ? 'text-amber-700' : 'text-emerald-700'}>
            Kontrola: {errorCount} chyb · {warningCount} var.
          </span>
          <span aria-hidden="true">·</span>
          <span>
            0 placených API klíčů
          </span>
          {(stats.modifiedCount > 0 || customFileCount > 0 || hasCustomEnv) && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-blue-700 font-medium">
                {stats.modifiedCount} úprav · {customFileCount} pluginů
              </span>
            </>
          )}
        </div>
      </section>

      {/* Clean Executive Menu Grid */}
      <section className="max-w-4xl mx-auto border-t border-slate-200 pt-6">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <button
            type="button"
            onClick={() => onNavigateTab('ai')}
            className="text-left px-3.5 py-3 rounded-xl bg-white border border-slate-200 hover:border-blue-300 transition-colors"
          >
            <Sparkles className="w-4 h-4 text-blue-700 mb-1.5" />
            <div className="text-xs font-semibold text-slate-900">SuperAgent Studio</div>
            <div className="text-[11px] text-slate-500 mt-0.5">Grafy, agenti &amp; RL</div>
          </button>
          <button
            type="button"
            onClick={() => onOpenExplorer()}
            className="text-left px-3.5 py-3 rounded-xl bg-white border border-slate-200 hover:border-slate-300 transition-colors"
          >
            <FolderOpen className="w-4 h-4 text-slate-700 mb-1.5" />
            <div className="text-xs font-semibold text-slate-900">Soubory &amp; Diff</div>
            <div className="text-[11px] text-slate-500 mt-0.5">IDE editor &amp; PG sync</div>
          </button>
          <button
            type="button"
            onClick={() => onNavigateTab('auth')}
            className="text-left px-3.5 py-3 rounded-xl bg-white border border-slate-200 hover:border-slate-300 transition-colors"
          >
            <ShieldCheck className="w-4 h-4 text-slate-700 mb-1.5" />
            <div className="text-xs font-semibold text-slate-900">Auth &amp; OSINT Lab</div>
            <div className="text-[11px] text-slate-500 mt-0.5">JWT, MCP &amp; RBAC</div>
          </button>
          <button
            type="button"
            onClick={onDownloadZip}
            disabled={isDownloading}
            className="text-left px-3.5 py-3 rounded-xl bg-white border border-slate-200 hover:border-slate-300 transition-colors disabled:opacity-60"
          >
            <Download className="w-4 h-4 text-slate-700 mb-1.5" />
            <div className="text-xs font-semibold text-slate-900">
              {isDownloading ? 'Balím archiv…' : 'Stáhnout .zip'}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">{PROJECT_ROOT_NAME}.zip</div>
          </button>
        </div>
      </section>

      {/* Collapsible Technical Package Overview (keeps Manus home calm & uncluttered) */}
      <section className="max-w-4xl mx-auto">
        <button
          type="button"
          onClick={() => setShowPackageDetails((v) => !v)}
          className="w-full flex items-center justify-between px-4 py-3 bg-white border border-slate-200 rounded-xl text-xs font-medium text-slate-700 hover:text-slate-900 hover:bg-slate-50 transition-colors"
        >
          <span>
            Technický přehled balíčku ({ARCHITECTURE_SERVICES.length} služeb, 4 sítě, rychlé spuštění po rozbalení)
          </span>
          {showPackageDetails ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </button>

        {showPackageDetails && (
          <div className="mt-3 space-y-4">
            <div className="bg-slate-950 text-slate-100 rounded-xl p-3.5 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[11px] text-slate-400 mb-1">Rychlé spuštění po rozbalení ZIP</div>
                <code className="font-mono text-[11px] leading-relaxed whitespace-pre overflow-x-auto block">
                  {QUICK_START_DISPLAY}
                </code>
              </div>
              <button
                type="button"
                onClick={handleCopyQuickStart}
                aria-label="Kopírovat spouštěcí příkaz"
                className="text-slate-300 hover:text-white shrink-0 p-1.5 rounded border border-slate-800"
              >
                {copiedCmd ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              </button>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500">
                      <th className="py-2 px-3 whitespace-nowrap">Služba</th>
                      <th className="py-2 px-3">Role</th>
                      <th className="py-2 px-3 whitespace-nowrap">Porty</th>
                      <th className="py-2 px-3 text-right whitespace-nowrap">Soubor</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {ARCHITECTURE_SERVICES.map((svc) => (
                      <tr key={svc.id} className="hover:bg-slate-50 transition-colors">
                        <td className="py-2 px-3 font-semibold text-slate-900 whitespace-nowrap">{svc.name}</td>
                        <td className="py-2 px-3 text-slate-600 min-w-[180px]">{svc.role}</td>
                        <td className="py-2 px-3 font-mono text-[11px] text-slate-700 whitespace-nowrap">{svc.ports}</td>
                        <td className="py-2 px-3 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => onOpenExplorer(svc.defaultFilePath)}
                            className="font-mono text-[11px] text-blue-700 hover:text-blue-900"
                          >
                            {svc.defaultFilePath.split('/').pop()}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
