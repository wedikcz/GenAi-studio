import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Database,
  Download,
  FileDiff,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { FILE_CATEGORIES } from '../data/projectManifest';
import type { FileCategory, ProjectFile } from '../data/types';
import { countLines, filterProjectFiles, formatBytes, getEffectiveContent } from '../utils/archive';
import { buildFullPatch, computeUnifiedDiff, type ValidationIssue } from '../utils/workbench';
import { McpPluginModal } from './McpPluginModal';

interface FileExplorerViewProps {
  baseFiles: ProjectFile[];
  customFiles: ProjectFile[];
  selectedPath: string;
  overrides: Record<string, string>;
  issues: ValidationIssue[];
  onSelectPath: (path: string) => void;
  onUpdateFile: (path: string, newContent: string) => void;
  onResetFile: (path: string) => void;
  onResetAll: () => void;
  onCreatePlugin: (plugin: { path: string; content: string; description: string }) => void;
  onDeleteCustomFile: (path: string) => void;
  onDownloadZip: () => void;
  onAskAiAboutFile: (path: string) => void;
  dbSyncStatus?: 'local' | 'synced' | 'syncing' | 'error';
  dbSignedIn?: boolean;
  onPullFromDb?: () => void;
  onPushToDb?: () => void;
}

type EditorMode = 'preview' | 'edit' | 'diff';

