import {
  CheckCircle2,
  Compass,
  Play,
  RotateCcw,
  Settings2,
  Sparkles,
  X,
} from 'lucide-react';
import {
  computeTourProgress,
  RELEASE_HISTORY,
  TOUR_RELEASE_VERSION,
  TOUR_STEPS,
  TOUR_TRACKS,
  type TourPersistedState,
  type TourPreferences,
  type TourTabId,
  type TourTrackId,
} from '../data/tourGuideData';

export type TourSettingsTab = 'tracks' | 'news' | 'settings';

interface TourSettingsModalProps {
  open: boolean;
  activeTab: TourSettingsTab;
  state: TourPersistedState;
  hasUnreadNews: boolean;
  onTabChange: (tab: TourSettingsTab) => void;
  onStartTrack: (trackId: TourTrackId, stepId?: string) => void;
  onToggleStepComplete: (stepId: string, done: boolean) => void;
  onUpdatePreferences: (patch: Partial<TourPreferences>) => void;
  onMarkNewsRead: () => void;
  onResetAll: () => void;
  onNavigateTab: (tab: TourTabId) => void;
  onClose: () => void;
}

export function TourSettingsModal({
  open,
  activeTab,
  state,
  hasUnreadNews,
  onTabChange,
  onStartTrack,
  onToggleStepComplete,
  onUpdatePreferences,
  onMarkNewsRead,
  onResetAll,
  onNavigateTab,
  onClose,
}: TourSettingsModalProps) {
  if (!open) return null;

  const overall = computeTourProgress(state.completedStepIds, 'all');

  return (
    <div className="fixed inset-0 z-[65] flex items-center justify-center p-4">
      <div
        onClick={onClose}
        className="fixed inset-0 bg-slate-900/45 backdrop-blur-[1px]"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Nastavení průvodce a novinky"
        className="relative z-10 w-full max-w-2xl max-h-[86vh] flex flex-col bg-white border border-slate-200 rounded-2xl shadow-2xl overflow-hidden text-slate-900"
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3 bg-slate-50/70">
          <div className="flex items-center gap-2.5 min-w-0">
            <Compass className="w-5 h-5 text-blue-700 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-slate-900 truncate">
                Průvodce, Novinky &amp; Nastavení zaškolení
              </h2>
              <p className="text-[11px] text-slate-500 font-mono">
                Verze {TOUR_RELEASE_VERSION} · Zvládnuto {overall.completed}/{overall.total} kroků ({overall.percent} %)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Zavřít nastavení průvodce"
            className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-200/70 rounded-lg"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Sub-tabs */}
        <div className="px-5 pt-2.5 border-b border-slate-200 flex items-center gap-1 bg-white">
          {(
            [
              { id: 'tracks', label: 'Trasy & Postup', icon: Compass },
              { id: 'news', label: hasUnreadNews ? 'Novinky •' : 'Novinky & Changelog', icon: Sparkles },
              { id: 'settings', label: 'Nastavení', icon: Settings2 },
            ] as Array<{ id: TourSettingsTab; label: string; icon: typeof Compass }>
          ).map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  onTabChange(t.id);
                  if (t.id === 'news' && hasUnreadNews) onMarkNewsRead();
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border-b-2 transition-colors ${
                  active
                    ? 'border-blue-700 text-blue-700'
                    : 'border-transparent text-slate-600 hover:text-slate-900'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {activeTab === 'tracks' && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {TOUR_TRACKS.map((track) => {
                  const prog = computeTourProgress(state.completedStepIds, track.id);
                  return (
                    <div
                      key={track.id}
                      className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/60 hover:border-blue-300 transition-colors flex flex-col justify-between gap-2.5"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-slate-900">{track.label}</span>
                          <span className="text-[10px] font-mono text-blue-700 shrink-0">
                            {prog.completed}/{prog.total}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-600 leading-snug">{track.subtitle}</p>
                        <div className="h-1 bg-slate-200 rounded-full overflow-hidden mt-1">
                          <div
                            className="h-full bg-blue-700 transition-all"
                            style={{ width: `${prog.percent}%` }}
                          />
                        </div>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] text-slate-500">{track.audience}</span>
                        <button
                          type="button"
                          onClick={() => onStartTrack(track.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-slate-900 hover:bg-blue-700 rounded-md"
                        >
                          <Play className="w-3 h-3" />
                          Spustit trasu
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="pt-2 border-t border-slate-100 space-y-2">
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Kompletní checklist kroků ({overall.completed}/{overall.total})
                </div>
                <div className="space-y-1">
                  {TOUR_STEPS.map((step) => {
                    const done = state.completedStepIds.includes(step.id);
                    return (
                      <div
                        key={step.id}
                        className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border border-slate-200/80 hover:bg-slate-50 text-xs"
                      >
                        <label className="flex items-center gap-2 min-w-0 flex-1 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={done}
                            onChange={(e) => onToggleStepComplete(step.id, e.target.checked)}
                            className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                          />
                          <CheckCircle2
                            className={`w-3.5 h-3.5 shrink-0 ${
                              done ? 'text-emerald-600' : 'text-slate-300'
                            }`}
                          />
                          <span
                            className={`truncate ${
                              done ? 'text-slate-500 line-through' : 'text-slate-800 font-medium'
                            }`}
                          >
                            {step.title}
                          </span>
                          {step.isNew && (
                            <span className="text-[9px] font-semibold px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 shrink-0">
                              Nové
                            </span>
                          )}
                        </label>
                        <button
                          type="button"
                          onClick={() => onStartTrack('all', step.id)}
                          className="text-[11px] font-medium text-blue-700 hover:underline shrink-0"
                        >
                          Ukázat
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            </>
          )}

          {activeTab === 'news' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 p-3.5 rounded-xl bg-indigo-50 border border-indigo-200">
                <div className="space-y-0.5">
                  <div className="text-xs font-bold text-indigo-950">
                    Chcete si projít novinky verze v10.4 přímo v rozhraní?
                  </div>
                  <div className="text-[11px] text-indigo-800">
                    Interaktivní trasa ukáže WebCodecs MP4 + AAC, 3D GLB/shadery i SSRF-safe audit.
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onMarkNewsRead();
                    onStartTrack('whatsnew');
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-indigo-700 hover:bg-indigo-800 rounded-lg shrink-0"
                >
                  <Play className="w-3.5 h-3.5" />
                  Spustit prohlídku novinek
                </button>
              </div>

              {RELEASE_HISTORY.map((rel) => (
                <div key={rel.version} className="space-y-2 pb-3 border-b border-slate-100 last:border-b-0">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs font-bold text-slate-900">{rel.headline}</div>
                    <span className="text-[10px] font-mono text-slate-500">
                      {rel.version} · {rel.date}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600">{rel.summary}</p>
                  <div className="space-y-1.5">
                    {rel.items.map((item) => (
                      <div
                        key={item.title}
                        className="flex items-start justify-between gap-2 px-3 py-2 rounded-lg bg-slate-50 border border-slate-200/80 text-[11px]"
                      >
                        <div className="space-y-0.5 min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-[9px] font-mono font-bold uppercase px-1.5 py-0.5 rounded bg-white border border-slate-200 text-slate-700">
                              {item.tag}
                            </span>
                            <span className="font-semibold text-slate-900">{item.title}</span>
                          </div>
                          <p className="text-slate-600 leading-snug">{item.detail}</p>
                        </div>
                        {item.targetTab && (
                          <button
                            type="button"
                            onClick={() => {
                              onMarkNewsRead();
                              onNavigateTab(item.targetTab!);
                              onClose();
                            }}
                            className="text-[11px] font-medium text-blue-700 hover:underline shrink-0"
                          >
                            Otevřít
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}

          {activeTab === 'settings' && (
            <div className="space-y-4">
              <div className="space-y-2.5">
                {(
                  [
                    {
                      key: 'autoLaunchFirstVisit',
                      title: 'Automaticky spustit při první návštěvě',
                      desc: 'Zobrazí kompletní interaktivní průvodce hned při prvním otevření aplikace.',
                    },
                    {
                      key: 'autoShowWhatsNew',
                      title: 'Zobrazovat přehled novinek po aktualizaci',
                      desc: 'Při vydání nové verze otevře záložku Novinky s možností spustit rychlou prohlídku.',
                    },
                    {
                      key: 'spotlightEnabled',
                      title: 'Živé zvýraznění prvků (Spotlight)',
                      desc: 'Ztmaví okolí a orámuje aktivní část rozhraní během procházení kroků.',
                    },
                    {
                      key: 'showContextualHelpBar',
                      title: 'Kontextová lišta „Učit se víc“ v každém modulu',
                      desc: 'Zobrazuje úzký informační pruh nad aktuálním modulem s přímým skokem do jeho návodu.',
                    },
                  ] as Array<{ key: keyof TourPreferences; title: string; desc: string }>
                ).map((opt) => (
                  <label
                    key={opt.key}
                    className="flex items-start justify-between gap-3 p-3 rounded-xl border border-slate-200 hover:bg-slate-50 cursor-pointer"
                  >
                    <div className="space-y-0.5">
                      <div className="text-xs font-semibold text-slate-900">{opt.title}</div>
                      <div className="text-[11px] text-slate-600">{opt.desc}</div>
                    </div>
                    <input
                      type="checkbox"
                      checked={state.preferences[opt.key]}
                      onChange={(e) => onUpdatePreferences({ [opt.key]: e.target.checked })}
                      className="mt-1 rounded border-slate-300 text-blue-700 focus:ring-blue-600 shrink-0"
                    />
                  </label>
                ))}
              </div>

              <div className="p-3.5 rounded-xl border border-amber-200 bg-amber-50/70 flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="text-xs font-bold text-amber-950">Resetovat zaškolení i novinky</div>
                  <div className="text-[11px] text-amber-900">
                    Vymaže splněné kroky a nastaví průvodce zpět do stavu první návštěvy (lokální data projektu zůstanou zachována).
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onResetAll}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-amber-950 bg-white border border-amber-300 hover:bg-amber-100 rounded-lg shrink-0"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Resetovat průvodce
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
