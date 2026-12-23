import {
  ArrowUp,
  Award,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Database,
  Download,
  ExternalLink,
  FileCode2,
  Globe,
  Image as ImageIcon,
  Paperclip,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import { type ChangeEvent, type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import type { ProjectFile } from '../data/types';
import { nexusFetch } from '../lib/apiClient';
import { formatBytes } from '../utils/archive';

export type OmniMode = 'chat' | 'research' | 'visual' | 'patch';
type ThinkingLevel = 'minimal' | 'low' | 'medium' | 'high';

interface OmniStatus {
  configured: boolean;
  paidModelsEnabled: boolean;
  defaultModel: string;
  models: Array<{ id: string; label: string; tier: string }>;
  rubricModel: string;
  visualMode: string;
  notice: string;
}

interface OmniAttachmentItem {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  data: string;
}

interface OmniToolTrace {
  name: string;
  args: Record<string, unknown>;
  result: Record<string, unknown>;
}

interface OmniRubric {
  source: 'gemini-decision-2' | 'deterministic-rubric';
  total: number;
  safeToShipProbability: number | null;
  recommendedAction: string;
  dimensions: {
    security: number;
    completeness: number;
    actionability: number;
    grounding: number;
    clarity: number;
  };
  confidence: number;
  notes: string[];
}

interface OmniMessage {
  role: 'user' | 'assistant';
  text: string;
  createdAt: string;
}

interface OmniArtifact {
  id: string;
  kind: 'visual' | 'patch' | 'link';
  title: string;
  content: string;
  path?: string;
}

interface OmniSessionRecord {
  id: string;
  title: string;
  mode: OmniMode;
  engine: string;
  thinkingLevel: ThinkingLevel;
  groundingEnabled: boolean;
  messages: OmniMessage[];
  artifacts: OmniArtifact[];
  multimodalNotes: Array<{ name: string; mimeType: string; sizeBytes: number }>;
  rubricScore: number;
  rubricDetail: Partial<OmniRubric>;
  updatedAt?: string;
}

interface OmniStudioPanelProps {
  files: ProjectFile[];
  dbSignedIn: boolean;
  initialPrompt?: string;
  initialMode?: OmniMode;
  onCreateAsset?: (asset: { path: string; content: string; description: string }) => void;
  onSwitchToSuperAgents: () => void;
}

const LOCAL_OMNI_SESSIONS_KEY = 'nexus-v10-omni-sessions-v1';

function renderInline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-slate-900">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code key={idx} className="px-1 py-0.5 text-[0.9em] font-mono bg-slate-100 text-slate-800 rounded">
          {part.slice(1, -1)}
        </code>
      );
    }
    return part;
  });
}

function SafeMarkdownBlock({ text }: { text: string }) {
  const lines = text.split('\n');
  return (
    <div className="text-xs text-slate-800 leading-relaxed space-y-1.5 break-words">
      {lines.map((raw, i) => {
        const line = raw.trim();
        if (!line) return <div key={i} className="h-1" />;
        if (line.startsWith('### ')) {
          return (
            <h3 key={i} className="text-xs font-semibold text-slate-900 pt-1">
              {renderInline(line.slice(4))}
            </h3>
          );
        }
        if (line.startsWith('## ')) {
          return (
            <h2 key={i} className="text-sm font-bold text-slate-900 pt-1.5">
              {renderInline(line.slice(3))}
            </h2>
          );
        }
        if (line.startsWith('- ') || line.startsWith('* ')) {
          return (
            <div key={i} className="flex items-start gap-1.5 pl-1">
              <span className="text-slate-400 select-none">•</span>
              <div className="min-w-0 flex-1">{renderInline(line.slice(2))}</div>
            </div>
          );
        }
        return <p key={i}>{renderInline(line)}</p>;
      })}
    </div>
  );
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = typeof reader.result === 'string' ? reader.result : '';
      const comma = res.indexOf(',');
      resolve(comma >= 0 ? res.slice(comma + 1) : res);
    };
    reader.onerror = () => reject(new Error('Nepodařilo se přečíst soubor.'));
    reader.readAsDataURL(file);
  });
}