export function FileExplorerView({
  baseFiles,
  customFiles,
  selectedPath,
  overrides,
  issues,
  onSelectPath,
  onUpdateFile,
  onResetFile,
  onResetAll,
  onCreatePlugin,
  onDeleteCustomFile,
  onDownloadZip,
  onAskAiAboutFile,
  dbSyncStatus = 'local',
  dbSignedIn = false,
  onPullFromDb,
  onPushToDb,
}: FileExplorerViewProps) {
  const [category, setCategory] = useState<FileCategory | 'all'>('all');
  const [onlyModified, setOnlyModified] = useState(false);
  const [query, setQuery] = useState('');
  const [mode, setMode] = useState<EditorMode>('preview');
  const [showIssues, setShowIssues] = useState(false);
  const [showPluginModal, setShowPluginModal] = useState(false);
  const [confirmResetAll, setConfirmResetAll] = useState(false);
  const [copied, setCopied] = useState(false);

  const allFiles = useMemo(() => [...baseFiles, ...customFiles], [baseFiles, customFiles]);
  const customPathSet = useMemo(() => new Set(customFiles.map((f) => f.path)), [customFiles]);

  const modifiedPaths = useMemo(() => {
    const set = new Set<string>();
    for (const f of baseFiles) {
      if (getEffectiveContent(f, overrides) !== f.content) set.add(f.path);
    }
    for (const cf of customFiles) {
      set.add(cf.path);
    }
    return set;
  }, [baseFiles, customFiles, overrides]);

  const filtered = useMemo(() => {
    const base = filterProjectFiles(allFiles, category, query);
    return onlyModified ? base.filter((f) => modifiedPaths.has(f.path)) : base;
  }, [allFiles, category, query, onlyModified, modifiedPaths]);

  const activeFile = useMemo(() => {
    const exact = allFiles.find((f) => f.path === selectedPath);
    if (exact) return exact;
    return filtered[0] ?? allFiles[0];
  }, [allFiles, filtered, selectedPath]);

  const effectiveContent = activeFile ? getEffectiveContent(activeFile, overrides) : '';
  const isCustom = activeFile ? customPathSet.has(activeFile.path) : false;
  const isModified = activeFile ? isCustom || effectiveContent !== activeFile.content : false;
  const lineCount = countLines(effectiveContent);
  const byteSize = new TextEncoder().encode(effectiveContent).length;

  const activeDiff = useMemo(() => {
    if (!activeFile) return null;
    if (isCustom) {
      return computeUnifiedDiff('', effectiveContent, activeFile.path);
    }
    return computeUnifiedDiff(activeFile.content, effectiveContent, activeFile.path);
  }, [activeFile, effectiveContent, isCustom]);

  const issuesByPath = useMemo(() => {
    const map = new Map<string, ValidationIssue[]>();
    for (const issue of issues) {
      const list = map.get(issue.path) ?? [];
      list.push(issue);
      map.set(issue.path, list);
    }
    return map;
  }, [issues]);

  const errorCount = issues.filter((i) => i.severity === 'error').length;
  const warningCount = issues.filter((i) => i.severity === 'warning').length;

  const handleCopy = async () => {
    try {
      const text = mode === 'diff' && activeDiff?.unifiedPatch ? activeDiff.unifiedPatch : effectiveContent;
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard blocked
    }
  };

  const handleDownloadSingle = () => {
    if (!activeFile) return;
    const blob = new Blob([effectiveContent], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = activeFile.path.split('/').pop() || 'file.txt';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleExportPatch = () => {
    const patch = buildFullPatch(baseFiles, overrides, customFiles);
    if (!patch) return;
    const blob = new Blob([patch + '\n'], { type: 'text/x-diff;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'autonomous-ship-changes.patch';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleResetAllClick = () => {
    if (!confirmResetAll) {
      setConfirmResetAll(true);
      window.setTimeout(() => setConfirmResetAll(false), 3500);
      return;
    }
    onResetAll();
    setConfirmResetAll(false);
    setOnlyModified(false);
  };

  return (
    <div className="space-y-3">
      {/* Compact IDE command strip */}
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-0.5 p-0.5 bg-slate-100 border border-slate-200/80 rounded-lg max-w-full overflow-x-auto">
            {FILE_CATEGORIES.map((cat) => {
              const active = category === cat.id && !onlyModified;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => {
                    setCategory(cat.id);
                    setOnlyModified(false);
                  }}
                  className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                    active
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {cat.shortLabel}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setOnlyModified((v) => !v)}
              className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                onlyModified
                  ? 'bg-amber-100 text-amber-900'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Změněné ({modifiedPaths.size})
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <div className="relative w-48 sm:w-52">
              <label htmlFor="file-search" className="sr-only">
                Hledat v názvech a obsahu souborů
              </label>
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="file-search"
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Hledat cestu nebo kód…"
                className="w-full pl-8 pr-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <button
              type="button"
              onClick={() => setShowIssues((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium rounded-md border transition-colors whitespace-nowrap ${
                errorCount > 0
                  ? 'bg-red-50 text-red-800 border-red-200 hover:bg-red-100'
                  : warningCount > 0
                    ? 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100'
                    : 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
              }`}
            >
              {errorCount > 0 || warningCount > 0 ? (
                <AlertTriangle className="w-3.5 h-3.5" />
              ) : (
                <CheckCircle2 className="w-3.5 h-3.5" />
              )}
              <span>
                Kontrola: {errorCount} chyb · {warningCount} var.
              </span>
            </button>

            <button
              type="button"
              onClick={() => setShowPluginModal(true)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-md whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Nový plugin
            </button>

            <span
              title={
                dbSignedIn
                  ? 'Změny souborů a pluginy se automaticky ukládají do PostgreSQL'
                  : 'Přihlaste se v Auth Lab pro trvalou synchronizaci do PostgreSQL'
              }
              className={`inline-flex items-center gap-1 px-2 py-1.5 text-[10px] font-mono rounded-md border whitespace-nowrap ${
                !dbSignedIn
                  ? 'bg-slate-50 text-slate-600 border-slate-200'
                  : dbSyncStatus === 'synced'
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    : dbSyncStatus === 'syncing'
                      ? 'bg-blue-50 text-blue-800 border-blue-200'
                      : 'bg-amber-50 text-amber-800 border-amber-200'
              }`}
            >
              <Database className="w-3 h-3" />
              {!dbSignedIn
                ? 'Lokální'
                : dbSyncStatus === 'synced'
                  ? 'PG sync'
                  : dbSyncStatus === 'syncing'
                    ? 'Ukládám…'
                    : 'PG chyba'}
            </span>

            {dbSignedIn && onPullFromDb && onPushToDb && (
              <>
                <button
                  type="button"
                  onClick={onPullFromDb}
                  className="px-2 py-1.5 text-[10px] font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md whitespace-nowrap"
                >
                  Načíst z DB
                </button>
                <button
                  type="button"
                  onClick={onPushToDb}
                  className="px-2 py-1.5 text-[10px] font-medium text-blue-800 bg-blue-50 border border-blue-200 hover:bg-blue-100 rounded-md whitespace-nowrap"
                >
                  Uložit do DB
                </button>
              </>
            )}

            {modifiedPaths.size > 0 && (
              <>
                <button
                  type="button"
                  onClick={handleExportPatch}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-md whitespace-nowrap"
                >
                  <FileDiff className="w-3.5 h-3.5" />
                  Export .patch
                </button>
                <button
                  type="button"
                  onClick={handleResetAllClick}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium rounded-md border whitespace-nowrap ${
                    confirmResetAll
                      ? 'bg-red-700 text-white border-red-700'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  {confirmResetAll ? 'Potvrdit reset vše?' : 'Obnovit vše'}
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Expandable pre-flight validation drawer */}
      {showIssues && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-3.5 py-2 border-b border-slate-100 bg-slate-50 flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-900">
              Výsledky kontroly syntaxe a konzistence ({issues.length})
            </span>
            <button
              type="button"
              onClick={() => setShowIssues(false)}
              className="text-slate-500 hover:text-slate-900 text-[11px]"
            >
              Skrýt
            </button>
          </div>
          {issues.length === 0 ? (
            <div className="px-3.5 py-3 text-xs text-emerald-800 bg-emerald-50/40">
              Všechny kontrolované soubory JSON, YAML, Makefile i bootstrap.sh prošly bez chyb.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 max-h-44 overflow-y-auto workbench-scroll">
              {issues.map((issue) => (
                <button
                  key={issue.id}
                  type="button"
                  onClick={() => {
                    if (allFiles.some((f) => f.path === issue.path)) {
                      onSelectPath(issue.path);
                    }
                  }}
                  className="w-full text-left px-3.5 py-2 hover:bg-slate-50 flex flex-wrap items-center gap-2 text-xs"
                >
                  <span
                    className={`font-mono text-[10px] font-semibold uppercase ${
                      issue.severity === 'error' ? 'text-red-700' : 'text-amber-700'
                    }`}
                  >
                    {issue.severity === 'error' ? 'CHYBA' : 'VAR.'}
                  </span>
                  <span className="font-mono text-slate-900 font-medium">
                    {issue.path}
                    {issue.line ? `:${issue.line}` : ''}
                  </span>
                  <span className="text-slate-600">{issue.message}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Main two-pane compact IDE explorer */}
      <div className="grid grid-cols-1 lg:grid-cols-12 bg-white border border-slate-200 rounded-lg overflow-hidden min-h-[600px] lg:h-[calc(100vh-148px)]">
        {/* File tree sidebar */}
        <aside className="lg:col-span-4 xl:col-span-3 border-b lg:border-b-0 lg:border-r border-slate-200 flex flex-col max-h-[240px] lg:max-h-none min-h-0">
          <div className="px-3 py-2 border-b border-slate-100 bg-slate-50/70 flex items-center justify-between text-[11px] text-slate-500 shrink-0">
            <span className="font-medium">Soubory projektu</span>
            <span className="font-mono tabular-nums">{filtered.length} / {allFiles.length}</span>
          </div>

          <div className="overflow-y-auto workbench-scroll flex-1 divide-y divide-slate-100">
            {filtered.length === 0 ? (
              <div className="p-5 text-center space-y-1.5">
                <p className="text-xs font-medium text-slate-700">Žádný soubor neodpovídá filtru</p>
                <button
                  type="button"
                  onClick={() => {
                    setCategory('all');
                    setQuery('');
                    setOnlyModified(false);
                  }}
                  className="text-[11px] font-medium text-blue-700 hover:text-blue-900 underline"
                >
                  Zrušit filtry
                </button>
              </div>
            ) : (
              filtered.map((file) => {
                const isSelected = activeFile?.path === file.path;
                const fileModified = modifiedPaths.has(file.path);
                const fileIssues = issuesByPath.get(file.path) ?? [];
                const hasError = fileIssues.some((i) => i.severity === 'error');
                const hasWarn = fileIssues.length > 0 && !hasError;
                return (
                  <button
                    key={file.path}
                    type="button"
                    onClick={() => {
                      onSelectPath(file.path);
                      if (mode === 'diff' && !modifiedPaths.has(file.path)) {
                        setMode('preview');
                      }
                    }}
                    className={`w-full text-left px-3 py-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-600 ${
                      isSelected
                        ? 'bg-blue-50/80 text-blue-900'
                        : 'hover:bg-slate-50 text-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className={`font-mono text-[11px] truncate ${isSelected ? 'font-semibold text-blue-800' : 'text-slate-900'}`}>
                        {file.path}
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0 font-mono text-[10px]">
                        {hasError && <span className="text-red-700 font-semibold">ERR</span>}
                        {hasWarn && <span className="text-amber-700 font-semibold">!</span>}
                        {customPathSet.has(file.path) ? (
                          <span className="text-emerald-700 font-semibold">NEW</span>
                        ) : fileModified ? (
                          <span className="text-amber-700 font-semibold">M</span>
                        ) : null}
                      </div>
                    </div>
                    <p className="text-[10px] text-slate-500 truncate mt-0.5">{file.description}</p>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* Code viewer / editor / diff pane */}
        <section className="lg:col-span-8 xl:col-span-9 flex flex-col min-w-0 min-h-0">
          {activeFile ? (
            <>
              <div className="px-3 py-2 border-b border-slate-200 bg-slate-50/80 flex flex-wrap items-center justify-between gap-2 shrink-0">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="font-mono text-xs font-semibold text-slate-900 truncate">
                      {activeFile.path}
                    </h2>
                    {isCustom && <span className="text-[10px] font-mono font-semibold text-emerald-700">nový plugin</span>}
                    {!isCustom && isModified && (
                      <span className="text-[10px] font-mono text-amber-700">
                        upraveno (+{activeDiff?.added ?? 0} / -{activeDiff?.removed ?? 0})
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-500 truncate">
                    {activeFile.language} · <span className="font-mono tabular-nums">{lineCount}</span> řádků ·{' '}
                    <span className="font-mono tabular-nums">{formatBytes(byteSize)}</span>
                    {activeFile.executable ? ' · chmod 0755' : ''}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  {/* Segmented Preview / Edit / Diff switcher */}
                  <div className="flex items-center gap-0.5 p-0.5 bg-slate-200/70 rounded-md">
                    {([
                      { id: 'preview', label: 'Náhled' },
                      { id: 'edit', label: 'Upravit' },
                      { id: 'diff', label: 'Diff' },
                    ] as const).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setMode(tab.id)}
                        className={`px-2.5 py-1 text-[11px] font-medium rounded whitespace-nowrap ${
                          mode === tab.id
                            ? 'bg-slate-900 text-white'
                            : 'text-slate-700 hover:text-slate-900'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={() => onAskAiAboutFile(activeFile.path)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-blue-700 bg-white border border-blue-200 hover:bg-blue-50 rounded-md whitespace-nowrap"
                  >
                    <Sparkles className="w-3 h-3" />
                    AI
                  </button>

                  {isCustom ? (
                    <button
                      type="button"
                      onClick={() => {
                        onDeleteCustomFile(activeFile.path);
                        setMode('preview');
                      }}
                      className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-red-700 bg-white border border-red-200 hover:bg-red-50 rounded-md whitespace-nowrap"
                    >
                      <Trash2 className="w-3 h-3" />
                      Smazat
                    </button>
                  ) : (
                    isModified && (
                      <button
                        type="button"
                        onClick={() => {
                          onResetFile(activeFile.path);
                          if (mode === 'diff') setMode('preview');
                        }}
                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md whitespace-nowrap"
                      >
                        <RotateCcw className="w-3 h-3" />
                        Obnovit
                      </button>
                    )
                  )}

                  <button
                    type="button"
                    onClick={handleCopy}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md whitespace-nowrap"
                  >
                    {copied ? <Check className="w-3 h-3 text-emerald-700" /> : <Copy className="w-3 h-3" />}
                    {copied ? 'OK' : 'Kopírovat'}
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadSingle}
                    aria-label="Stáhnout tento soubor"
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md whitespace-nowrap"
                  >
                    <Download className="w-3 h-3" />
                    Soubor
                  </button>
                </div>
              </div>

              {/* Per-file validation notice */}
              {(issuesByPath.get(activeFile.path) ?? []).length > 0 && (
                <div className="px-3 py-1.5 bg-amber-50 border-b border-amber-200 text-[11px] text-amber-900 space-y-0.5 shrink-0">
                  {(issuesByPath.get(activeFile.path) ?? []).map((iss) => (
                    <div key={iss.id} className="flex items-center gap-1.5">
                      <AlertTriangle className={`w-3 h-3 shrink-0 ${iss.severity === 'error' ? 'text-red-700' : 'text-amber-700'}`} />
                      <span className="font-mono font-semibold">
                        {iss.line ? `ř.${iss.line}` : iss.code}:
                      </span>
                      <span>{iss.message}</span>
                    </div>
                  ))}
                </div>
              )}

              {/* Content area */}
              {mode === 'edit' ? (
                <textarea
                  aria-label={`Editor souboru ${activeFile.path}`}
                  value={effectiveContent}
                  onChange={(e) => onUpdateFile(activeFile.path, e.target.value)}
                  spellCheck={false}
                  className="flex-1 w-full min-h-[420px] p-3.5 font-mono text-xs leading-5 bg-slate-950 text-slate-100 focus:outline-none resize-none workbench-scroll"
                />
              ) : mode === 'diff' ? (
                <div className="flex-1 min-h-[420px] overflow-auto bg-slate-950 text-slate-100 workbench-scroll">
                  {activeDiff && activeDiff.hasChanges ? (
                    <div className="font-mono text-xs leading-5 py-2">
                      <div className="px-3 py-1.5 text-[11px] text-slate-400 border-b border-slate-800 flex items-center justify-between">
                        <span>--- a/{activeFile.path} · +++ b/{activeFile.path}</span>
                        <span className="tabular-nums">
                          <span className="text-emerald-400">+{activeDiff.added}</span>{' '}
                          <span className="text-rose-400">-{activeDiff.removed}</span>
                        </span>
                      </div>
                      {activeDiff.lines.map((line, idx) => (
                        <div
                          key={idx}
                          className={`flex px-2 whitespace-pre ${
                            line.type === 'added'
                              ? 'bg-emerald-950/60 text-emerald-200'
                              : line.type === 'removed'
                                ? 'bg-rose-950/60 text-rose-200'
                                : 'text-slate-300'
                          }`}
                        >
                          <span className="w-9 pr-2 text-right text-slate-600 select-none shrink-0 tabular-nums">
                            {line.oldLine ?? ''}
                          </span>
                          <span className="w-9 pr-2 text-right text-slate-600 select-none shrink-0 tabular-nums">
                            {line.newLine ?? ''}
                          </span>
                          <span className="w-4 select-none shrink-0 text-center">
                            {line.type === 'added' ? '+' : line.type === 'removed' ? '-' : ' '}
                          </span>
                          <span>{line.content || ' '}</span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="p-8 text-center space-y-2">
                      <p className="text-xs font-medium text-slate-300">
                        Žádné změny oproti výchozímu souboru v archivu
                      </p>
                      <button
                        type="button"
                        onClick={() => setMode('edit')}
                        className="text-xs text-blue-400 hover:text-blue-300 underline"
                      >
                        Otevřít editor pro úpravy
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="flex-1 min-h-[420px] overflow-auto bg-slate-950 text-slate-100 workbench-scroll">
                  <div className="flex text-xs font-mono leading-5 py-3">
                    <div
                      aria-hidden="true"
                      className="select-none text-right pr-3 pl-3 text-slate-600 border-r border-slate-800/80 tabular-nums shrink-0"
                    >
                      {Array.from({ length: lineCount }, (_, idx) => (
                        <div key={idx}>{idx + 1}</div>
                      ))}
                    </div>
                    <pre className="pl-3 pr-5 flex-1 whitespace-pre text-slate-100">
                      <code>{effectiveContent}</code>
                    </pre>
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="p-10 text-center text-xs text-slate-500">
              Vyberte soubor ze seznamu vlevo.
            </div>
          )}
        </section>
      </div>

      {showPluginModal && (
        <McpPluginModal
          existingPaths={allFiles.map((f) => f.path)}
          onClose={() => setShowPluginModal(false)}
          onCreatePlugin={(plugin) => {
            onCreatePlugin(plugin);
            onSelectPath(plugin.path);
            setMode('preview');
          }}
        />
      )}
    </div>
  );
}
