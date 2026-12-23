import {
  Activity,
  Brain,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  FileCode2,
  FileDiff,
  FilePlus2,
  Film,
  GitBranch,
  Monitor,
  Sparkles,
  Terminal,
  Users,
} from 'lucide-react';
import { type ReactNode, useMemo, useState } from 'react';
import type { ProjectFile } from '../data/types';
import { getEffectiveContent } from '../utils/archive';
import type { VisionAttachment } from '../utils/frontierMediaEngine';
import {
  buildPatchDiffPreview,
  type ComputerPaneTab,
} from '../utils/manusStudioHelpers';
import { type MemoryItem, type RunTraceRecord } from '../utils/nexusXEngine';
import type { EvolutionRecord } from '../utils/selfImprovementEngine';
import type { MultiEvolutionTournamentResult } from '../utils/multiEvolutionEngine';
import {
  runQuickSyntaxCheck,
  type StudioArtifact,
  type StudioRunRecord,
  type SuperAgentDef,
} from '../utils/superAgentEngine';
import { NexusOpsPanel } from './NexusOpsPanel';
import { SelfImproveAssemblerPanel } from './SelfImproveAssemblerPanel';
import { type MediaStudioSubTab, VisionMediaStudioPanel } from './VisionMediaStudioPanel';

interface LiveComputerPaneProps {
  activeTab: ComputerPaneTab;
  onTabChange: (tab: ComputerPaneTab) => void;
  activeRun: StudioRunRecord | null;
  isRunning: boolean;
  files: ProjectFile[];
  baseFiles: ProjectFile[];
  customFiles: ProjectFile[];
  overrides: Record<string, string>;
  dbSignedIn: boolean;
  initialVideoTopic: string;
  mediaSubTab?: MediaStudioSubTab;
  externalReferenceImageUrl?: string;
  agentCount: number;
  allAgents: SuperAgentDef[];
  attachments: VisionAttachment[];
  autoEvolveEnabled: boolean;
  onToggleAutoEvolve: (enabled: boolean) => void;
  evolutions: EvolutionRecord[];
  lastTournament: MultiEvolutionTournamentResult | null;
  onRunMultiEvolution: (goal: string, generations: number) => Promise<void>;
  onReprogramAgent: (agentId: string) => Promise<void>;
  onAssembleWorkflow: (goal: string) => Promise<void>;
  onAssembleModule: (goal: string) => Promise<void>;
  onRegenerateProject: () => Promise<void>;
  onToggleRevertEvolution: (evolutionId: string, revert: boolean) => Promise<void>;
  memoryItems: MemoryItem[];
  traces: RunTraceRecord[];
  renderMarkdown: (text: string, compact?: boolean) => ReactNode;
  onApplyArtifact: (art: StudioArtifact) => void;
  onOpenFileInExplorer: (path: string) => void;
  onCreateAsset?: (asset: { path: string; content: string; description: string }) => void;
  onAddMemory: (item: {
    title: string;
    content: string;
    tags: string[];
    source?: string;
  }) => Promise<{ redactedCount: number; flags: string[] }>;
  onDeleteMemory: (id: string) => Promise<void>;
  onDeleteTrace: (id: string) => Promise<void>;
  onOpenStudioOverlay: (view: 'agents' | 'graph' | 'omni') => void;
}

