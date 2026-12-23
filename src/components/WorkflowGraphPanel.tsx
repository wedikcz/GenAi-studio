import { ArrowRight, Play, Plus, Save, Trash2 } from 'lucide-react';
import { useState } from 'react';
import {
  SUPER_SKILLS,
  type SuperAgentDef,
  type SuperSkillId,
  type WorkflowEdgeDef,
  type WorkflowGraphDef,
  type WorkflowNodeDef,
} from '../utils/superAgentEngine';

interface WorkflowGraphPanelProps {
  workflows: WorkflowGraphDef[];
  agents: SuperAgentDef[];
  activeWorkflowId: string;
  dbSignedIn: boolean;
  onSelectWorkflow: (id: string) => void;
  onSaveWorkflow: (wf: WorkflowGraphDef) => Promise<void>;
  onDeleteWorkflow: (id: string) => Promise<void>;
  onRunWorkflow: (wf: WorkflowGraphDef) => void;
}

export function WorkflowGraphPanel({
  workflows,
  agents,
  activeWorkflowId,
  dbSignedIn,
  onSelectWorkflow,
  onSaveWorkflow,
  onDeleteWorkflow,
  onRunWorkflow,
}: WorkflowGraphPanelProps) {
  const current = workflows.find((w) => w.id === activeWorkflowId) ?? workflows[0];
  const [draft, setDraft] = useState<WorkflowGraphDef>(() => ({ ...current }));
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [newAgentId, setNewAgentId] = useState(agents[0]?.id || 'builtin_builder');

  const syncSelection = (wf: WorkflowGraphDef) => {
    onSelectWorkflow(wf.id);
    setDraft({
      ...wf,
      nodes: wf.nodes.map((n) => ({ ...n, skills: [...n.skills] })),
      edges: wf.edges.map((e) => ({ ...e })),
    });
    setStatusMsg(null);
  };

  const rebuildLinearEdges = (nodes: WorkflowNodeDef[]): WorkflowEdgeDef[] => {
    const out: WorkflowEdgeDef[] = [];
    for (let i = 0; i < nodes.length - 1; i++) {
      out.push({ id: `e-${nodes[i].id}-${nodes[i + 1].id}`, from: nodes[i].id, to: nodes[i + 1].id });
    }
    return out;
  };

  const handleAddNode = () => {
    if (draft.nodes.length >= 10) return;
    const agent = agents.find((a) => a.id === newAgentId) ?? agents[0];
    if (!agent) return;
    const id = `n${Date.now().toString(36).slice(-4)}`;
    const nextNodes: WorkflowNodeDef[] = [
      ...draft.nodes,
      {
        id,
        agentId: agent.id,
        label: `${draft.nodes.length + 1}. ${agent.name}`,
        role: agent.role,
        skills: [...agent.skills],
        x: draft.nodes.length * 220 + 40,
        y: 80,
      },
    ];
    setDraft({ ...draft, nodes: nextNodes, edges: rebuildLinearEdges(nextNodes) });
  };

  const handleRemoveNode = (id: string) => {
    if (draft.nodes.length <= 1) return;
    const nextNodes = draft.nodes.filter((n) => n.id !== id);
    setDraft({ ...draft, nodes: nextNodes, edges: rebuildLinearEdges(nextNodes) });
  };

  const handleMoveNode = (idx: number, dir: -1 | 1) => {
    const targetIdx = idx + dir;
    if (targetIdx < 0 || targetIdx >= draft.nodes.length) return;
    const next = [...draft.nodes];
    const [moved] = next.splice(idx, 1);
    next.splice(targetIdx, 0, moved);
    setDraft({ ...draft, nodes: next, edges: rebuildLinearEdges(next) });
  };

  const handleToggleNodeSkill = (nodeId: string, skillId: SuperSkillId) => {
    setDraft({
      ...draft,
      nodes: draft.nodes.map((n) => {
        if (n.id !== nodeId) return n;
        const skills = n.skills.includes(skillId)
          ? n.skills.filter((s) => s !== skillId)
          : [...n.skills, skillId];
        return { ...n, skills };
      }),
    });
  };

  const handleSaveCopy = async (asNew: boolean) => {
    setSaving(true);
    setStatusMsg(null);
    try {
      const toSave: WorkflowGraphDef = {
        ...draft,
        id: asNew || draft.isPreset ? `wf_${Date.now().toString(36)}` : draft.id,
        name: asNew || draft.isPreset ? `${draft.name.replace(/\s*\(kopie\)$/i, '')}${asNew ? ' (kopie)' : ''}` : draft.name,
        isPreset: false,
      };
      await onSaveWorkflow(toSave);
      setDraft(toSave);
      setStatusMsg(
        dbSignedIn
          ? `Workflow „${toSave.name}“ uloženo do PostgreSQL.`
          : `Workflow „${toSave.name}“ uloženo lokálně (pro cloud sync se přihlaste v Auth Lab).`
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (draft.isPreset) return;
    await onDeleteWorkflow(draft.id);
    const fallback = workflows.find((w) => w.id !== draft.id) ?? workflows[0];
    if (fallback) syncSelection(fallback);
    setStatusMsg('Vlastní workflow bylo odstraněno.');
  };

  return (
    <div className="space-y-4 min-w-0">
      {/* Workflow selector strip */}
      <div className="bg-white border border-slate-200 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
          {workflows.map((wf) => (
            <button
              key={wf.id}
              type="button"
              onClick={() => syncSelection(wf)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                draft.id === wf.id
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {wf.name}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => onRunWorkflow(draft)}
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg whitespace-nowrap"
        >
          <Play className="w-3.5 h-3.5" />
          Spustit workflow
        </button>
      </div>

      {statusMsg && (
        <div className="px-3 py-2 text-xs rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-900">
          {statusMsg}
        </div>
      )}

      {/* Metadata & RL-Thinking controls */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <label className="md:col-span-5 block">
            <span className="text-[11px] font-medium text-slate-600">Název workflow grafu</span>
            <input
              type="text"
              value={draft.name}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              className="mt-1 w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
            />
          </label>
          <label className="md:col-span-5 block">
            <span className="text-[11px] font-medium text-slate-600">Popis</span>
            <input
              type="text"
              value={draft.description}
              onChange={(e) => setDraft({ ...draft, description: e.target.value })}
              className="mt-1 w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
            />
          </label>
          <div className="md:col-span-2 flex flex-col justify-end gap-1">
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.rlEnabled}
                onChange={(e) => setDraft({ ...draft, rlEnabled: e.target.checked })}
                className="rounded border-slate-300"
              />
              RL-Thinking
            </label>
            <select
              aria-label="Max RL iterace"
              value={draft.rlMaxIterations}
              onChange={(e) => setDraft({ ...draft, rlMaxIterations: Number(e.target.value) })}
              className="px-2 py-1 text-xs font-mono border border-slate-300 rounded-lg bg-white"
            >
              <option value={1}>1× (rychlý)</option>
              <option value={2}>2× (standard)</option>
              <option value={3}>3× (deep)</option>
            </select>
          </div>
        </div>

        {/* Visual pipeline nodes */}
        <div className="pt-3 border-t border-slate-100">
          <div className="text-xs font-semibold text-slate-900 mb-2.5">
            Uzel po uzlu ({draft.nodes.length} kroků · {draft.edges.length} hran)
          </div>
          <div className="flex flex-col lg:flex-row lg:flex-wrap items-stretch lg:items-center gap-2.5">
            {draft.nodes.map((node, idx) => (
              <div key={node.id} className="flex items-center gap-2 min-w-0">
                <div className="w-full lg:w-[225px] bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2 min-w-0">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <input
                        type="text"
                        aria-label={`Název uzlu ${idx + 1}`}
                        value={node.label}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            nodes: draft.nodes.map((n) =>
                              n.id === node.id ? { ...n, label: e.target.value } : n
                            ),
                          })
                        }
                        className="w-full bg-transparent text-xs font-semibold text-slate-900 border-b border-transparent focus:border-blue-500 focus:outline-none"
                      />
                      <div className="text-[10px] font-mono text-slate-500 mt-0.5">
                        {node.role} · {node.id}
                      </div>
                    </div>
                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => handleMoveNode(idx, -1)}
                        className="px-1 text-[10px] text-slate-500 hover:text-slate-900 disabled:opacity-30"
                        title="Posunout dříve"
                      >
                        ←
                      </button>
                      <button
                        type="button"
                        disabled={idx === draft.nodes.length - 1}
                        onClick={() => handleMoveNode(idx, 1)}
                        className="px-1 text-[10px] text-slate-500 hover:text-slate-900 disabled:opacity-30"
                        title="Posunout později"
                      >
                        →
                      </button>
                      <button
                        type="button"
                        disabled={draft.nodes.length <= 1}
                        onClick={() => handleRemoveNode(node.id)}
                        className="p-0.5 text-slate-400 hover:text-red-700 disabled:opacity-30"
                        title="Odebrat uzel"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-1 pt-1 border-t border-slate-200/70">
                    {SUPER_SKILLS.map((sk) => (
                      <label
                        key={sk.id}
                        className="inline-flex items-center gap-1 text-[10px] text-slate-700 cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={node.skills.includes(sk.id)}
                          onChange={() => handleToggleNodeSkill(node.id, sk.id)}
                          className="rounded border-slate-300"
                        />
                        {sk.shortLabel}
                      </label>
                    ))}
                  </div>
                </div>
                {idx < draft.nodes.length - 1 && (
                  <ArrowRight className="w-4 h-4 text-slate-400 hidden lg:block shrink-0" />
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Add node + save controls */}
        <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Agent pro nový uzel"
              value={newAgentId}
              onChange={(e) => setNewAgentId(e.target.value)}
              className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
            >
              {agents.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} ({a.role})
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={handleAddNode}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
            >
              <Plus className="w-3.5 h-3.5" />
              Přidat krok
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!draft.isPreset && (
              <button
                type="button"
                onClick={() => void handleDelete()}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-red-700 bg-red-50 border border-red-200 hover:bg-red-100 rounded-lg"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Smazat
              </button>
            )}
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSaveCopy(draft.isPreset ? false : true)}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
            >
              Uložit jako nové
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSaveCopy(false)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:bg-slate-400 rounded-lg"
            >
              <Save className="w-3.5 h-3.5" />
              {saving ? 'Ukládám…' : dbSignedIn ? 'Uložit do PG' : 'Uložit lokálně'}
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
