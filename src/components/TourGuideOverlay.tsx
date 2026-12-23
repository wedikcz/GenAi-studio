import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Compass,
  Settings2,
  ShieldAlert,
  Sparkles,
  X,
} from 'lucide-react';
import { useEffect, useLayoutEffect, useState } from 'react';
import {
  TOUR_TRACKS,
  type TourStep,
  type TourTabId,
  type TourTrackId,
} from '../data/tourGuideData';

interface TourGuideOverlayProps {
  open: boolean;
  steps: TourStep[];
  stepIndex: number;
  trackId: TourTrackId;
  completedStepIds: string[];
  spotlightEnabled: boolean;
  onChangeTrack: (trackId: TourTrackId) => void;
  onNavigateTab: (tab: TourTabId) => void;
  onStepIndexChange: (nextIndex: number) => void;
  onToggleStepComplete: (stepId: string, done: boolean) => void;
  onOpenSettings: (tab: 'tracks' | 'news' | 'settings') => void;
  onFinish: () => void;
  onClose: () => void;
}

interface SpotlightRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

export function TourGuideOverlay({
  open,
  steps,
  stepIndex,
  trackId,
  completedStepIds,
  spotlightEnabled,
  onChangeTrack,
  onNavigateTab,
  onStepIndexChange,
  onToggleStepComplete,
  onOpenSettings,
  onFinish,
  onClose,
}: TourGuideOverlayProps) {
  const [rect, setRect] = useState<SpotlightRect | null>(null);
  const safeIndex = Math.max(0, Math.min(steps.length - 1, stepIndex));
  const step = steps[safeIndex];
  const isCompleted = step ? completedStepIds.includes(step.id) : false;
  const isFirst = safeIndex === 0;
  const isLast = safeIndex >= steps.length - 1;

  // Automatically navigate to the module associated with the current step
  useEffect(() => {
    if (!open || !step) return;
    onNavigateTab(step.targetTab);
  }, [open, step, onNavigateTab]);

  // Measure target element for the live spotlight cutout
  useLayoutEffect(() => {
    if (!open || !step || !spotlightEnabled || !step.selector) {
      setRect(null);
      return;
    }

    const measure = () => {
      const el = step.selector ? document.querySelector(step.selector) : null;
      if (!el) {
        setRect(null);
        return;
      }
      const b = el.getBoundingClientRect();
      if (b.width === 0 || b.height === 0) {
        setRect(null);
        return;
      }
      // Keep spotlight reasonable so huge full-page areas stay clean
      const pad = 6;
      const top = Math.max(6, b.top - pad);
      const left = Math.max(6, b.left - pad);
      const width = Math.min(window.innerWidth - left - 6, b.width + pad * 2);
      const height = Math.min(window.innerHeight - top - 6, Math.min(b.height + pad * 2, window.innerHeight * 0.72));
      setRect({ top, left, width, height });
    };

    const raf = window.requestAnimationFrame(measure);
    const timer = window.setTimeout(measure, 180);
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(timer);
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [open, step, spotlightEnabled]);

  // Keyboard shortcuts inside the tour
  useEffect(() => {
    if (!open || !step) return;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        onClose();
      } else if (ev.key === 'ArrowRight') {
        ev.preventDefault();
        onToggleStepComplete(step.id, true);
        if (isLast) {
          onFinish();
        } else {
          onStepIndexChange(safeIndex + 1);
        }
      } else if (ev.key === 'ArrowLeft' && !isFirst) {
        ev.preventDefault();
        onStepIndexChange(safeIndex - 1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, step, isFirst, isLast, safeIndex, onClose, onFinish, onStepIndexChange, onToggleStepComplete]);

  if (!open || !step) return null;

  const progressPct = Math.round(((safeIndex + 1) / Math.max(1, steps.length)) * 100);
  const handleNext = () => {
    onToggleStepComplete(step.id, true);
    if (isLast) {
      onFinish();
    } else {
      onStepIndexChange(safeIndex + 1);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Interaktivní průvodce: ${step.title}`}
      className="fixed inset-0 z-[70] pointer-events-none"
    >
      {/* Dimmed backdrop with optional spotlight cutout */}
      {spotlightEnabled && rect ? (
        <>
          <div
            onClick={onClose}
            className="fixed inset-0 pointer-events-auto transition-all duration-200"
            style={{
              backgroundColor: 'rgba(15, 23, 42, 0.56)',
              clipPath: `polygon(0% 0%, 0% 100%, ${rect.left}px 100%, ${rect.left}px ${rect.top}px, ${
                rect.left + rect.width
              }px ${rect.top}px, ${rect.left + rect.width}px ${rect.top + rect.height}px, ${
                rect.left
              }px ${rect.top + rect.height}px, ${rect.left}px 100%, 100% 100%, 100% 0%)`,
            }}
          />
          <div
            className="fixed rounded-xl ring-2 ring-blue-400 shadow-[0_0_0_4px_rgba(59,130,246,0.28)] pointer-events-none transition-all duration-200"
            style={{
              top: rect.top,
              left: rect.left,
              width: rect.width,
              height: rect.height,
            }}
          />
        </>
      ) : (
        <div
          onClick={onClose}
          className="fixed inset-0 bg-slate-900/55 backdrop-blur-[1px] pointer-events-auto"
        />
      )}

      {/* Docked floating card (always stays readable and inside viewport) */}
      <div className="fixed inset-x-3 bottom-3 sm:inset-x-auto sm:right-5 sm:bottom-5 sm:w-[440px] max-h-[82vh] overflow-y-auto bg-white border border-slate-200 rounded-2xl shadow-2xl pointer-events-auto text-slate-900">
        {/* Top bar: track & close */}
        <div className="px-4 py-2.5 border-b border-slate-100 flex items-center justify-between gap-2 bg-slate-50/80 rounded-t-2xl">
          <div className="flex items-center gap-2 min-w-0">
            <Compass className="w-4 h-4 text-blue-700 shrink-0" />
            <select
              aria-label="Zvolit trasu průvodce"
              value={trackId}
              onChange={(e) => onChangeTrack(e.target.value as TourTrackId)}
              className="text-[11px] font-semibold text-slate-800 bg-transparent focus:outline-none cursor-pointer truncate max-w-[230px]"
            >
              {TOUR_TRACKS.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => onOpenSettings('news')}
              title="Novinky a changelog"
              className="p-1.5 text-slate-500 hover:text-indigo-700 hover:bg-indigo-50 rounded-md"
            >
              <Sparkles className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onOpenSettings('settings')}
              title="Nastavení průvodce"
              className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-200/70 rounded-md"
            >
              <Settings2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Zavřít průvodce"
              className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-200/70 rounded-md"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Progress strip */}
        <div className="h-1 bg-slate-100 w-full">
          <div
            className="h-full bg-blue-700 transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        {/* Content */}
        <div className="p-4 space-y-3">
          <div className="flex items-center justify-between gap-2 text-[10px]">
            <div className="flex items-center gap-1.5">
              <span className="px-2 py-0.5 rounded-full font-semibold bg-blue-50 text-blue-700 border border-blue-200">
                {step.badge}
              </span>
              {step.isNew && (
                <span className="px-2 py-0.5 rounded-full font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200">
                  Nové
                </span>
              )}
            </div>
            <span className="font-mono text-slate-500">
              Krok {safeIndex + 1} / {steps.length}
            </span>
          </div>

          <h2 className="text-sm font-bold text-slate-900 leading-snug">{step.title}</h2>

          <div className="space-y-2.5 text-[11.5px] leading-relaxed">
            <div>
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Co to je
              </div>
              <p className="text-slate-800">{step.whatItIs}</p>
            </div>
            <div>
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Co přesně vykonává
              </div>
              <p className="text-slate-700">{step.whatItDoes}</p>
            </div>
            <div className="p-2.5 rounded-lg bg-blue-50/70 border border-blue-100">
              <div className="text-[10px] font-bold uppercase tracking-wider text-blue-700 mb-0.5">
                Jak to použít
              </div>
              <p className="text-blue-950">{step.howToUse}</p>
            </div>
            <div className="p-2.5 rounded-lg bg-emerald-50/70 border border-emerald-100 flex items-start gap-2">
              <ShieldAlert className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" />
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-800 mb-0.5">
                  Bezpečnost &amp; Hardening
                </div>
                <p className="text-emerald-950">{step.securityNote}</p>
              </div>
            </div>
          </div>

          <label className="inline-flex items-center gap-2 text-[11px] text-slate-600 cursor-pointer pt-1">
            <input
              type="checkbox"
              checked={isCompleted}
              onChange={(e) => onToggleStepComplete(step.id, e.target.checked)}
              className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
            />
            <CheckCircle2 className={`w-3.5 h-3.5 ${isCompleted ? 'text-emerald-600' : 'text-slate-300'}`} />
            Označit tento krok jako zvládnutý
          </label>
        </div>

        {/* Footer navigation */}
        <div className="px-4 py-3 border-t border-slate-100 bg-slate-50/70 rounded-b-2xl flex items-center justify-between gap-2">
          <button
            type="button"
            disabled={isFirst}
            onClick={() => onStepIndexChange(safeIndex - 1)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-200/70 disabled:opacity-40 rounded-lg"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            Zpět
          </button>

          <span className="hidden sm:inline text-[10px] font-mono text-slate-400">
            ← / → / Esc
          </span>

          <button
            type="button"
            onClick={handleNext}
            className="inline-flex items-center gap-1 px-3.5 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg"
          >
            <span>{isLast ? 'Dokončit průvodce' : 'Další krok'}</span>
            {!isLast && <ChevronRight className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>
    </div>
  );
}