export function OmniStudioPanel({
  files,
  dbSignedIn,
  initialPrompt = '',
  initialMode,
  onCreateAsset,
  onSwitchToSuperAgents,
}: OmniStudioPanelProps) {
  const [status, setStatus] = useState<OmniStatus | null>(null);
  const [mode, setMode] = useState<OmniMode>(initialMode || 'chat');
  const [model, setModel] = useState<string>('gemini-helium');
  const [thinkingLevel, setThinkingLevel] = useState<ThinkingLevel>('medium');
  const [enableSearch, setEnableSearch] = useState(true);
  const [enableUrlContext, setEnableUrlContext] = useState(true);
  const [enableTools, setEnableTools] = useState(true);
  const [visualStyle, setVisualStyle] = useState<'architecture' | 'flowchart' | 'poster' | 'minimal'>('architecture');

  const [prompt, setPrompt] = useState(initialPrompt);
  const [contextPath, setContextPath] = useState('');
  const [contextPaths, setContextPaths] = useState<string[]>([]);
  const [attachments, setAttachments] = useState<OmniAttachmentItem[]>([]);

  const [isStreaming, setIsStreaming] = useState(false);
  const [phaseLabel, setPhaseLabel] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);
  const [streamedAnswer, setStreamedAnswer] = useState('');
  const [thoughts, setThoughts] = useState<string[]>([]);
  const [toolTraces, setToolTraces] = useState<OmniToolTrace[]>([]);
  const [groundingLinks, setGroundingLinks] = useState<Array<{ title: string; url: string }>>([]);
  const [svgOutput, setSvgOutput] = useState<string | null>(null);
  const [rubric, setRubric] = useState<OmniRubric | null>(null);
  const [scoringRubric, setScoringRubric] = useState(false);
  const [showThoughts, setShowThoughts] = useState(true);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [messages, setMessages] = useState<OmniMessage[]>([]);
  const [artifacts, setArtifacts] = useState<OmniArtifact[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [sessions, setSessions] = useState<OmniSessionRecord[]>(() => {
    try {
      const raw = window.localStorage.getItem(LOCAL_OMNI_SESSIONS_KEY);
      return raw ? (JSON.parse(raw) as OmniSessionRecord[]) : [];
    } catch {
      return [];
    }
  });
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (initialPrompt) setPrompt(initialPrompt);
  }, [initialPrompt]);

  useEffect(() => {
    if (initialMode) setMode(initialMode);
  }, [initialMode]);

  const [checkedStatus, setCheckedStatus] = useState(false);
  const checkServerStatus = () => {
    setCheckedStatus(true);
    void fetch('/api/v10/omni/status')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: OmniStatus | null) => {
        if (data) setStatus(data);
      })
      .catch(() => {});
  };

  useEffect(() => {
    if (!dbSignedIn) return;
    let active = true;
    void nexusFetch('/api/v10/omni/sessions')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { sessions?: OmniSessionRecord[] } | null) => {
        if (active && data?.sessions) setSessions(data.sessions);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [dbSignedIn]);

  useEffect(() => {
    try {
      window.localStorage.setItem(LOCAL_OMNI_SESSIONS_KEY, JSON.stringify(sessions.slice(0, 25)));
    } catch {
      // Ignore storage errors
    }
  }, [sessions]);

  const svgDataUrl = useMemo(() => {
    if (!svgOutput) return null;
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgOutput)}`;
  }, [svgOutput]);

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1600);
    } catch {
      // Ignore
    }
  };

  const handleFilePick = async (e: ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (picked.length === 0) return;
    setErrorMsg(null);
    const next: OmniAttachmentItem[] = [...attachments];
    for (const file of picked) {
      if (next.length >= 4) {
        setErrorMsg('Lze přiložit nejvýše 4 soubory najednou.');
        break;
      }
      if (file.size > 5 * 1024 * 1024) {
        setErrorMsg(`Soubor ${file.name} přesahuje limit 5 MB.`);
        continue;
      }
      const data = await fileToBase64(file);
      next.push({
        id: `att_${Date.now()}_${next.length}`,
        name: file.name,
        mimeType: file.type || 'text/plain',
        sizeBytes: file.size,
        data,
      });
    }
    setAttachments(next);
  };

  const runRubricScore = async (
    taskPrompt: string,
    answerText: string,
    hasTools: boolean,
    hasCode: boolean
  ): Promise<OmniRubric | null> => {
    setScoringRubric(true);
    try {
      const resp = await fetch('/api/v10/omni/score', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: taskPrompt,
          answer: answerText,
          hasToolEvidence: hasTools,
          hasCodeOrPatch: hasCode,
        }),
      });
      if (!resp.ok) return null;
      const data = (await resp.json()) as OmniRubric;
      setRubric(data);
      return data;
    } catch {
      return null;
    } finally {
      setScoringRubric(false);
    }
  };

  const persistSession = async (
    titleText: string,
    nextMessages: OmniMessage[],
    nextArtifacts: OmniArtifact[],
    nextRubric: OmniRubric | null
  ) => {
    const rec: OmniSessionRecord = {
      id: activeSessionId || `omni_${Date.now().toString(36)}`,
      title: titleText.slice(0, 72) || 'Nová Omni relace',
      mode,
      engine: model,
      thinkingLevel,
      groundingEnabled: enableSearch,
      messages: nextMessages,
      artifacts: nextArtifacts,
      multimodalNotes: attachments.map((a) => ({
        name: a.name,
        mimeType: a.mimeType,
        sizeBytes: a.sizeBytes,
      })),
      rubricScore: nextRubric?.total ?? rubric?.total ?? 0,
      rubricDetail: nextRubric ?? rubric ?? {},
      updatedAt: new Date().toISOString(),
    };
    setActiveSessionId(rec.id);
    setSessions((prev) => [rec, ...prev.filter((s) => s.id !== rec.id)].slice(0, 40));

    if (dbSignedIn) {
      await nexusFetch('/api/v10/omni/sessions', {
        method: 'POST',
        body: JSON.stringify(rec),
      }).catch(() => {});
    }
  };

  const handleSubmit = async () => {
    const cleanPrompt = prompt.trim();
    if (!cleanPrompt || isStreaming) return;
    setErrorMsg(null);
    setNoticeMsg(null);
    setPhaseLabel('');
    setThoughts([]);
    setToolTraces([]);
    setGroundingLinks([]);
    setStreamedAnswer('');
    setRubric(null);

    if (mode === 'visual') {
      setIsStreaming(true);
      setPhaseLabel('Generuji bezpečný vektorový SVG diagram…');
      try {
        const resp = await fetch('/api/v10/omni/visual', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ prompt: cleanPrompt, style: visualStyle }),
        });
        const data = (await resp.json()) as { svg?: string; error?: string; rasterNotice?: string };
        if (!resp.ok || !data.svg) {
          setErrorMsg(data.error || 'Generování SVG selhalo.');
          return;
        }
        setSvgOutput(data.svg);
        const visualArt: OmniArtifact = {
          id: `svg_${Date.now()}`,
          kind: 'visual',
          title: `diagram-${visualStyle}.svg`,
          path: `assets/diagram-${visualStyle}-${Date.now().toString(36)}.svg`,
          content: data.svg,
        };
        const nextMsgs: OmniMessage[] = [
          ...messages,
          { role: 'user', text: cleanPrompt, createdAt: new Date().toISOString() },
          { role: 'assistant', text: data.rasterNotice || 'Vektorový SVG diagram je připraven.', createdAt: new Date().toISOString() },
        ];
        const nextArts = [visualArt, ...artifacts].slice(0, 20);
        setMessages(nextMsgs);
        setArtifacts(nextArts);
        setNoticeMsg(data.rasterNotice || 'SVG diagram úspěšně vygenerován.');
        await persistSession(cleanPrompt, nextMsgs, nextArts, null);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Síťová chyba.');
      } finally {
        setIsStreaming(false);
        setPhaseLabel('');
      }
      return;
    }

    setIsStreaming(true);
    setPhaseLabel(mode === 'research' ? 'Spouštím vícefázový Deep Research…' : 'Připojuji streaming Gemini Omni…');
    const userMsg: OmniMessage = { role: 'user', text: cleanPrompt, createdAt: new Date().toISOString() };
    const priorHistory = messages.slice(-8).map((m) => ({ role: m.role, text: m.text }));
    setMessages((prev) => [...prev, userMsg]);

    let finalAnswer = '';
    const localTools: OmniToolTrace[] = [];

    try {
      const resp = await fetch('/api/v10/omni/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: cleanPrompt,
          mode,
          model,
          thinkingLevel,
          enableSearch,
          enableUrlContext,
          enableTools,
          contextPaths,
          history: priorHistory,
          attachments: attachments.map((a) => ({
            name: a.name,
            mimeType: a.mimeType,
            data: a.data,
          })),
        }),
      });

      if (!resp.ok || !resp.body) {
        const errData = (await resp.json().catch(() => ({}))) as { error?: string };
        setErrorMsg(errData.error || `HTTP ${resp.status} — serverový Gemini není dostupný.`);
        return;
      }

      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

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
          if (ev === 'phase') setPhaseLabel(String(payload.label || ''));
          if (ev === 'thought' && typeof payload.text === 'string') {
            setThoughts((prev) => [...prev, payload.text as string]);
          }
          if (ev === 'tool_call') {
            setPhaseLabel(`Volám nástroj: ${String(payload.name || '')}…`);
          }
          if (ev === 'tool_result') {
            const tr: OmniToolTrace = {
              name: String(payload.name || ''),
              args: {},
              result: (payload.result as Record<string, unknown>) || {},
            };
            localTools.push(tr);
            setToolTraces([...localTools]);
          }
          if (ev === 'grounding' && Array.isArray(payload.links)) {
            setGroundingLinks(payload.links as Array<{ title: string; url: string }>);
          }
          if (ev === 'delta' && typeof payload.text === 'string') {
            finalAnswer += payload.text;
            setStreamedAnswer(finalAnswer);
          }
          if (ev === 'error') {
            setErrorMsg(String(payload.error || 'Chyba streamu.'));
          }
          if (ev === 'done' && typeof payload.answer === 'string' && !finalAnswer) {
            finalAnswer = payload.answer;
            setStreamedAnswer(finalAnswer);
          }
        }
      }

      if (finalAnswer) {
        const assistantMsg: OmniMessage = {
          role: 'assistant',
          text: finalAnswer,
          createdAt: new Date().toISOString(),
        };
        const nextMsgs = [...messages, userMsg, assistantMsg];
        setMessages(nextMsgs);
        const scored = await runRubricScore(
          cleanPrompt,
          finalAnswer,
          localTools.length > 0,
          /```/.test(finalAnswer)
        );
        await persistSession(cleanPrompt, nextMsgs, artifacts, scored);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Síťová chyba při streamingu.');
    } finally {
      setIsStreaming(false);
      setPhaseLabel('');
    }
  };

  const handleDownloadSvg = () => {
    if (!svgOutput) return;
    const blob = new Blob([svgOutput], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `omni-${visualStyle}.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportSession = async (s: OmniSessionRecord, fmt: 'md' | 'json') => {
    if (dbSignedIn) {
      const resp = await nexusFetch(`/api/v10/omni/sessions/${encodeURIComponent(s.id)}/export?format=${fmt}`);
      if (resp.ok) {
        const text = await resp.text();
        const blob = new Blob([text], { type: fmt === 'json' ? 'application/json' : 'text/markdown' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${s.id}.${fmt}`;
        a.click();
        URL.revokeObjectURL(url);
        return;
      }
    }
    const content =
      fmt === 'json'
        ? JSON.stringify(s, null, 2)
        : `# ${s.title}\n\n${s.messages.map((m) => `### ${m.role}\n\n${m.text}`).join('\n\n')}`;
    const blob = new Blob([content], { type: fmt === 'json' ? 'application/json' : 'text/markdown' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${s.id}.${fmt}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDeleteSession = async (id: string) => {
    setSessions((prev) => prev.filter((s) => s.id !== id));
    if (activeSessionId === id) setActiveSessionId(null);
    if (dbSignedIn) {
      await nexusFetch(`/api/v10/omni/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(() => {});
    }
  };

  return (
    <div className="space-y-4 min-w-0">
      {/* Honest zero-key / optional server-key status line */}
      <div className="bg-white border border-slate-200 rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <Sparkles className="w-3.5 h-3.5 text-slate-600 shrink-0" />
          <span className="font-semibold text-slate-900">Omni Studio (volitelný serverový režim)</span>
          <span className="text-[11px] font-mono text-slate-500">
            · {checkedStatus ? (status?.configured ? 'serverový klíč aktivní' : 'bez serverového klíče') : 'režim Zero-API-Key aktivní'}
          </span>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          {!checkedStatus && (
            <button
              type="button"
              onClick={checkServerStatus}
              className="text-[11px] font-medium text-slate-600 hover:text-slate-900 underline"
            >
              Ověřit server
            </button>
          )}
          <button
            type="button"
            onClick={onSwitchToSuperAgents}
            className="text-[11px] font-medium text-blue-700 hover:underline"
          >
            Zpět na Zero-Key Live Studio →
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Left pane: Mode, Controls, Multimodal Composer */}
        <div className="lg:col-span-5 space-y-3 min-w-0">
          <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3 shadow-xs">
            {/* Mode tabs */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1 p-0.5 bg-slate-100 rounded-lg text-[11px]">
              {(
                [
                  { id: 'chat', label: 'Omni Chat' },
                  { id: 'research', label: 'Research' },
                  { id: 'visual', label: 'SVG Vizuál' },
                  { id: 'patch', label: 'Patch/Tools' },
                ] as Array<{ id: OmniMode; label: string }>
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setMode(m.id)}
                  className={`px-2 py-1.5 rounded-md font-medium transition-colors ${
                    mode === m.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            {mode !== 'visual' ? (
              <div className="grid grid-cols-2 gap-2">
                <select
                  aria-label="Model Gemini Omni"
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                  className="px-2.5 py-1.5 text-[11px] font-mono bg-slate-50 border border-slate-200 rounded-lg"
                >
                  <option value="gemini-helium">gemini-helium</option>
                  <option value="gemini-3.5-flash-lite">gemini-3.5-flash-lite</option>
                </select>
                <select
                  aria-label="Úroveň myšlení"
                  value={thinkingLevel}
                  onChange={(e) => setThinkingLevel(e.target.value as ThinkingLevel)}
                  className="px-2.5 py-1.5 text-[11px] font-mono bg-slate-50 border border-slate-200 rounded-lg"
                >
                  <option value="minimal">thinking: minimal</option>
                  <option value="low">thinking: low</option>
                  <option value="medium">thinking: medium</option>
                  <option value="high">thinking: high</option>
                </select>
              </div>
            ) : (
              <div className="space-y-1.5">
                <select
                  aria-label="Styl SVG diagramu"
                  value={visualStyle}
                  onChange={(e) => setVisualStyle(e.target.value as typeof visualStyle)}
                  className="w-full px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg"
                >
                  <option value="architecture">Systémová architektura</option>
                  <option value="flowchart">Vývojový / agentní diagram</option>
                  <option value="poster">Minimalistický technický plakát</option>
                  <option value="minimal">Vektorová ikona / schéma</option>
                </select>
                <div className="text-[10px] text-slate-500">
                  Bez placeného klíče generujeme čisté vektorové SVG (rastrové modely Nano Banana jsou vypnuté).
                </div>
              </div>
            )}

            <textarea
              rows={4}
              aria-label="Zadání pro Gemini Omni Studio"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                  e.preventDefault();
                  void handleSubmit();
                }
              }}
              placeholder={
                mode === 'research'
                  ? 'Popište téma pro vícefázový výzkum s webovým vyhledáváním a rubrikovým hodnocením…'
                  : mode === 'visual'
                    ? 'Popište diagram… např. „Schéma sítě Caddy → Agent Core → PostgreSQL + Ollama“'
                    : 'Zeptejte se, přiložte obrázek/PDF/audio nebo nechte zavolat OSINT a repo nástroje…'
              }
              className="w-full resize-none text-sm text-slate-900 placeholder:text-slate-400 border border-slate-200 rounded-xl p-3 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />

            {mode !== 'visual' && (
              <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-700">
                <label className="inline-flex items-center gap-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={enableSearch}
                    onChange={(e) => setEnableSearch(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  <Search className="w-3 h-3 text-slate-500" />
                  Search
                </label>
                <label className="inline-flex items-center gap-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={enableUrlContext}
                    onChange={(e) => setEnableUrlContext(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  <Globe className="w-3 h-3 text-slate-500" />
                  URL
                </label>
                <label className="inline-flex items-center gap-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={enableTools}
                    onChange={(e) => setEnableTools(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  <Wrench className="w-3 h-3 text-slate-500" />
                  Tools
                </label>
              </div>
            )}

            {/* Multimodal attachment & repo context row */}
            {mode !== 'visual' && (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    accept="image/png,image/jpeg,image/webp,application/pdf,audio/mpeg,audio/wav,audio/webm,audio/ogg,text/plain,text/markdown,application/json"
                    className="hidden"
                    onChange={(e) => void handleFilePick(e)}
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg"
                  >
                    <Paperclip className="w-3.5 h-3.5" />
                    Příloha ({attachments.length}/4)
                  </button>
                  <select
                    aria-label="Připojit soubor repozitáře"
                    value={contextPath}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val && !contextPaths.includes(val) && contextPaths.length < 5) {
                        setContextPaths((prev) => [...prev, val]);
                      }
                      setContextPath('');
                    }}
                    className="min-w-0 flex-1 px-2 py-1.5 text-[11px] font-mono bg-slate-50 border border-slate-200 rounded-lg"
                  >
                    <option value="">+ Soubor projektu ({contextPaths.length}/5)</option>
                    {files.map((f) => (
                      <option key={f.path} value={f.path}>
                        {f.path}
                      </option>
                    ))}
                  </select>
                </div>

                {(attachments.length > 0 || contextPaths.length > 0) && (
                  <div className="flex flex-wrap gap-1.5">
                    {attachments.map((a) => (
                      <span
                        key={a.id}
                        className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-mono bg-blue-50 text-blue-900 border border-blue-200 rounded"
                      >
                        <ImageIcon className="w-3 h-3" />
                        {a.name} ({formatBytes(a.sizeBytes)})
                        <button
                          type="button"
                          onClick={() => setAttachments((prev) => prev.filter((item) => item.id !== a.id))}
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    ))}
                    {contextPaths.map((p) => (
                      <span
                        key={p}
                        className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-mono bg-slate-100 text-slate-800 rounded"
                      >
                        <FileCode2 className="w-3 h-3" />
                        {p}
                        <button
                          type="button"
                          onClick={() => setContextPaths((prev) => prev.filter((item) => item !== p))}
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="flex items-center justify-between gap-2 pt-1">
              <span className="text-[10px] font-mono text-slate-500">
                {phaseLabel || (status?.configured ? `${model} · ready` : 'lokální fallback / rubric ready')}
              </span>
              <button
                type="button"
                disabled={isStreaming || !prompt.trim()}
                onClick={() => void handleSubmit()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-blue-700 disabled:bg-slate-300 rounded-xl shrink-0"
              >
                {isStreaming ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <ArrowUp className="w-3.5 h-3.5" />}
                {isStreaming ? 'Pracuji…' : mode === 'visual' ? 'Generovat SVG' : 'Odeslat'}
              </button>
            </div>
          </div>

          {/* Decisions API Rubric Score Card */}
          {(rubric || scoringRubric) && (
            <section className="bg-white border border-slate-200 rounded-2xl p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                  <Award className="w-4 h-4 text-emerald-700" />
                  Rubrika kvality
                </div>
                {rubric && (
                  <span className="text-xs font-mono font-bold text-slate-900">{rubric.total}/100</span>
                )}
              </div>
              {scoringRubric ? (
                <div className="text-[11px] text-slate-500">Vyhodnocuji přes Decisions API (gemini-decision-2)…</div>
              ) : (
                rubric && (
                  <>
                    <div className="text-[10px] font-mono text-slate-500">
                      Zdroj: {rubric.source} · jistota {Math.round(rubric.confidence * 100)} %
                      {rubric.safeToShipProbability !== null
                        ? ` · bezpečnost ${Math.round(rubric.safeToShipProbability * 100)} %`
                        : ''}
                    </div>
                    <div className="space-y-1.5">
                      {(
                        [
                          ['Bezpečnost', rubric.dimensions.security],
                          ['Úplnost', rubric.dimensions.completeness],
                          ['Akčnost', rubric.dimensions.actionability],
                          ['Podklady', rubric.dimensions.grounding],
                          ['Srozumitelnost', rubric.dimensions.clarity],
                        ] as Array<[string, number]>
                      ).map(([label, val]) => (
                        <div key={label} className="space-y-0.5">
                          <div className="flex justify-between text-[10px] text-slate-600">
                            <span>{label}</span>
                            <span className="font-mono">{val} %</span>
                          </div>
                          <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full ${val >= 75 ? 'bg-emerald-600' : 'bg-blue-600'}`}
                              style={{ width: `${Math.max(4, Math.min(100, val))}%` }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                    <div className="text-[11px] text-slate-600 pt-1">{rubric.notes.join(' ')}</div>
                  </>
                )
              )}
            </section>
          )}
        </div>

        {/* Right pane: Live Output, Thoughts, Tool Calls, SVG Preview, Saved Sessions */}
        <div className="lg:col-span-7 space-y-4 min-w-0">
          {errorMsg && (
            <div className="px-3.5 py-2.5 text-xs rounded-xl border border-amber-200 bg-amber-50 text-amber-900">
              {errorMsg}
            </div>
          )}
          {noticeMsg && (
            <div className="px-3.5 py-2.5 text-xs rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-900">
              {noticeMsg}
            </div>
          )}

          {/* SVG Vector Preview */}
          {svgOutput && svgDataUrl && (
            <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
              <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-semibold text-slate-900">Bezpečný vektorový SVG náhled</div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleDownloadSvg}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[10px] font-medium text-slate-700 border border-slate-300 bg-white rounded-md"
                  >
                    <Download className="w-3 h-3" />
                    SVG
                  </button>
                  {onCreateAsset && (
                    <button
                      type="button"
                      onClick={() => {
                        onCreateAsset({
                          path: `assets/diagram-${visualStyle}.svg`,
                          content: svgOutput,
                          description: 'Vektorový SVG diagram z Gemini Omni Studia',
                        });
                        setNoticeMsg(`Diagram uložen do ZIP jako assets/diagram-${visualStyle}.svg.`);
                      }}
                      className="px-2.5 py-1 text-[10px] font-semibold text-white bg-blue-700 rounded-md"
                    >
                      Přidat do ZIP
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void copyText('svg', svgOutput)}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[10px] text-slate-700 border border-slate-200 rounded-md"
                  >
                    {copiedKey === 'svg' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    Kód
                  </button>
                </div>
              </div>
              <div className="p-4 bg-slate-50/60 flex justify-center">
                <img
                  src={svgDataUrl}
                  alt="Vygenerovaný SVG diagram"
                  className="max-w-full h-auto rounded-lg border border-slate-200 bg-white"
                />
              </div>
            </section>
          )}

          {/* Streaming Answer & Proof-of-Work */}
          {(streamedAnswer || thoughts.length > 0 || toolTraces.length > 0) ? (
            <section className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
              {thoughts.length > 0 && (
                <div className="border border-slate-200 rounded-xl overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setShowThoughts((v) => !v)}
                    className="w-full px-3 py-2 bg-slate-50 flex items-center justify-between text-[11px] font-semibold text-slate-700"
                  >
                    <span>Postup myšlení &amp; plán ({thoughts.length})</span>
                    {showThoughts ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                  </button>
                  {showThoughts && (
                    <div className="p-3 space-y-2 text-[11px] text-slate-600 border-t border-slate-100">
                      {thoughts.map((t, idx) => (
                        <SafeMarkdownBlock key={idx} text={t} />
                      ))}
                    </div>
                  )}
                </div>
              )}

              {toolTraces.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                    Volané nástroje ({toolTraces.length})
                  </div>
                  {toolTraces.map((tr, i) => (
                    <div key={i} className="bg-slate-950 text-slate-200 rounded-lg p-2.5 text-[10px] font-mono overflow-x-auto">
                      <div className="text-emerald-400 mb-1">fn: {tr.name}</div>
                      <pre className="whitespace-pre-wrap break-words">
                        {JSON.stringify(tr.result, null, 2).slice(0, 700)}
                      </pre>
                    </div>
                  ))}
                </div>
              )}

              {streamedAnswer && (
                <div className="space-y-2 pt-1">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-900">Výstup</span>
                    <button
                      type="button"
                      onClick={() => void copyText('ans', streamedAnswer)}
                      className="inline-flex items-center gap-1 px-2 py-1 text-[10px] text-slate-700 border border-slate-200 rounded-md"
                    >
                      {copiedKey === 'ans' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                      Kopírovat
                    </button>
                  </div>
                  <SafeMarkdownBlock text={streamedAnswer} />
                </div>
              )}

              {groundingLinks.length > 0 && (
                <div className="pt-2 border-t border-slate-100 space-y-1">
                  <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                    Ověřené zdroje (Google Search)
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {groundingLinks.map((lnk) => (
                      <a
                        key={lnk.url}
                        href={lnk.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-2 py-1 text-[10px] text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-md"
                      >
                        <span className="truncate max-w-[220px]">{lnk.title}</span>
                        <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                      </a>
                    ))}
                  </div>
                </div>
              )}
            </section>
          ) : (
            <div className="bg-white border border-slate-200 rounded-2xl p-6 text-center space-y-2">
              <Sparkles className="w-5 h-5 text-slate-400 mx-auto" />
              <div className="text-xs font-semibold text-slate-900">
                Jednotný Omni-Studio pracovní prostor
              </div>
              <p className="text-[11px] text-slate-500 max-w-md mx-auto">
                Podporuje streaming thinking chat, Google Search grounding, multimodální přílohy (obrázky, PDF, audio), real-time volání OSINT/repo nástrojů, vektorové SVG diagramy a kalibrovanou rubriku <code className="font-mono text-[10px] bg-slate-100 px-1 py-0.5 rounded">gemini-decision-2</code>.
              </p>
              <div className="pt-1 flex flex-wrap justify-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setMode('research');
                    setPrompt('Porovnej zero-trust architekturu Caddy + AgentGateway vs Cloudflare Workers a navrhni prioritní hardening.');
                  }}
                  className="px-2.5 py-1 text-[11px] text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg"
                >
                  Ukázka Deep Research
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('visual');
                    setPrompt('Přehledové schéma toku požadavku: Prohlížeč → Caddy → Agent Core → PostgreSQL + Ollama.');
                  }}
                  className="px-2.5 py-1 text-[11px] text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg"
                >
                  Ukázka SVG Diagramu
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void runRubricScore(
                      'Zkontroluj konfiguraci projektu',
                      '### Bezpečnostní checklist\nZachovat RS256 JWKS, RBAC scope a SSRF filtraci veřejných IP. Spusťte `make test`.\n```yaml\nports: []\n```',
                      true,
                      true
                    )
                  }
                  className="px-2.5 py-1 text-[11px] text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg"
                >
                  Otestovat rubriku kvality
                </button>
              </div>
            </div>
          )}

          {/* Saved Sessions (PostgreSQL or local fallback) */}
          <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-100 flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-900">
                Uložené Omni relace ({sessions.length})
              </span>
              <span className="inline-flex items-center gap-1 text-[10px] font-mono text-slate-500">
                <Database className="w-3 h-3" />
                {dbSignedIn ? 'PostgreSQL' : 'lokálně'}
              </span>
            </div>
            {sessions.length === 0 ? (
              <div className="p-4 text-[11px] text-slate-500 text-center">
                Zatím žádné uložené relace.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {sessions.slice(0, 10).map((s) => (
                  <div key={s.id} className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-medium text-slate-900 truncate">{s.title}</div>
                      <div className="text-[10px] font-mono text-slate-500">
                        {s.mode} · {s.engine} · rubrika {s.rubricScore}/100
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleExportSession(s, 'md')}
                        className="px-2 py-1 text-[10px] text-slate-700 border border-slate-200 hover:bg-slate-50 rounded"
                      >
                        MD
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleExportSession(s, 'json')}
                        className="px-2 py-1 text-[10px] text-slate-700 border border-slate-200 hover:bg-slate-50 rounded"
                      >
                        JSON
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteSession(s.id)}
                        className="p-1 text-red-700 hover:bg-red-50 border border-red-200 rounded"
                        title="Smazat relaci"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