export function LiveComputerPane({
  activeTab,
  onTabChange,
  activeRun,
  isRunning,
  files,
  baseFiles,
  customFiles,
  overrides,
  dbSignedIn,
  initialVideoTopic,
  mediaSubTab = 'video',
  externalReferenceImageUrl,
  agentCount,
  allAgents,
  attachments,
  autoEvolveEnabled,
  onToggleAutoEvolve,
  evolutions,
  lastTournament,
  onRunMultiEvolution,
  onReprogramAgent,
  onAssembleWorkflow,
  onAssembleModule,
  onRegenerateProject,
  onToggleRevertEvolution,
  memoryItems,
  traces,
  renderMarkdown,
  onApplyArtifact,
  onOpenFileInExplorer,
  onCreateAsset,
  onAddMemory,
  onDeleteMemory,
  onDeleteTrace,
  onOpenStudioOverlay,
}: LiveComputerPaneProps) {
  const [expandedSteps, setExpandedSteps] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [inspectPath, setInspectPath] = useState<string>('docker-compose.yml');

  const copyText = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId(null), 1500);
    } catch {
      // Clipboard blocked
    }
  };

  const patchArtifacts = useMemo(
    () => (activeRun?.artifacts ?? []).filter((a) => a.kind === 'patch' || a.kind === 'plugin'),
    [activeRun]
  );

  const terminalArtifacts = useMemo(
    () => (activeRun?.artifacts ?? []).filter((a) => a.kind === 'osint' || a.kind === 'runner_card'),
    [activeRun]
  );

  const liveSyntax = useMemo(
    () => runQuickSyntaxCheck(baseFiles, overrides, customFiles),
    [baseFiles, overrides, customFiles]
  );

  const inspectedFile = useMemo(
    () => files.find((f) => f.path === inspectPath) ?? files[0],
    [files, inspectPath]
  );

  const inspectedContent = useMemo(
    () => (inspectedFile ? getEffectiveContent(inspectedFile, overrides) : ''),
    [inspectedFile, overrides]
  );

  const tabs: Array<{ id: ComputerPaneTab; label: string; icon: typeof Activity; badge?: number }> = [
    { id: 'steps', label: 'Agent Steps', icon: Activity, badge: activeRun?.steps.length },
    { id: 'diff', label: 'File Diff', icon: FileDiff, badge: patchArtifacts.length || Object.keys(overrides).length },
    { id: 'video', label: 'Media & Video', icon: Film },
    { id: 'assembler', label: 'Assembler', icon: Sparkles, badge: evolutions.length },
    { id: 'memory', label: 'Memory', icon: Brain, badge: memoryItems.length },
    { id: 'terminal', label: 'Terminal', icon: Terminal, badge: terminalArtifacts.length },
  ];

  return (
    <section
      aria-label="Manus Live Computer"
      className="bg-white border border-slate-200 rounded-2xl overflow-hidden flex flex-col min-w-0"
    >
      {/* Clean Live Computer Header */}
      <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Monitor className="w-4 h-4 text-slate-700 shrink-0" />
          <span className="text-xs font-semibold text-slate-900 whitespace-nowrap">
            Počítač SuperAgentů
          </span>
          <span className="text-[11px] font-mono text-slate-500 truncate">
            {isRunning
              ? '· běží živě'
              : activeRun
                ? `· ${activeRun.workflowName}`
                : `· ${files.length} souborů v ZIP`}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => onOpenStudioOverlay('agents')}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-md whitespace-nowrap"
          >
            <Users className="w-3 h-3" />
            Agenti ({agentCount})
          </button>
          <button
            type="button"
            onClick={() => onOpenStudioOverlay('graph')}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-md whitespace-nowrap"
          >
            <GitBranch className="w-3 h-3" />
            Workflow Graf
          </button>
        </div>
      </div>

      {/* 5 Live Tabs Bar */}
      <div
        role="tablist"
        aria-label="Panely Live Computer"
        className="px-3 py-1.5 border-b border-slate-200 bg-slate-50/40 flex items-center gap-1 overflow-x-auto"
      >
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => onTabChange(tab.id)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium rounded-lg whitespace-nowrap shrink-0 transition-colors ${
                isActive
                  ? 'bg-white text-slate-900 shadow-xs border border-slate-200'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/80'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
              {typeof tab.badge === 'number' && tab.badge > 0 && (
                <span className="font-mono tabular-nums text-[10px] text-slate-400">
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Tab Body */}
      <div className="p-4 space-y-4 min-w-0">
        {/* 1. AGENT STEPS TAB */}
        {activeTab === 'steps' && (
          !activeRun ? (
            <div className="py-10 text-center space-y-2">
              <Activity className="w-5 h-5 text-slate-400 mx-auto" />
              <div className="text-xs font-semibold text-slate-900">
                Připraveno k zobrazení živého průběhu agentů
              </div>
              <p className="text-[11px] text-slate-500 max-w-md mx-auto">
                Spusťte zadání nebo vyberte jeden ze 4 autonomních týmů. Zde se zobrazí kroky každého agenta, myšlenkový postup i RL-Thinking rubrika.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                {activeRun.steps.map((step, i) => {
                  const expanded = Boolean(expandedSteps[step.id] ?? i === activeRun.steps.length - 1);
                  return (
                    <div key={step.id} className="p-3 space-y-2 min-w-0">
                      <button
                        type="button"
                        onClick={() => setExpandedSteps((prev) => ({ ...prev, [step.id]: !expanded }))}
                        className="w-full flex items-center justify-between gap-2 text-left"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          {expanded ? (
                            <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          ) : (
                            <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          )}
                          <span className="text-xs font-semibold text-slate-900 truncate">
                            {i + 1}. {step.agentName}
                          </span>
                          <span className="text-[10px] font-mono text-slate-500 hidden sm:inline">
                            {step.role}
                          </span>
                        </div>
                        <span
                          className={`text-[10px] font-mono tabular-nums shrink-0 ${
                            step.status === 'warning' ? 'text-amber-700' : 'text-emerald-700'
                          }`}
                        >
                          {step.durationMs} ms
                        </span>
                      </button>

                      {expanded && (
                        <div className="pl-5 space-y-2 min-w-0">
                          {step.thoughts.length > 0 && (
                            <div className="text-[11px] text-slate-600 bg-slate-50 border border-slate-200/80 rounded-lg p-2.5 space-y-0.5">
                              {step.thoughts.map((th, idx) => (
                                <div key={idx}>{th}</div>
                              ))}
                            </div>
                          )}
                          {step.rlTrace && step.rlTrace.length > 0 && (
                            <div className="bg-slate-50 border border-slate-200 rounded-lg p-2.5 space-y-1.5">
                              <div className="text-[10px] font-semibold text-slate-700">
                                RL-Thinking průběh (Draft → Critique → Refine)
                              </div>
                              {step.rlTrace.map((tr) => (
                                <div key={tr.iteration} className="text-[11px] flex items-start justify-between gap-2">
                                  <span className="text-slate-700 min-w-0">
                                    <span className="font-mono font-semibold">Iter {tr.iteration}</span> ({tr.phase}): {tr.summary}
                                  </span>
                                  <span className="font-mono tabular-nums text-slate-900 shrink-0">
                                    {tr.score}/100 {tr.delta !== 0 ? `(${tr.delta > 0 ? '+' : ''}${tr.delta})` : ''}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                          {renderMarkdown(step.output, true)}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {activeRun.artifacts.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                  <span className="text-slate-600">
                    Vygenerované artefakty ({activeRun.artifacts.length}):
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {patchArtifacts.length > 0 && (
                      <button
                        type="button"
                        onClick={() => onTabChange('diff')}
                        className="px-2.5 py-1 text-[11px] font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded-md"
                      >
                        Otevřít File Diff ({patchArtifacts.length})
                      </button>
                    )}
                    {terminalArtifacts.length > 0 && (
                      <button
                        type="button"
                        onClick={() => onTabChange('terminal')}
                        className="px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-md"
                      >
                        Otevřít Terminal ({terminalArtifacts.length})
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          )
        )}

        {/* 2. FILE DIFF TAB */}
        {activeTab === 'diff' && (
          <div className="space-y-4">
            {patchArtifacts.length > 0 && (
              <div className="space-y-3">
                <div className="text-xs font-semibold text-slate-900">
                  Navržené patche a MCP pluginy ({patchArtifacts.length})
                </div>
                {patchArtifacts.map((art) => {
                  const targetFile = files.find((f) => f.path === art.path);
                  const currentContent = targetFile ? getEffectiveContent(targetFile, overrides) : '';
                  const diffPreview = buildPatchDiffPreview(currentContent, art.content);

                  return (
                    <div key={art.id} className="border border-slate-200 rounded-xl overflow-hidden">
                      <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-slate-900 truncate">
                            {art.path || art.title}
                          </div>
                          <div className="text-[10px] font-mono tabular-nums text-slate-500">
                            +{diffPreview.added} / -{diffPreview.removed} řádků · {art.kind === 'plugin' ? 'nový plugin' : 'úprava souboru'}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {art.path && (
                            <button
                              type="button"
                              onClick={() => onApplyArtifact(art)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[10px] font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-md"
                            >
                              <FilePlus2 className="w-3 h-3" />
                              {art.applied ? 'Přidáno' : art.kind === 'plugin' ? 'Přidat do ZIP' : 'Aplikovat patch'}
                            </button>
                          )}
                          {art.path && (
                            <button
                              type="button"
                              onClick={() => onOpenFileInExplorer(art.path!)}
                              className="px-2 py-1 text-[10px] font-medium text-slate-700 border border-slate-300 bg-white rounded-md"
                            >
                              Editor
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void copyText(art.id, art.content)}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[10px] text-slate-700 border border-slate-200 bg-white rounded-md"
                          >
                            {copiedId === art.id ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                            Kopírovat
                          </button>
                        </div>
                      </div>
                      <div className="bg-slate-950 text-slate-200 p-2.5 text-[11px] font-mono max-h-60 overflow-auto space-y-0.5">
                        {diffPreview.lines.slice(0, 80).map((ln, idx) => (
                          <div
                            key={idx}
                            className={`whitespace-pre-wrap break-words px-1.5 rounded-xs ${
                              ln.type === 'added'
                                ? 'bg-emerald-950/80 text-emerald-300'
                                : ln.type === 'removed'
                                  ? 'bg-red-950/80 text-red-300'
                                  : 'text-slate-400'
                            }`}
                          >
                            {ln.type === 'added' ? '+ ' : ln.type === 'removed' ? '- ' : '  '}
                            {ln.content}
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Quick Repo File Inspector inside Live Computer */}
            <div className="border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                  <FileCode2 className="w-3.5 h-3.5 text-slate-600" />
                  Rychlý prohlížeč repozitáře ({files.length} souborů)
                </div>
                <div className="flex items-center gap-2 min-w-0">
                  <select
                    aria-label="Vybrat soubor ke kontrole"
                    value={inspectPath}
                    onChange={(e) => setInspectPath(e.target.value)}
                    className="max-w-[240px] px-2 py-1 text-[11px] font-mono bg-white border border-slate-300 rounded-md"
                  >
                    {files.map((f) => (
                      <option key={f.path} value={f.path}>
                        {f.path}
                        {overrides[f.path] ? ' *' : ''}
                      </option>
                    ))}
                  </select>
                  {inspectedFile && (
                    <button
                      type="button"
                      onClick={() => onOpenFileInExplorer(inspectedFile.path)}
                      className="px-2.5 py-1 text-[11px] font-medium text-blue-700 border border-blue-200 bg-blue-50 rounded-md whitespace-nowrap"
                    >
                      Upravit v editoru
                    </button>
                  )}
                </div>
              </div>
              <pre className="p-3 text-[11px] font-mono bg-slate-950 text-slate-200 max-h-64 overflow-auto whitespace-pre">
                {inspectedContent.slice(0, 5000)}
              </pre>
            </div>
          </div>
        )}

        {/* 3. MEDIA & VIDEO STUDIO TAB */}
        {activeTab === 'video' && (
          <VisionMediaStudioPanel
            key={`${mediaSubTab}`}
            dbSignedIn={dbSignedIn}
            embedded
            initialTopic={initialVideoTopic}
            initialSubTab={mediaSubTab}
            externalReferenceImageUrl={externalReferenceImageUrl}
            onCreateAsset={onCreateAsset}
          />
        )}

        {/* 4. ASSEMBLER, SMART REPROGRAMMER & AUTO-REGENERATOR TAB */}
        {activeTab === 'assembler' && (
          <SelfImproveAssemblerPanel
            agents={allAgents}
            attachments={attachments}
            initialGoal={initialVideoTopic}
            autoEvolveEnabled={autoEvolveEnabled}
            onToggleAutoEvolve={onToggleAutoEvolve}
            evolutions={evolutions}
            lastTournament={lastTournament}
            onRunMultiEvolution={onRunMultiEvolution}
            onReprogramAgent={onReprogramAgent}
            onAssembleWorkflow={onAssembleWorkflow}
            onAssembleModule={onAssembleModule}
            onRegenerateProject={onRegenerateProject}
            onToggleRevertEvolution={onToggleRevertEvolution}
            onOpenFileInExplorer={onOpenFileInExplorer}
          />
        )}

        {/* 4. MEMORY & GUARDRAILS & TRACER TAB */}
        {activeTab === 'memory' && (
          <NexusOpsPanel
            dbSignedIn={dbSignedIn}
            embedded
            memoryItems={memoryItems}
            traces={traces}
            onAddMemory={onAddMemory}
            onDeleteMemory={onDeleteMemory}
            onDeleteTrace={onDeleteTrace}
          />
        )}

        {/* 5. TERMINAL & OSINT TAB */}
        {activeTab === 'terminal' && (
          <div className="space-y-3">
            {/* Static Workspace Diagnostics */}
            <div className="border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-100 flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-900">Kontrola syntaxe &amp; balíčku</span>
                <span className="font-mono text-[11px] text-emerald-700">{liveSyntax.summary}</span>
              </div>
              <pre className="p-3 text-[11px] font-mono bg-slate-950 text-slate-200 overflow-x-auto whitespace-pre-wrap">
                {`$ validate-project --files ${files.length}
${liveSyntax.summary}
${overrides && Object.keys(overrides).length > 0 ? `Aktivní úpravy v paměti: ${Object.keys(overrides).join(', ')}` : 'Čistý baseline manifest bez neuložených konfliktů.'}`}
              </pre>
            </div>

            {terminalArtifacts.length === 0 ? (
              <div className="py-6 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-xl">
                Žádné OSINT ani terminálové výstupy v aktuálním běhu. Spusťte tým OSINT &amp; Bezpečnost nebo libovolný úkol obsahující doménu.
              </div>
            ) : (
              terminalArtifacts.map((art) => (
                <div key={art.id} className="border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-900 truncate">
                        {art.title}
                        {art.simulated ? ' · lokální náhled příkazu' : ' · živý serverový výstup'}
                      </div>
                      {art.description && (
                        <div className="text-[10px] text-slate-500">{art.description}</div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => void copyText(art.id, art.content)}
                      className="inline-flex items-center gap-1 px-2 py-1 text-[10px] text-slate-700 border border-slate-200 bg-white hover:bg-slate-100 rounded-md shrink-0"
                    >
                      {copiedId === art.id ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                      Kopírovat
                    </button>
                  </div>
                  <pre className="p-3 text-[11px] font-mono bg-slate-950 text-slate-200 max-h-60 overflow-auto whitespace-pre-wrap break-words">
                    {art.content}
                  </pre>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </section>
  );
}
