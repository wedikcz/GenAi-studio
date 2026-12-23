import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FilePlus2,
  Play,
  Plus,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Wand2,
  Wrench,
  Zap,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { nexusFetch } from '../lib/apiClient';
import {
  polymorphMultiInjectAllAgents,
  type PolymorphBatchReport,
} from '../utils/polymorphInjector';
import type { SuperAgentDef } from '../utils/superAgentEngine';
import {
  BUILTIN_SUPERPOWERS,
  computeSha256Hex,
  loadSavedSuperPowers,
  runSuperPowerDryRun,
  saveCustomSuperPowers,
  validateSuperPowerCode,
  type SuperPowerCategory,
  type SuperPowerDef,
  type SuperPowerDryRunResult,
} from '../utils/superPowerEngine';
import {
  applyRollbackSnapshot,
  autoRepairSuperPowerCode,
  buildUniformInjectionDiff,
  buildZipAssetForSuperPower,
  createInjectionSnapshot,
  loadInjectedSkillMap,
  loadSnapshots,
  QUICK_SYNTH_PROMPTS,
  saveInjectedSkillMap,
  saveSnapshots,
  synthesizeZeroKeySuperPower,
  type InjectionSnapshot,
  type SynthesisResult,
} from '../utils/zeroKeySuperPowerSynthesizer';

interface PolymorphSuperPowerPanelProps {
  agents: SuperAgentDef[];
  dbSignedIn: boolean;
  onCreateAsset?: (asset: { path: string; content: string; description: string }) => void;
}

const DEFAULT_TEMPLATE = `// Custom Adaptive SuperSkill (validated before injection)
export function runAdaptiveSkill(input = { score: 85, bonus: 7 }) {
  const total = Math.min(100, (input.score || 0) + (input.bonus || 0));
  return {
    ok: true,
    total,
    summary: 'Adaptive skill completed safely',
    timestamp: Date.now(),
  };
}`;

const CATEGORIES: Array<{ id: SuperPowerCategory; label: string }> = [
  { id: 'neural-gpu', label: 'WebGPU / Neural' },
  { id: 'mcp-gateway', label: 'MCP / Connectors' },
  { id: 'quantum-agent', label: 'Agent / Pareto' },
  { id: 'vision-cgi', label: '3D Vision / CGI' },
  { id: 'media-codec', label: 'Video / WebCodecs' },
  { id: 'bifrost-sec', label: 'Defense / Audit' },
];

