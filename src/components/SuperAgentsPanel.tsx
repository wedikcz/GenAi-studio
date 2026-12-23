import { Plus, Save, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { SUPER_SKILLS, type SuperAgentDef, type SuperSkillId } from '../utils/superAgentEngine';
import { PolymorphSuperPowerPanel } from './PolymorphSuperPowerPanel';

interface SuperAgentsPanelProps {
  agents: SuperAgentDef[];
  dbSignedIn: boolean;
  onSaveAgent: (agent: SuperAgentDef) => Promise<void>;
  onDeleteAgent: (id: string) => Promise<void>;
  onCreateAsset?: (asset: { path: string; content: string; description: string }) => void;
}

const EMPTY_AGENT: SuperAgentDef = {
  id: '',
  name: '',
  role: 'specialist',
  description: '',
  systemPrompt: '',
  skills: ['file_patch'],
  rlIterations: 2,
  modelPreference: 'auto',
};

export function SuperAgentsPanel({
  agents,
  dbSignedIn,
  onSaveAgent,
  onDeleteAgent,
  onCreateAsset,
}: SuperAgentsPanelProps) {
  const [editing, setEditing] = useState<SuperAgentDef>(EMPTY_AGENT);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const toggleSkill = (skillId: SuperSkillId) => {
    setEditing((prev) => ({
      ...prev,
      skills: prev.skills.includes(skillId)
        ? prev.skills.filter((s) => s !== skillId)
        : [...prev.skills, skillId],
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing.name.trim() || !editing.systemPrompt.trim()) return;
    setSaving(true);
    setFeedback(null);
    try {
      const toSave: SuperAgentDef = {
        ...editing,
        id: editing.id && !editing.isBuiltin ? editing.id : `agt_${Date.now().toString(36)}`,
        name: editing.name.trim(),
        role: editing.role.trim() || 'specialist',
        description: editing.description.trim(),
        systemPrompt: editing.systemPrompt.trim(),
        isBuiltin: false,
      };
      await onSaveAgent(toSave);
      setEditing(EMPTY_AGENT);
      setFeedback(
        dbSignedIn
          ? `SuperAgent „${toSave.name}“ uložen do PostgreSQL.`
          : `SuperAgent „${toSave.name}“ uložen lokálně.`
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5 min-w-0">
      <PolymorphSuperPowerPanel agents={agents} dbSignedIn={dbSignedIn} onCreateAsset={onCreateAsset} />

      {/* 8 Superskills catalog */}
      <section className="space-y-2.5">
        <h2 className="text-sm font-semibold text-slate-900">
          Dostupné Superskills (8 autonomních schopností · All-Visions)
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {SUPER_SKILLS.map((sk) => (
            <div key={sk.id} className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-1">
              <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-slate-500">
                <span>{sk.id}</span>
                <span>
                  {sk.executionKind === 'server_live'
                    ? 'LIVE SERVER'
                    : sk.executionKind === 'workspace_live'
                      ? 'LIVE ZIP'
                      : 'SIMULACE'}
                </span>
              </div>
              <div className="text-xs font-semibold text-slate-900">{sk.name}</div>
              <p className="text-[11px] text-slate-600 leading-relaxed">{sk.description}</p>
            </div>
          ))}
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Agent list */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden min-w-0">
          <div className="px-4 py-2.5 border-b border-slate-100 bg-slate-50 flex items-center justify-between text-xs font-semibold text-slate-900">
            <span>Registrovaní SuperAgenti ({agents.length})</span>
            <button
              type="button"
              onClick={() => {
                setEditing(EMPTY_AGENT);
                setFeedback(null);
              }}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-700 hover:underline"
            >
              <Plus className="w-3.5 h-3.5" />
              Nový agent
            </button>
          </div>
          <div className="divide-y divide-slate-100">
            {agents.map((a) => (
              <div key={a.id} className="p-3.5 space-y-1.5 flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-x-2 text-xs">
                    <span className="font-semibold text-slate-900">{a.name}</span>
                    <span className="font-mono text-[11px] text-slate-500">{a.role}</span>
                    <span className="text-[11px] text-slate-400">
                      · RL {a.rlIterations}× · {a.isBuiltin ? 'preset' : 'vlastní'}
                    </span>
                    {'confidence' in a && typeof (a as { confidence?: number }).confidence === 'number' && (
                      <span className="font-mono text-[10px] text-emerald-700">
                        · {(a as { confidence: number }).confidence}% jistota · {(a as { tasksDone?: number }).tasksDone ?? 0} úkolů
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-600">{a.description || a.systemPrompt.slice(0, 120)}</p>
                  {a.skills.length > 0 && (
                    <div className="text-[10px] font-mono text-blue-700">
                      skills: {a.skills.join(', ')}
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setEditing({ ...a, skills: [...a.skills] })}
                    className="px-2 py-1 text-[11px] text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg"
                  >
                    {a.isBuiltin ? 'Duplikovat' : 'Upravit'}
                  </button>
                  {!a.isBuiltin && (
                    <button
                      type="button"
                      onClick={() => void onDeleteAgent(a.id)}
                      className="p-1.5 text-red-700 hover:bg-red-50 rounded-lg border border-red-200"
                      title="Smazat vlastního agenta"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Create / Edit form */}
        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-4 space-y-3 min-w-0"
        >
          <h3 className="text-xs font-bold text-slate-900">
            {editing.id && !editing.isBuiltin ? `Upravit agenta: ${editing.name}` : 'Vytvořit vlastního SuperAgenta'}
          </h3>
          {feedback && (
            <div className="px-2.5 py-2 text-[11px] rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900">
              {feedback}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <label className="block">
              <span className="text-[11px] text-slate-600">Název</span>
              <input
                type="text"
                required
                value={editing.name}
                onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                placeholder="např. Cloud Security Reviewer"
                className="mt-0.5 w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
            </label>
            <label className="block">
              <span className="text-[11px] text-slate-600">Role</span>
              <input
                type="text"
                required
                value={editing.role}
                onChange={(e) => setEditing({ ...editing, role: e.target.value })}
                placeholder="security"
                className="mt-0.5 w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-lg"
              />
            </label>
          </div>
          <label className="block">
            <span className="text-[11px] text-slate-600">Krátký popis</span>
            <input
              type="text"
              value={editing.description}
              onChange={(e) => setEditing({ ...editing, description: e.target.value })}
              placeholder="Kontroluje hlavičky, JWT a Docker limity"
              className="mt-0.5 w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
            />
          </label>
          <label className="block">
            <span className="text-[11px] text-slate-600">Systémová instrukce</span>
            <textarea
              required
              rows={4}
              value={editing.systemPrompt}
              onChange={(e) => setEditing({ ...editing, systemPrompt: e.target.value })}
              placeholder="Popište specializaci a styl výstupu agenta…"
              className="mt-0.5 w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
            />
          </label>
          <div className="space-y-1.5">
            <span className="text-[11px] text-slate-600 block">Přiřazené Superskills</span>
            <div className="grid grid-cols-2 gap-1.5">
              {SUPER_SKILLS.map((sk) => (
                <label key={sk.id} className="inline-flex items-center gap-1.5 text-[11px] text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editing.skills.includes(sk.id)}
                    onChange={() => toggleSkill(sk.id)}
                    className="rounded border-slate-300"
                  />
                  {sk.shortLabel}
                </label>
              ))}
            </div>
          </div>
          <label className="block">
            <span className="text-[11px] text-slate-600">Výchozí hloubka RL-Thinking</span>
            <select
              value={editing.rlIterations}
              onChange={(e) => setEditing({ ...editing, rlIterations: Number(e.target.value) })}
              className="mt-0.5 w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-lg bg-white"
            >
              <option value={1}>1× (rychlý průchod)</option>
              <option value={2}>2× (Draft → Critique → Refine)</option>
              <option value={3}>3× (hluboká RL-Thinking iterace)</option>
            </select>
          </label>
          <button
            type="submit"
            disabled={saving}
            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-blue-700 disabled:bg-slate-400 rounded-lg"
          >
            <Save className="w-3.5 h-3.5" />
            {saving ? 'Ukládám…' : dbSignedIn ? 'Uložit SuperAgenta do PostgreSQL' : 'Uložit lokálně'}
          </button>
        </form>
      </div>
    </div>
  );
}
