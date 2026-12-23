import {
  Boxes,
  CheckCircle2,
  Dna,
  Eye,
  GitBranch,
  History,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Sparkles,
  Trophy,
  Wrench,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import type { VisionAttachment } from '../utils/frontierMediaEngine';
import type {
  EvolutionGenome,
  MultiEvolutionTournamentResult,
} from '../utils/multiEvolutionEngine';
import {
  parseMultimodalSpecForAssembler,
  type EvolutionRecord,
} from '../utils/selfImprovementEngine';
import type { SuperAgentDef } from '../utils/superAgentEngine';

interface SelfImproveAssemblerPanelProps {
  agents: SuperAgentDef[];
  attachments: VisionAttachment[];
  initialGoal: string;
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
  onOpenFileInExplorer: (path: string) => void;
}

type ArenaSubTab = 'arena' | 'assembler';

export function SelfImproveAssemblerPanel({
  agents,
  attachments,
  initialGoal,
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
  onOpenFileInExplorer,
}: SelfImproveAssemblerPanelProps) {
  const [subTab, setSubTab] = useState<ArenaSubTab>('arena');
  const [generationsCount, setGenerationsCount] = useState<2 | 3 | 4>(3);
  const [goalInput, setGoalInput] = useState(
    initialGoal || 'Image-to-Code UI modul + zabezpečený FastAPI MCP adapter s RL-Thinking kontrolou'
  );
  const [selectedAgentId, setSelectedAgentId] = useState<string>(agents[0]?.id ?? 'builtin_builder');
  const [selectedGenomeId, setSelectedGenomeId] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const liveSpec = useMemo(
    () => parseMultimodalSpecForAssembler(attachments, goalInput),
    [attachments, goalInput]
  );

  const allVisionsCount = useMemo(
    () => agents.filter((a) => a.skills.includes('all_visions')).length,
    [agents]
  );

  const inspectedGenome: EvolutionGenome | null = useMemo(() => {
    if (!lastTournament) return null;
    if (selectedGenomeId) {
      for (const epoch of lastTournament.epochs) {
        const hit = epoch.candidates.find((c) => c.id === selectedGenomeId);
        if (hit) return hit;
      }
    }
    return lastTournament.winner;
  }, [lastTournament, selectedGenomeId]);

  const runAction = async (key: string, fn: () => Promise<void>, doneMsg: string) => {
    setBusyAction(key);
    setNotice(null);
    try {
      await fn();
      setNotice(doneMsg);
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div className="space-y-4 min-w-0">
      {/* Header & All-Visions Context */}
      <section className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Dna className="w-4 h-4 text-blue-700 shrink-0" />
            <div className="min-w-0">
              <div className="text-xs font-semibold text-slate-900">
                Frontier Multi-Evolution Arena · All-Visions Assembler
              </div>
              <div className="text-[11px] text-slate-600">
                All-Visions aktivní u {allVisionsCount}/{agents.length} SuperAgentů · Pareto RL výběr vítěze se záložním rollbackem
              </div>
            </div>
          </div>

          <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-800 bg-white border border-slate-200 px-2.5 py-1 rounded-lg cursor-pointer shrink-0">
            <input
              type="checkbox"
              checked={autoEvolveEnabled}
              onChange={(e) => onToggleAutoEvolve(e.target.checked)}
              className="rounded border-slate-300"
            />
            Auto-Evoluce RL
          </label>
        </div>

        {/* All-Visions Multimodal Spec Strip (Zero-pill clean inline metadata) */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 pt-1 border-t border-slate-200/80">
          <div className="flex items-center gap-1.5 min-w-0">
            <Eye className="w-3.5 h-3.5 text-blue-700 shrink-0" />
            <span className="font-mono font-semibold text-blue-700 whitespace-nowrap shrink-0">
              {liveSpec.mode}
            </span>
            <span aria-hidden="true">·</span>
            <span className="truncate">{liveSpec.summaryText}</span>
          </div>
          <span className="font-mono tabular-nums text-[11px] text-slate-500 whitespace-nowrap">
            Přílohy: {attachments.length} · Bloky: {liveSpec.detectedComponents.length}
          </span>
        </div>

        {/* Goal / Blueprint Input + Segmented Arena / Single Assembler Switch */}
        <textarea
          aria-label="Zadání pro Multi-Evolution Arénu a Assembler"
          rows={2}
          value={goalInput}
          onChange={(e) => setGoalInput(e.target.value)}
          placeholder="Popište cíl evoluce, Image-to-Code UI, workflow nebo ZIP modul…"
          className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
        />

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div
            role="tablist"
            aria-label="Režim evoluce"
            className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg text-[11px]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'arena'}
              onClick={() => setSubTab('arena')}
              className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap transition-colors ${
                subTab === 'arena' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Multi-Evoluce Aréna
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'assembler'}
              onClick={() => setSubTab('assembler')}
              className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap transition-colors ${
                subTab === 'assembler' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Single Assembler &amp; Reprogram
            </button>
          </div>

          <span className="text-[11px] font-mono text-slate-500 whitespace-nowrap">
            Zero-Key · Auto-Validated
          </span>
        </div>
      </section>

      {/* TAB 1: PARALLEL MULTI-EVOLUTION ARENA & LINEAGE TREE */}
      {subTab === 'arena' && (
        <section className="border border-slate-200 rounded-xl p-3.5 space-y-3.5 bg-white">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-slate-900">
                Paralelní multi-generační turnaj &amp; Rodokmen (Lineage Tree)
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center border border-slate-200 rounded-lg overflow-hidden text-[11px] font-mono tabular-nums">
                {([2, 3, 4] as const).map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setGenerationsCount(g)}
                    className={`px-2 py-1 whitespace-nowrap transition-colors ${
                      generationsCount === g
                        ? 'bg-slate-900 text-white font-semibold'
                        : 'bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {g}G
                  </button>
                ))}
              </div>

              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() =>
                  void runAction(
                    'tournament',
                    async () => {
                      setSelectedGenomeId(null);
                      await onRunMultiEvolution(goalInput, generationsCount);
                    },
                    `Multi-evoluční turnaj (${generationsCount} generací) dokončen: Pareto vítěz nasazen s 1-klik rollbackem a geny uloženy do Hybrid Memory.`
                  )
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-lg whitespace-nowrap shrink-0"
              >
                <Sparkles className="w-3.5 h-3.5" />
                {busyAction === 'tournament'
                  ? 'Evoluce běží…'
                  : `Spustit Multi-Evoluci (${generationsCount}G)`}
              </button>
            </div>
          </div>

          {!lastTournament ? (
            <div className="py-5 px-4 border border-dashed border-slate-200 rounded-xl text-center space-y-1.5">
              <div className="text-xs font-medium text-slate-800">
                Turnaj ještě nebyl spuštěn
              </div>
              <p className="text-[11px] text-slate-500 max-w-md mx-auto leading-relaxed">
                Kliknutím na Spustit Multi-Evoluci vzniknou paralelní mutace napříč {agents.length} SuperAgenty, DAG grafy i ZIP moduly, vybere se validovaný Pareto vítěz a nejlepší geny se uloží do hybridní paměti.
              </p>
            </div>
          ) : (
            <div className="space-y-3.5">
              {/* Winner Summary Bar (Zero-Pill Metadata + Tabular Figures) */}
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <Trophy className="w-4 h-4 text-emerald-700 shrink-0" />
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900 truncate">
                      Pareto vítěz: {lastTournament.bredAgent.name}
                    </div>
                    <div className="text-[11px] text-slate-600 truncate">
                      {lastTournament.generationsCount}G · {lastTournament.totalCandidatesEvaluated} variant · modul {lastTournament.winningModule.file.path} · {lastTournament.distilledGenes.length} geny v paměti
                    </div>
                  </div>
                </div>
                <div className="font-mono tabular-nums text-[11px] font-semibold text-emerald-700 whitespace-nowrap">
                  Pareto {lastTournament.baselineScore} → {lastTournament.finalScore}/100
                </div>
              </div>

              {/* Interactive Generation Lineage Tree Columns */}
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2.5">
                {lastTournament.epochs.map((epoch) => (
                  <div
                    key={epoch.generation}
                    className="border border-slate-200 rounded-lg overflow-hidden bg-white"
                  >
                    <div className="px-2.5 py-1.5 bg-slate-50 border-b border-slate-100 flex items-center justify-between text-[11px]">
                      <span className="font-semibold text-slate-800">
                        Generace {epoch.generation}
                      </span>
                      <span className="font-mono tabular-nums text-slate-600">
                        max {epoch.bestParetoScore} · ø {epoch.avgParetoScore}
                      </span>
                    </div>
                    <div className="divide-y divide-slate-100">
                      {epoch.candidates.map((cand) => {
                        const isInspected = inspectedGenome?.id === cand.id;
                        return (
                          <button
                            key={cand.id}
                            type="button"
                            onClick={() => setSelectedGenomeId(cand.id)}
                            className={`w-full text-left px-2.5 py-2 transition-colors space-y-0.5 ${
                              isInspected
                                ? 'bg-blue-50/70'
                                : cand.selectedWinner
                                  ? 'bg-emerald-50/40 hover:bg-slate-50'
                                  : 'hover:bg-slate-50'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2 text-[11px]">
                              <span
                                className={`truncate ${
                                  cand.selectedWinner
                                    ? 'font-semibold text-slate-900'
                                    : 'font-medium text-slate-700'
                                }`}
                              >
                                {cand.selectedWinner ? '★ ' : ''}
                                {cand.title}
                              </span>
                              <span
                                className={`font-mono tabular-nums shrink-0 ${
                                  cand.isParetoOptimal ? 'font-semibold text-emerald-700' : 'text-slate-500'
                                }`}
                              >
                                {cand.paretoScore}
                              </span>
                            </div>
                            <div className="text-[10px] font-mono tabular-nums text-slate-500 flex items-center justify-between gap-1.5">
                              <span
                                className={`whitespace-nowrap shrink-0 ${
                                  cand.isParetoOptimal ? 'text-emerald-700 font-medium' : ''
                                }`}
                              >
                                {cand.isParetoOptimal
                                  ? 'Pareto'
                                  : cand.strategy === 'crossover'
                                    ? 'Křížení'
                                    : cand.strategy === 'dag_mutation'
                                      ? 'DAG'
                                      : cand.strategy === 'module_variant'
                                        ? 'ZIP'
                                        : 'Geny'}
                              </span>
                              <span className="whitespace-nowrap shrink-0">
                                RL {cand.rlQuality} · S {cand.securityScore} · V {cand.speedEfficiency}
                              </span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>

              {/* Inspected Genome Detail + Distilled Genes */}
              {inspectedGenome && (
                <div className="border-t border-slate-200 pt-3 flex flex-wrap items-start justify-between gap-3 text-[11px]">
                  <div className="space-y-0.5 min-w-0 flex-1">
                    <div className="font-semibold text-slate-900">
                      Detail genomu G{inspectedGenome.generation}: {inspectedGenome.agentName}
                    </div>
                    <div className="text-slate-600">
                      Křížení: {inspectedGenome.parentAgentA} × {inspectedGenome.parentAgentB} · {inspectedGenome.promptDelta}
                    </div>
                    <div className="font-mono text-[10px] text-slate-500">
                      Dovednosti ({inspectedGenome.skills.length}): {inspectedGenome.skills.join(', ')}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenFileInExplorer(lastTournament.winningModule.file.path)}
                    className="px-2.5 py-1 text-[11px] font-medium text-blue-700 border border-blue-200 bg-blue-50 hover:bg-blue-100 rounded-md whitespace-nowrap shrink-0"
                  >
                    Otevřít ZIP modul
                  </button>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* TAB 2: SINGLE ASSEMBLER, AUTO-HEAL & AGENT REPROGRAMMER */}
      {subTab === 'assembler' && (
        <section className="border border-slate-200 rounded-xl p-3.5 space-y-2.5 bg-white">
          <div className="text-xs font-semibold text-slate-900">
            Přímý Assembler, Samoléčba ZIP &amp; Přeprogramování agenta
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() =>
                void runAction(
                  'wf',
                  () => onAssembleWorkflow(goalInput),
                  'Sestaven nový multi-agentní workflow graf a uložen s rollback bodem.'
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-blue-700 disabled:opacity-50 rounded-lg whitespace-nowrap"
            >
              <GitBranch className="w-3.5 h-3.5" />
              Sestavit Workflow Graf
            </button>

            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() =>
                void runAction(
                  'mod',
                  () => onAssembleModule(goalInput),
                  'Nový validovaný modul byl sestaven a přidán do ZIP archivu projektu.'
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-lg whitespace-nowrap"
            >
              <Boxes className="w-3.5 h-3.5" />
              Sestavit ZIP Modul / UI
            </button>

            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() =>
                void runAction(
                  'heal',
                  () => onRegenerateProject(),
                  'Kontrola a samoléčba (Auto-Regenerátor) nad ZIP soubory dokončena.'
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 rounded-lg whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5 text-emerald-700" />
              Samoléčba &amp; Regenerace ZIP
            </button>
          </div>

          <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center gap-2">
            <select
              aria-label="Vybrat SuperAgenta k přeprogramování"
              value={selectedAgentId}
              onChange={(e) => setSelectedAgentId(e.target.value)}
              className="flex-1 min-w-[200px] px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-lg"
            >
              {agents.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} ({a.role}) · {a.skills.length} dovedností · RL {a.rlIterations}×
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() =>
                void runAction(
                  'reprog',
                  () => onReprogramAgent(selectedAgentId),
                  'SuperAgent byl přeprogramován podle RL kritiky a zapsán do historie verzí.'
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 hover:bg-blue-100 rounded-lg whitespace-nowrap"
            >
              <Wrench className="w-3.5 h-3.5" />
              Přeprogramovat agenta
            </button>
          </div>
        </section>
      )}

      {notice && (
        <div className="px-3 py-2 text-xs rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-900 flex items-center gap-1.5">
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* Versioned Evolution & 1-Click Rollback Stack (Always reachable) */}
      <section className="border border-slate-200 rounded-xl overflow-hidden bg-white">
        <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-100 flex items-center justify-between text-xs">
          <span className="font-semibold text-slate-900 inline-flex items-center gap-1.5">
            <History className="w-3.5 h-3.5 text-slate-600" />
            Verzovaná historie evolucí &amp; Rollback ({evolutions.length})
          </span>
          <span className="text-[10px] font-mono text-slate-500">1-klik undo stack</span>
        </div>

        {evolutions.length === 0 ? (
          <div className="p-5 text-center text-xs text-slate-500">
            Zatím nebyly zaznamenány žádné evoluce. Spusťte Multi-Evoluci nebo sestavte modul výše.
          </div>
        ) : (
          <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
            {evolutions.map((evo) => (
              <div key={evo.id} className="p-3 flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    <span className={`font-semibold ${evo.reverted ? 'line-through text-slate-400' : 'text-slate-900'}`}>
                      {evo.title}
                    </span>
                    <span aria-hidden="true" className="text-slate-400">·</span>
                    <span className="text-[11px] font-mono text-slate-500">{evo.kind}</span>
                    <span aria-hidden="true" className="text-slate-400">·</span>
                    <span className="text-[11px] font-mono tabular-nums text-emerald-700">
                      RL {evo.rlScoreBefore} → {evo.rlScoreAfter}/100
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600 leading-relaxed">{evo.summary}</p>
                  <div className="text-[10px] font-mono tabular-nums text-slate-400">
                    {new Date(evo.createdAt).toLocaleString('cs-CZ')} ·{' '}
                    {evo.reverted ? 'Vráceno (rollback)' : evo.validationPassed ? 'Validováno a nasazeno' : 'Varování'}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {(evo.kind === 'module_assemble' || evo.kind === 'vision_to_code') && !evo.reverted && (
                    <button
                      type="button"
                      onClick={() => onOpenFileInExplorer(evo.targetId)}
                      className="px-2 py-1 text-[10px] font-medium text-blue-700 border border-blue-200 bg-blue-50 rounded-md whitespace-nowrap"
                    >
                      Soubor
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void onToggleRevertEvolution(evo.id, !evo.reverted)}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 text-[10px] font-medium rounded-md border whitespace-nowrap ${
                      evo.reverted
                        ? 'text-blue-700 border-blue-200 bg-blue-50 hover:bg-blue-100'
                        : 'text-slate-700 border-slate-200 bg-white hover:bg-slate-100'
                    }`}
                  >
                    {evo.reverted ? <RotateCw className="w-3 h-3" /> : <RotateCcw className="w-3 h-3" />}
                    {evo.reverted ? 'Obnovit' : 'Rollback'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