function downloadJson(data: unknown, filename: string) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function PolymorphSuperPowerPanel({
  agents,
  dbSignedIn,
  onCreateAsset,
}: PolymorphSuperPowerPanelProps) {
  const [customPowers, setCustomPowers] = useState<SuperPowerDef[]>(() => loadSavedSuperPowers());
  const [injectedMap, setInjectedMap] = useState<Record<string, string[]>>(() => loadInjectedSkillMap());
  const [snapshots, setSnapshots] = useState<InjectionSnapshot[]>(() => loadSnapshots());
  const [report, setReport] = useState<PolymorphBatchReport | null>(null);

  // Zero-Key GenAI Auto-Synthesizer state
  const [synthPrompt, setSynthPrompt] = useState('');
  const [synthCategory, setSynthCategory] = useState<SuperPowerCategory | 'auto'>('auto');
  const [stagedSynth, setStagedSynth] = useState<SynthesisResult | null>(null);
  const [stagedCode, setStagedCode] = useState('');
  const [stagedDryRun, setStagedDryRun] = useState<SuperPowerDryRunResult | null>(null);
  const [isSynthesizing, setIsSynthesizing] = useState(false);
  const [showDiffPreview, setShowDiffPreview] = useState(true);

  // Manual creator state
  const [showCreator, setShowCreator] = useState(false);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<SuperPowerCategory>('neural-gpu');
  const [description, setDescription] = useState('');
  const [codeTemplate, setCodeTemplate] = useState(DEFAULT_TEMPLATE);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [dryRunResult, setDryRunResult] = useState<SuperPowerDryRunResult | null>(null);
  const [isRunningDryRun, setIsRunningDryRun] = useState(false);
  const [expandedAgentId, setExpandedAgentId] = useState<string | null>(null);

  const allPowers = useMemo(
    () => [...BUILTIN_SUPERPOWERS, ...customPowers],
    [customPowers]
  );

  const liveValidation = useMemo(
    () => validateSuperPowerCode({ codeTemplate }),
    [codeTemplate]
  );

  const stagedValidation = useMemo(
    () => validateSuperPowerCode({ codeTemplate: stagedCode }),
    [stagedCode]
  );

  const stagedPower = useMemo<SuperPowerDef | null>(() => {
    if (!stagedSynth) return null;
    return {
      ...stagedSynth.power,
      codeTemplate: stagedCode,
      sha256: stagedValidation.sha256,
    };
  }, [stagedSynth, stagedCode, stagedValidation.sha256]);

  const stagedDiff = useMemo(() => {
    if (!stagedPower) return null;
    return buildUniformInjectionDiff(agents, stagedPower, injectedMap);
  }, [agents, stagedPower, injectedMap]);

  // Sync custom superpowers from Postgres when signed in
  useEffect(() => {
    if (!dbSignedIn) return;
    let active = true;
    void (async () => {
      try {
        const resp = await nexusFetch('/api/v10/studio/superpowers');
        if (!resp.ok || !active) return;
        const data = (await resp.json()) as { superPowers?: SuperPowerDef[] };
        if (Array.isArray(data.superPowers) && data.superPowers.length > 0 && active) {
          setCustomPowers((prev) => {
            const byId = new Map<string, SuperPowerDef>();
            for (const p of prev) byId.set(p.id, p);
            for (const p of data.superPowers!) {
              if (p && typeof p.id === 'string' && typeof p.codeTemplate === 'string') {
                byId.set(p.id, { ...p, isBuiltin: false });
              }
            }
            const merged = Array.from(byId.values());
            saveCustomSuperPowers(merged);
            return merged;
          });
        }
      } catch {
        // Stay on localStorage silently
      }
    })();
    return () => {
      active = false;
    };
  }, [dbSignedIn]);

  const handleSynthesizeAndTest = async () => {
    const goal = synthPrompt.trim();
    if (!goal || isSynthesizing) return;
    setIsSynthesizing(true);
    setStagedDryRun(null);
    setSyncNotice(null);

    try {
      const result = synthesizeZeroKeySuperPower({
        prompt: goal,
        category: synthCategory,
      });
      setStagedSynth(result);
      setStagedCode(result.power.codeTemplate);
      setShowDiffPreview(true);

      // Automatic Web Worker dry-run right after generation & validation
      const dryRun = await runSuperPowerDryRun(result.power, 2000);
      setStagedDryRun(dryRun);
      setSyncNotice(
        result.repair.repaired
          ? `Zero-key syntéza dokončena, automaticky opraveno (${result.repair.changes.length} změn) a otestováno v Web Workeru (${dryRun.durationMs} ms). Čeká na vaše schválení.`
          : `Zero-key syntéza dokončena, validována a otestována v Web Workeru (${dryRun.durationMs} ms). Zkontrolujte diff a schvalte injekci do všech ${agents.length} agentů.`
      );
    } finally {
      setIsSynthesizing(false);
    }
  };

  const handleOnePassAutoRepair = async () => {
    if (!stagedSynth) return;
    const repair = autoRepairSuperPowerCode(stagedCode, stagedValidation);
    setStagedCode(repair.repairedCode);
    setStagedSynth({
      ...stagedSynth,
      repair,
      finalValidation: validateSuperPowerCode({ codeTemplate: repair.repairedCode }),
    });
    const updatedPower: SuperPowerDef = {
      ...stagedSynth.power,
      codeTemplate: repair.repairedCode,
    };
    const dryRun = await runSuperPowerDryRun(updatedPower, 2000);
    setStagedDryRun(dryRun);
    setSyncNotice(
      repair.repaired
        ? `Auto-repair aplikován (${repair.changes.length} oprav) + nový Web Worker test dokončen.`
        : 'Kód již neobsahuje automaticky opravitelné problémy.'
    );
  };

  const handleApproveAndInjectAll = async () => {
    if (!stagedPower || !stagedValidation.success) {
      setSyncNotice('Schválení blokováno — opravte syntaktické chyby nebo blokované API.');
      return;
    }

    const sha256 = await computeSha256Hex(stagedPower.codeTemplate);
    const finalized: SuperPowerDef = {
      ...stagedPower,
      sha256,
    };

    // Save power to local list + optional Postgres sync
    const nextPowers = [finalized, ...customPowers.filter((p) => p.id !== finalized.id)];
    setCustomPowers(nextPowers);
    saveCustomSuperPowers(nextPowers);

    // Build rollback snapshot and apply uniform injection across all 21 agents
    const { snapshot, nextInjectedMap } = createInjectionSnapshot(agents, finalized, injectedMap);
    setInjectedMap(nextInjectedMap);
    saveInjectedSkillMap(nextInjectedMap);

    const nextSnaps = [snapshot, ...snapshots].slice(0, 20);
    setSnapshots(nextSnaps);
    saveSnapshots(nextSnaps);

    // Also update batch report so the matrix displays live status
    const batch = polymorphMultiInjectAllAgents({
      agents,
      superPowers: [finalized, ...allPowers.filter((p) => p.id !== finalized.id)],
    });
    setReport(batch);

    if (dbSignedIn) {
      try {
        await nexusFetch('/api/v10/studio/superpowers', {
          method: 'POST',
          body: JSON.stringify(finalized),
        });
      } catch {
        // Keep localStorage state
      }
    }

    setStagedSynth(null);
    setStagedDryRun(null);
    setSynthPrompt('');
    setSyncNotice(
      `Schváleno a injektováno: „${finalized.title}“ do ${snapshot.addedCount}/${snapshot.agentCount} SuperAgentů (SHA ${sha256.slice(0, 8)}). Vytvořen rollback bod.`
    );
  };

  const handleRollbackSnapshot = (snap: InjectionSnapshot) => {
    const revertedMap = applyRollbackSnapshot(snap, injectedMap);
    setInjectedMap(revertedMap);
    saveInjectedSkillMap(revertedMap);
    const nextSnaps = snapshots.map((s) => (s.id === snap.id ? { ...s, reverted: true } : s));
    setSnapshots(nextSnaps);
    saveSnapshots(nextSnaps);
    setSyncNotice(
      `Rollback dokončen: „${snap.superPowerTitle}“ odebráno ze všech ${snap.agentCount} SuperAgentů.`
    );
  };

  const handleAddStagedToZip = () => {
    if (!stagedPower || !onCreateAsset) return;
    const asset = buildZipAssetForSuperPower(stagedPower, stagedValidation);
    onCreateAsset(asset);
    setSyncNotice(`Přidáno do ZIP projektu: ${asset.path}`);
  };

  const handleMultiInject = () => {
    const nextReport = polymorphMultiInjectAllAgents({
      agents,
      superPowers: allPowers,
    });
    setReport(nextReport);
    setSyncNotice(
      `Polymorp-Hookcode dokončen: ${nextReport.totalInjected} injekcí napříč ${nextReport.totalAgents} SuperAgenty (hash ${nextReport.reportHash}, blokováno ${nextReport.totalBlocked}, varování ${nextReport.totalWarnings}).`
    );
  };

  const handleDryRun = async (sp?: SuperPowerDef) => {
    const target: SuperPowerDef = sp ?? {
      id: 'sp_preview',
      title: title.trim() || 'Preview SuperSkill',
      category,
      description,
      codeTemplate,
      parameters: [],
      enabled: true,
      author: 'User',
      createdAt: new Date().toISOString(),
    };
    setIsRunningDryRun(true);
    setDryRunResult(null);
    try {
      const res = await runSuperPowerDryRun(target, 2000);
      setDryRunResult(res);
    } finally {
      setIsRunningDryRun(false);
    }
  };

  const handleSaveSuperPower = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !codeTemplate.trim()) return;
    if (!liveValidation.success) {
      setSyncNotice('Nelze uložit — opravte syntaktickou chybu nebo blokované API v bezpečnostním auditu.');
      return;
    }

    const sha256 = await computeSha256Hex(codeTemplate);
    const slug = title
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_|_$/g, '')
      .slice(0, 28);
    const newPower: SuperPowerDef = {
      id: `sp_${slug || 'custom'}_${Date.now().toString(36).slice(-4)}`,
      title: title.trim(),
      category,
      description: description.trim() || 'Vlastní adaptivní SuperSkill',
      codeTemplate,
      parameters: [],
      enabled: true,
      author: dbSignedIn ? 'Workspace User' : 'Local Creator',
      createdAt: new Date().toISOString(),
      isBuiltin: false,
      sha256,
    };

    const next = [newPower, ...customPowers];
    setCustomPowers(next);
    saveCustomSuperPowers(next);
    setTitle('');
    setDescription('');
    setShowCreator(false);

    if (dbSignedIn) {
      try {
        const resp = await nexusFetch('/api/v10/studio/superpowers', {
          method: 'POST',
          body: JSON.stringify(newPower),
        });
        setSyncNotice(
          resp.ok
            ? `SuperPower „${newPower.title}“ uložen lokálně i do PostgreSQL (SHA ${sha256.slice(0, 8)}).`
            : `SuperPower „${newPower.title}“ uložen lokálně (PostgreSQL nedostupné).`
        );
      } catch {
        setSyncNotice(`SuperPower „${newPower.title}“ uložen lokálně.`);
      }
    } else {
      setSyncNotice(`SuperPower „${newPower.title}“ uložen do localStorage (SHA ${sha256.slice(0, 8)}).`);
    }
  };

  const handleTogglePower = (id: string) => {
    setCustomPowers((prev) => {
      const next = prev.map((p) => (p.id === id ? { ...p, enabled: !p.enabled } : p));
      saveCustomSuperPowers(next);
      return next;
    });
  };

  const handleDeletePower = async (id: string) => {
    const next = customPowers.filter((p) => p.id !== id);
    setCustomPowers(next);
    saveCustomSuperPowers(next);
    if (dbSignedIn) {
      try {
        await nexusFetch(`/api/v10/studio/superpowers/${encodeURIComponent(id)}`, { method: 'DELETE' });
      } catch {
        // ignore network error
      }
    }
    setSyncNotice('Vlastní SuperPower odstraněn.');
  };

  return (
    <section className="bg-white border border-slate-200 rounded-2xl p-4 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-0.5 min-w-0">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <Zap className="w-4 h-4 text-blue-700 shrink-0" />
            <span>Polymorp-Hookcoded Multi-Inject &amp; Zero-Key GenAI Synthesizer</span>
          </div>
          <p className="text-[11px] text-slate-600 leading-relaxed">
            Lokálně (bez API klíčů) syntetizuje nové SuperSkills, spustí statický audit + 1× auto-repair + Web Worker dry-run,
            zobrazí before/after diff a po vašem schválení rovnoměrně injektuje dovednost do všech <strong>{agents.length} SuperAgentů</strong> s možností rollbacku.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowCreator((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Ruční editor</span>
          </button>
          <button
            type="button"
            onClick={handleMultiInject}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-blue-700 rounded-lg transition-colors"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Auto-Multi-Inject ({agents.length} agentů)</span>
          </button>
        </div>
      </div>

      {/* Zero-Key GenAI Auto-Synthesizer */}
      <div className="border border-blue-200 bg-blue-50/40 rounded-xl p-3.5 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
            <Wand2 className="w-3.5 h-3.5 text-blue-700" />
            <span>Zero-Key Auto-Syntetizátor SuperPower (1× Auto-Repair → Schválení → Injekce do {agents.length} agentů)</span>
          </div>
          <span className="text-[10px] font-mono text-blue-800">0 API klíčů · 100 % lokálně</span>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={synthPrompt}
            onChange={(e) => setSynthPrompt(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void handleSynthesizeAndTest();
              }
            }}
            placeholder="Popište superschopnost, např. „Rychlý vektorový reranker s kosinovou podobností a top-K limitem“…"
            className="flex-1 px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
          />
          <select
            aria-label="Kategorie syntézy"
            value={synthCategory}
            onChange={(e) => setSynthCategory(e.target.value as SuperPowerCategory | 'auto')}
            className="px-2.5 py-2 text-xs bg-white border border-slate-300 rounded-lg"
          >
            <option value="auto">Auto-detekce</option>
            {CATEGORIES.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={isSynthesizing || !synthPrompt.trim()}
            onClick={() => void handleSynthesizeAndTest()}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:bg-slate-400 rounded-lg shrink-0"
          >
            <Sparkles className="w-3.5 h-3.5" />
            {isSynthesizing ? 'Syntetizuji…' : 'Syntetizovat & otestovat'}
          </button>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {QUICK_SYNTH_PROMPTS.map((q) => (
            <button
              key={q.label}
              type="button"
              onClick={() => setSynthPrompt(q.prompt)}
              className="px-2 py-0.5 text-[10px] bg-white hover:bg-blue-100 text-slate-700 border border-slate-200 rounded-md"
            >
              {q.label}
            </button>
          ))}
        </div>
      </div>

      {/* Staged Approval Card */}
      {stagedSynth && stagedPower && stagedDiff && (
        <div className="border-2 border-blue-600/30 bg-white rounded-xl p-4 space-y-3 shadow-xs">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <div className="text-xs font-bold text-slate-900">
                Připraveno ke schválení: {stagedPower.title}
              </div>
              <div className="text-[10px] font-mono text-slate-500">
                ID: {stagedPower.id} · šablona: {stagedSynth.templateKey} · kategorie: {stagedPower.category} · SHA{' '}
                {stagedValidation.sha256.slice(0, 12)}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono">
              <span
                className={`px-2 py-0.5 rounded border ${
                  stagedValidation.syntaxValid
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-red-50 text-red-700 border-red-200'
                }`}
              >
                SYNTAX: {stagedValidation.syntaxValid ? 'OK' : 'ERR'}
              </span>
              <span
                className={`px-2 py-0.5 rounded border ${
                  stagedValidation.securityStatus === 'safe'
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : stagedValidation.securityStatus === 'warning'
                      ? 'bg-amber-50 text-amber-800 border-amber-200'
                      : 'bg-red-50 text-red-700 border-red-200'
                }`}
              >
                AUDIT: {stagedValidation.securityStatus.toUpperCase()}
              </span>
              {stagedDryRun && (
                <span
                  className={`px-2 py-0.5 rounded border ${
                    stagedDryRun.ok
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : 'bg-red-50 text-red-700 border-red-200'
                  }`}
                >
                  WORKER: {stagedDryRun.ok ? `PASS ${stagedDryRun.durationMs}ms` : 'FAIL'}
                </span>
              )}
              {stagedSynth.repair.repaired && (
                <span className="px-2 py-0.5 rounded border bg-indigo-50 text-indigo-700 border-indigo-200">
                  AUTO-REPAIR: {stagedSynth.repair.changes.length}×
                </span>
              )}
            </div>
          </div>

          {stagedSynth.repair.repaired && (
            <div className="px-3 py-2 rounded-lg bg-indigo-50 border border-indigo-200 text-[11px] text-indigo-900 space-y-0.5">
              <div className="font-semibold flex items-center gap-1">
                <Wrench className="w-3 h-3" />
                Provedené automatické opravy (1 průchod):
              </div>
              {stagedSynth.repair.changes.map((c, idx) => (
                <div key={idx}>• {c}</div>
              ))}
            </div>
          )}

          {stagedValidation.findings.length > 0 && (
            <div className="px-3 py-2 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-900 space-y-0.5">
              <div className="font-semibold">Bezpečnostní auditní log:</div>
              {stagedValidation.findings.map((f, i) => (
                <div key={`${f.rule}-${i}`}>
                  [{f.severity.toUpperCase()}] {f.message} {f.match ? `(${f.match})` : ''}
                </div>
              ))}
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
            <div className="lg:col-span-7 space-y-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-medium text-slate-700">Vygenerovaný kód (lze upravit — validuje se živě)</span>
                <button
                  type="button"
                  onClick={() => void handleOnePassAutoRepair()}
                  className="inline-flex items-center gap-1 text-[10px] font-medium text-indigo-700 hover:underline"
                >
                  <Wrench className="w-3 h-3" />
                  1× Auto-Repair &amp; znovu otestovat
                </button>
              </div>
              <textarea
                rows={10}
                value={stagedCode}
                onChange={(e) => setStagedCode(e.target.value)}
                className="w-full px-3 py-2 text-[11px] font-mono bg-slate-950 text-slate-100 border border-slate-700 rounded-lg leading-relaxed"
              />
            </div>

            <div className="lg:col-span-5 space-y-2">
              <div className="text-[11px] font-medium text-slate-700">Výsledek automatického Web Worker Dry-Run</div>
              {stagedDryRun ? (
                <div
                  className={`border rounded-lg p-2.5 text-[10px] font-mono space-y-1.5 ${
                    stagedDryRun.ok
                      ? 'border-emerald-200 bg-emerald-50/60 text-emerald-950'
                      : 'border-red-200 bg-red-50/60 text-red-950'
                  }`}
                >
                  <div className="font-semibold">
                    {stagedDryRun.ok ? 'PASS' : 'FAIL'} · {stagedDryRun.durationMs} ms
                  </div>
                  {stagedDryRun.error && <div>{stagedDryRun.error}</div>}
                  {stagedDryRun.output !== undefined && (
                    <pre className="bg-slate-950 text-slate-100 rounded p-2 overflow-x-auto max-h-40">
                      {JSON.stringify(stagedDryRun.output, null, 2)}
                    </pre>
                  )}
                </div>
              ) : (
                <div className="text-[11px] text-slate-500 border border-dashed border-slate-200 rounded-lg p-3">
                  Čekám na spuštění testu…
                </div>
              )}
            </div>
          </div>

          {/* Before / After Diff Preview */}
          <div className="border border-slate-200 rounded-lg overflow-hidden">
            <button
              type="button"
              onClick={() => setShowDiffPreview((v) => !v)}
              className="w-full px-3 py-2 bg-slate-50 flex items-center justify-between text-[11px] font-semibold text-slate-800"
            >
              <span>
                Before / After Diff ({stagedDiff.willAddCount} nových injekcí · {stagedDiff.alreadyPresentCount} již aktivních z {agents.length} SuperAgentů)
              </span>
              <span className="font-mono text-[10px] text-blue-700">{showDiffPreview ? 'Skrýt' : 'Zobrazit'}</span>
            </button>
            {showDiffPreview && (
              <div className="max-h-48 overflow-y-auto divide-y divide-slate-100 text-[10px] font-mono workbench-scroll">
                {stagedDiff.items.map((item) => (
                  <div key={item.agentId} className="px-3 py-1.5 flex items-center justify-between gap-2">
                    <span className="truncate font-semibold text-slate-800">{item.agentName}</span>
                    <span className="shrink-0 flex items-center gap-1.5">
                      <span className="text-slate-500">{item.beforeSkills.length}</span>
                      <span className="text-slate-400">→</span>
                      <span className={item.status === 'will_add' ? 'text-emerald-700 font-bold' : 'text-slate-500'}>
                        {item.afterSkills.length} {item.status === 'will_add' ? `(+${stagedPower.id})` : ''}
                      </span>
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  downloadJson(
                    {
                      power: stagedPower,
                      validation: stagedValidation,
                      repair: stagedSynth.repair,
                      dryRun: stagedDryRun,
                      diff: stagedDiff,
                    },
                    `${stagedPower.id}.pack.json`
                  )
                }
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
              >
                <Download className="w-3.5 h-3.5" />
                Export balíčku JSON
              </button>
              {onCreateAsset && (
                <button
                  type="button"
                  onClick={handleAddStagedToZip}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 hover:bg-blue-100 rounded-lg"
                >
                  <FilePlus2 className="w-3.5 h-3.5" />
                  Přidat do ZIP projektu
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setStagedSynth(null);
                  setStagedDryRun(null);
                }}
                className="px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-100 rounded-lg"
              >
                Zahodit
              </button>
              <button
                type="button"
                disabled={!stagedValidation.success}
                onClick={() => void handleApproveAndInjectAll()}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-400 rounded-lg"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                Schválit &amp; injektovat do všech {agents.length} agentů
              </button>
            </div>
          </div>
        </div>
      )}

      {syncNotice && (
        <div className="px-3 py-2 text-[11px] rounded-lg border border-blue-200 bg-blue-50 text-blue-900">
          {syncNotice}
        </div>
      )}

      {/* Rollback History Snapshots */}
      {snapshots.length > 0 && (
        <div className="border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-900">
            Historie schválených injekcí &amp; 1-klik Rollback ({snapshots.length})
          </div>
          <div className="divide-y divide-slate-100 max-h-40 overflow-y-auto workbench-scroll">
            {snapshots.map((snap) => (
              <div key={snap.id} className="px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <div className="min-w-0">
                  <span className="font-semibold text-slate-900">{snap.superPowerTitle}</span>{' '}
                  <span className="font-mono text-[10px] text-slate-500">
                    +{snap.addedCount}/{snap.agentCount} agentů · SHA {snap.sha256.slice(0, 8)}
                    {snap.reverted ? ' · vráceno zpět' : ''}
                  </span>
                </div>
                {!snap.reverted && (
                  <button
                    type="button"
                    onClick={() => handleRollbackSnapshot(snap)}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[10px] font-medium text-red-700 bg-red-50 border border-red-200 hover:bg-red-100 rounded-md"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Rollback
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SuperPower Catalog */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
        {allPowers.map((sp) => {
          const v = validateSuperPowerCode(sp);
          return (
            <div
              key={sp.id}
              className="border border-slate-200 rounded-xl p-3 space-y-2 bg-slate-50/60"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-900 truncate">{sp.title}</div>
                  <div className="text-[10px] font-mono text-slate-500">
                    {sp.category} · SHA {v.sha256.slice(0, 8)}
                  </div>
                </div>
                <span
                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-mono rounded shrink-0 ${
                    !v.success
                      ? 'bg-red-50 text-red-700 border border-red-200'
                      : v.securityStatus === 'warning'
                        ? 'bg-amber-50 text-amber-800 border border-amber-200'
                        : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                  }`}
                >
                  {!v.success ? (
                    <ShieldAlert className="w-3 h-3" />
                  ) : v.securityStatus === 'warning' ? (
                    <AlertTriangle className="w-3 h-3" />
                  ) : (
                    <ShieldCheck className="w-3 h-3" />
                  )}
                  {!v.success ? 'BLOCK' : v.securityStatus === 'warning' ? 'WARN' : 'OK'}
                </span>
              </div>
              <p className="text-[11px] text-slate-600 line-clamp-2">{sp.description}</p>
              <div className="flex flex-wrap items-center justify-between gap-1.5 pt-1 border-t border-slate-200/70">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={isRunningDryRun}
                    onClick={() => void handleDryRun(sp)}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[10px] font-medium text-blue-700 bg-white border border-slate-200 hover:bg-blue-50 rounded-md"
                  >
                    <Play className="w-2.5 h-2.5" />
                    Dry-Run
                  </button>
                  <button
                    type="button"
                    onClick={() => downloadJson(sp, `${sp.id}.superpower.json`)}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[10px] font-medium text-slate-600 bg-white border border-slate-200 hover:bg-slate-100 rounded-md"
                    title="Stáhnout definici JSON"
                  >
                    <Download className="w-2.5 h-2.5" />
                  </button>
                </div>
                {!sp.isBuiltin && (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleTogglePower(sp.id)}
                      className="text-[10px] font-mono text-slate-600 hover:underline"
                    >
                      {sp.enabled ? 'Aktivní' : 'Vypnuto'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeletePower(sp.id)}
                      className="p-1 text-red-700 hover:bg-red-50 rounded"
                      aria-label={`Smazat ${sp.title}`}
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Adaptive SuperPower Manual Creator Form */}
      {showCreator && (
        <form
          onSubmit={(e) => void handleSaveSuperPower(e)}
          className="border border-slate-200 rounded-xl p-4 bg-slate-50 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-bold text-slate-900">
              Ruční editor SuperPower / SuperSkill (TS/JS + live validátor + sandbox)
            </h3>
            <span className="text-[10px] font-mono text-slate-500">
              Uložení: localStorage{dbSignedIn ? ' + PostgreSQL sync' : ''}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <label className="block">
              <span className="text-[11px] text-slate-600">Název</span>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="např. Adaptive Vector Reranker"
                className="mt-0.5 w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
              />
            </label>
            <label className="block">
              <span className="text-[11px] text-slate-600">Kategorie</span>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as SuperPowerCategory)}
                className="mt-0.5 w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
              >
                {CATEGORIES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="block">
            <span className="text-[11px] text-slate-600">Popis</span>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Krátce popište funkci a bezpečný fallback…"
              className="mt-0.5 w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
            />
          </label>

          <label className="block">
            <span className="text-[11px] text-slate-600">Kód modulu (TypeScript / JavaScript)</span>
            <textarea
              rows={8}
              value={codeTemplate}
              onChange={(e) => setCodeTemplate(e.target.value)}
              className="mt-0.5 w-full px-3 py-2 text-[11px] font-mono bg-slate-950 text-slate-100 border border-slate-700 rounded-lg leading-relaxed"
            />
          </label>

          <div className="bg-white border border-slate-200 rounded-lg p-2.5 space-y-1 text-[11px]">
            <div className="flex flex-wrap items-center justify-between gap-2 font-mono">
              <span className={liveValidation.success ? 'text-emerald-700' : 'text-red-700'}>
                {liveValidation.success
                  ? `PASS · exporty: ${liveValidation.exportedNames.join(', ') || 'none'}`
                  : `FAIL · ${liveValidation.error || 'Bezpečnostní blokace'}`}
              </span>
              <span className="text-slate-500">
                {liveValidation.lineCount} řádků · hash {liveValidation.sha256.slice(0, 12)}
              </span>
            </div>
            {liveValidation.findings.map((f, i) => (
              <div
                key={`${f.rule}-${i}`}
                className={f.severity === 'blocked' ? 'text-red-700' : 'text-amber-800'}
              >
                [{f.severity.toUpperCase()}] {f.message} {f.match ? `(${f.match})` : ''}
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              disabled={isRunningDryRun}
              onClick={() => void handleDryRun()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-700 bg-white border border-blue-200 hover:bg-blue-50 rounded-lg"
            >
              <Play className="w-3.5 h-3.5" />
              {isRunningDryRun ? 'Spouštím sandbox…' : 'Dry-Run (Web Worker)'}
            </button>
            <button
              type="submit"
              disabled={!liveValidation.success}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-blue-700 disabled:bg-slate-400 rounded-lg"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              Uložit SuperPower
            </button>
          </div>
        </form>
      )}

      {/* Sandboxed Dry-Run Output */}
      {dryRunResult && (
        <div
          className={`border rounded-xl p-3 space-y-1.5 text-[11px] font-mono ${
            dryRunResult.ok
              ? 'border-emerald-200 bg-emerald-50/70 text-emerald-950'
              : 'border-red-200 bg-red-50/70 text-red-950'
          }`}
        >
          <div className="flex items-center justify-between gap-2 font-semibold">
            <span>
              Sandbox Dry-Run: {dryRunResult.ok ? 'PASS' : 'FAIL'} ({dryRunResult.durationMs} ms)
            </span>
            <button
              type="button"
              onClick={() => setDryRunResult(null)}
              className="text-[10px] underline"
            >
              Skrýt
            </button>
          </div>
          {dryRunResult.error && <div>Chyba: {dryRunResult.error}</div>}
          {dryRunResult.output !== undefined && (
            <pre className="bg-slate-950 text-slate-100 rounded-lg p-2 overflow-x-auto text-[10px]">
              {JSON.stringify(dryRunResult.output, null, 2)}
            </pre>
          )}
          {dryRunResult.logs.length > 0 && (
            <div className="text-[10px] text-slate-700">Logs: {dryRunResult.logs.join(' | ')}</div>
          )}
        </div>
      )}

      {/* Injection Report Matrix */}
      {report && (
        <div className="border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="font-semibold text-slate-900">
              Report multi-injekce ({report.totalAgents} SuperAgentů · {report.totalInjected} nových vazeb · hash{' '}
              <span className="font-mono text-blue-700">{report.reportHash}</span>)
            </div>
            <button
              type="button"
              onClick={() => downloadJson(report, `polymorph-report-${report.reportHash}.json`)}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg"
            >
              <Download className="w-3 h-3" />
              Stáhnout report JSON
            </button>
          </div>
          <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 workbench-scroll">
            {report.results.map((r) => {
              const isOpen = expandedAgentId === r.agentId;
              return (
                <div key={r.agentId} className="px-3.5 py-2 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setExpandedAgentId(isOpen ? null : r.agentId)}
                    className="w-full flex items-center justify-between gap-2 text-left"
                  >
                    <div className="min-w-0 truncate">
                      <span className="font-semibold text-slate-900">{r.agentName}</span>{' '}
                      <span className="font-mono text-slate-500">({r.role})</span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0 font-mono text-[10px]">
                      <span className="text-slate-600">{r.injectedSkills.length} skills</span>
                      <span
                        className={
                          r.validationStatus === 'error'
                            ? 'text-red-700'
                            : r.validationStatus === 'warning'
                              ? 'text-amber-700'
                              : 'text-emerald-700'
                        }
                      >
                        {r.validationStatus.toUpperCase()}
                      </span>
                    </div>
                  </button>
                  {isOpen && (
                    <div className="mt-2 pl-2 border-l-2 border-blue-200 space-y-1 text-[10px] font-mono text-slate-700">
                      {r.entries.map((entry) => (
                        <div key={entry.superPowerId}>
                          [{entry.status.toUpperCase()}] {entry.title} — {entry.message}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
