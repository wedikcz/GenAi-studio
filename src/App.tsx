import {
  Activity,
  Command,
  Cpu,
  Download,
  FileCode2,
  Film,
  FolderGit2,
  Image as ImageIcon,
  LayoutGrid,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Rocket,
  Search,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { type ComponentType, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArchitectAiView,
  type ReasoningMessage,
  type StudioLaunchTask,
  type StudioRunSummary,
} from './components/ArchitectAiView';
import { ArchitectureView } from './components/ArchitectureView';
import { AuthLabView } from './components/AuthLabView';
import { BrainView } from './components/BrainView';
import { DeployView } from './components/DeployView';
import { FileExplorerView } from './components/FileExplorerView';
import { OverviewView } from './components/OverviewView';
import { ALL_PROJECT_FILES, PROJECT_ROOT_NAME } from './data/projectManifest';
import type { ProjectFile } from './data/types';
import {
  getNexusAuthState,
  nexusFetch,
  tryRefreshNexusSession,
  type NexusUserProfile,
} from './lib/apiClient';
import { buildZipBlob, computeArchiveStats } from './utils/archive';
import { SLASH_HELPERS } from './utils/frontierMediaEngine';
import { AUTONOMOUS_SQUADS, type AutonomousSquadDef } from './utils/manusStudioHelpers';
import { BUILTIN_WORKFLOWS, type WorkflowGraphDef } from './utils/superAgentEngine';
import { validateProjectFiles } from './utils/workbench';

type ActiveTab = 'ai' | 'files' | 'architecture' | 'brain' | 'auth' | 'deploy' | 'overview';

const OVERRIDES_STORAGE_KEY = 'autonomous-ship-file-overrides-v1';
const CUSTOM_FILES_STORAGE_KEY = 'autonomous-ship-custom-files-v1';
const AI_HISTORY_STORAGE_KEY = 'autonomous-ship-ai-history-v1';
const STUDIO_RUNS_KEY = 'nexus-v10-studio-runs-v1';

const WORKBENCH_NAV_ITEMS: Array<{
  id: ActiveTab;
  label: string;
  icon: ComponentType<{ className?: string }>;
}> = [
  { id: 'ai', label: 'GenAI Studio', icon: Sparkles },
  { id: 'files', label: 'Soubory & Diff', icon: FileCode2 },
  { id: 'architecture', label: 'Architektura', icon: FolderGit2 },
  { id: 'brain', label: 'Open-GenAI Brain', icon: Cpu },
  { id: 'auth', label: 'Auth & OSINT Lab', icon: ShieldCheck },
  { id: 'deploy', label: 'Nasazení & Env', icon: Rocket },
  { id: 'overview', label: 'Technický přehled', icon: LayoutGrid },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('ai');
  const [selectedFilePath, setSelectedFilePath] = useState<string>('docker-compose.yml');
  const [aiContextPath, setAiContextPath] = useState<string>('');
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [commandQuery, setCommandQuery] = useState('');
  const [isDownloading, setIsDownloading] = useState(false);
  const [downloadFeedback, setDownloadFeedback] = useState<string | null>(null);
  const [customEnvContent, setCustomEnvContent] = useState<string | null>(null);
  const [includeEnvInZip, setIncludeEnvInZip] = useState(false);
  const [nexusUser, setNexusUser] = useState<NexusUserProfile | null>(() => getNexusAuthState().user);
  const [dbSyncStatus, setDbSyncStatus] = useState<'local' | 'synced' | 'syncing' | 'error'>('local');
  const [pendingTask, setPendingTask] = useState<StudioLaunchTask | null>(null);
  const [selectedRunSignal, setSelectedRunSignal] = useState<{ id: string | null; nonce: number } | null>(null);
  const [studioWorkflows, setStudioWorkflows] = useState<WorkflowGraphDef[]>(BUILTIN_WORKFLOWS);
  const saveTimersRef = useRef<Record<string, number>>({});

  const [studioRuns, setStudioRuns] = useState<StudioRunSummary[]>(() => {
    try {
      const raw = window.localStorage.getItem(STUDIO_RUNS_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed.slice(0, 12).map((r: StudioRunSummary) => ({
        id: String(r.id),
        prompt: String(r.prompt || ''),
        workflowName: String(r.workflowName || 'SuperAgent'),
        rlScoreFinal: Number(r.rlScoreFinal || 0),
        createdAt: String(r.createdAt || ''),
      }));
    } catch {
      return [];
    }
  });

  const [overrides, setOverrides] = useState<Record<string, string>>(() => {
    try {
      const raw = window.localStorage.getItem(OVERRIDES_STORAGE_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  });

  const [customFiles, setCustomFiles] = useState<ProjectFile[]>(() => {
    try {
      const raw = window.localStorage.getItem(CUSTOM_FILES_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });

  const [aiMessages, setAiMessages] = useState<ReasoningMessage[]>(() => {
    try {
      const raw = window.localStorage.getItem(AI_HISTORY_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(OVERRIDES_STORAGE_KEY, JSON.stringify(overrides));
    } catch {
      // Storage full or disabled
    }
  }, [overrides]);

  useEffect(() => {
    try {
      window.localStorage.setItem(CUSTOM_FILES_STORAGE_KEY, JSON.stringify(customFiles));
    } catch {
      // Storage full or disabled
    }
  }, [customFiles]);

  useEffect(() => {
    try {
      window.localStorage.setItem(AI_HISTORY_STORAGE_KEY, JSON.stringify(aiMessages.slice(-30)));
    } catch {
      // Storage full or disabled
    }
  }, [aiMessages]);

  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 'k') {
        ev.preventDefault();
        setCommandOpen((prev) => !prev);
      } else if (ev.key === 'Escape' && commandOpen) {
        setCommandOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [commandOpen]);

  const allFiles = useMemo(() => [...ALL_PROJECT_FILES, ...customFiles], [customFiles]);

  const stats = useMemo(
    () => computeArchiveStats(allFiles, overrides),
    [allFiles, overrides]
  );

  const envTemplate = useMemo(
    () => ALL_PROJECT_FILES.find((f) => f.path === '.env.example')?.content ?? '',
    []
  );

  const composeOriginal = useMemo(
    () => ALL_PROJECT_FILES.find((f) => f.path === 'docker-compose.yml')?.content ?? '',
    []
  );

  const currentBifrostJson = useMemo(
    () =>
      overrides['config/bifrost/config.json'] ??
      ALL_PROJECT_FILES.find((f) => f.path === 'config/bifrost/config.json')?.content ??
      '{}',
    [overrides]
  );

  const validationIssues = useMemo(
    () =>
      validateProjectFiles(
        ALL_PROJECT_FILES,
        overrides,
        customFiles,
        includeEnvInZip ? customEnvContent : null
      ),
    [overrides, customFiles, includeEnvInZip, customEnvContent]
  );

  const showTransientBanner = (text: string) => {
    setDownloadFeedback(text);
    window.setTimeout(() => setDownloadFeedback(null), 3200);
  };

  const pullWorkspaceFromDb = useCallback(async (silent = false) => {
    if (!getNexusAuthState().accessToken) return;
    setDbSyncStatus('syncing');
    try {
      const resp = await nexusFetch('/api/v10/workspace');
      if (!resp.ok) {
        setDbSyncStatus('error');
        if (!silent) showTransientBanner('Nepodařilo se načíst workspace z PostgreSQL.');
        return;
      }
      const data = (await resp.json()) as {
        overrides?: Record<string, string>;
        customFiles?: ProjectFile[];
      };
      const dbOverrides = data.overrides && typeof data.overrides === 'object' ? data.overrides : {};
      const dbPlugins = Array.isArray(data.customFiles) ? data.customFiles : [];
      const hasDbData = Object.keys(dbOverrides).length > 0 || dbPlugins.length > 0;
      if (hasDbData || !silent) {
        setOverrides(dbOverrides);
        setCustomFiles(dbPlugins);
      }
      setDbSyncStatus('synced');
      if (!silent) {
        showTransientBanner(
          `Načteno z PostgreSQL: ${Object.keys(dbOverrides).length} úprav, ${dbPlugins.length} pluginů.`
        );
      }
    } catch {
      setDbSyncStatus('error');
      if (!silent) showTransientBanner('Síťová chyba při načítání z PostgreSQL.');
    }
  }, []);

  const pushWorkspaceToDb = useCallback(
    async (nextOverrides?: Record<string, string>, nextCustomFiles?: ProjectFile[]) => {
      if (!getNexusAuthState().accessToken) return;
      setDbSyncStatus('syncing');
      try {
        const resp = await nexusFetch('/api/v10/workspace/sync', {
          method: 'POST',
          body: JSON.stringify({
            overrides: nextOverrides ?? overrides,
            customFiles: (nextCustomFiles ?? customFiles).map((cf) => ({
              path: cf.path,
              description: cf.description,
              content: (nextOverrides ?? overrides)[cf.path] ?? cf.content,
              executable: Boolean(cf.executable),
            })),
          }),
        });
        if (!resp.ok) {
          setDbSyncStatus('error');
          showTransientBanner('Uložení workspace do PostgreSQL selhalo.');
          return;
        }
        const data = (await resp.json()) as { syncedOverrides: number; syncedPlugins: number };
        setDbSyncStatus('synced');
        showTransientBanner(
          `Uloženo do PostgreSQL (${data.syncedOverrides} úprav, ${data.syncedPlugins} pluginů).`
        );
      } catch {
        setDbSyncStatus('error');
        showTransientBanner('Síťová chyba při ukládání do PostgreSQL.');
      }
    },
    [overrides, customFiles]
  );

  // Silent session hydration on app boot (only calls refresh if HttpOnly cookie exists)
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const existing = getNexusAuthState();
        if (existing.user && existing.accessToken) {
          if (active) {
            setNexusUser(existing.user);
            await pullWorkspaceFromDb(true);
          }
          return;
        }
        const stResp = await fetch('/api/v10/auth/status');
        if (!stResp.ok || !active) return;
        const st = (await stResp.json()) as { hasRefreshCookie?: boolean };
        if (st.hasRefreshCookie) {
          const ok = await tryRefreshNexusSession();
          if (ok && active) {
            const refreshed = getNexusAuthState();
            setNexusUser(refreshed.user);
            await pullWorkspaceFromDb(true);
          }
        }
      } catch {
        // Offline or DB unreachable; keep localStorage mode silently
      }
    })();
    return () => {
      active = false;
      for (const id of Object.values(saveTimersRef.current)) {
        window.clearTimeout(id);
      }
    };
  }, [pullWorkspaceFromDb]);

  const handleAuthChange = useCallback(
    (nextUser: NexusUserProfile | null) => {
      setNexusUser(nextUser);
      if (nextUser) {
        void pullWorkspaceFromDb(true);
      } else {
        setDbSyncStatus('local');
      }
    },
    [pullWorkspaceFromDb]
  );

  const scheduleOverrideDbSync = (path: string, content: string | null) => {
    if (!getNexusAuthState().accessToken) return;
    const prevTimer = saveTimersRef.current[path];
    if (prevTimer) window.clearTimeout(prevTimer);
    setDbSyncStatus('syncing');
    saveTimersRef.current[path] = window.setTimeout(() => {
      delete saveTimersRef.current[path];
      void (async () => {
        try {
          const resp =
            content === null
              ? await nexusFetch(`/api/v10/workspace/override?path=${encodeURIComponent(path)}`, {
                  method: 'DELETE',
                })
              : await nexusFetch('/api/v10/workspace/override', {
                  method: 'PUT',
                  body: JSON.stringify({ path, content }),
                });
          setDbSyncStatus(resp.ok ? 'synced' : 'error');
        } catch {
          setDbSyncStatus('error');
        }
      })();
    }, 550);
  };

  const handleUpdateFile = (path: string, newContent: string) => {
    const original = ALL_PROJECT_FILES.find((f) => f.path === path)?.content;
    const reverted = original !== undefined && newContent === original;
    setOverrides((prev) => {
      if (reverted) {
        const next = { ...prev };
        delete next[path];
        return next;
      }
      return { ...prev, [path]: newContent };
    });
    scheduleOverrideDbSync(path, reverted ? null : newContent);
  };

  const handleResetFile = (path: string) => {
    setOverrides((prev) => {
      const next = { ...prev };
      delete next[path];
      return next;
    });
    scheduleOverrideDbSync(path, null);
  };

  const handleResetAll = () => {
    setOverrides({});
    setCustomFiles([]);
    setIncludeEnvInZip(false);
    setCustomEnvContent(null);
    if (getNexusAuthState().accessToken) {
      setDbSyncStatus('syncing');
      void nexusFetch('/api/v10/workspace/reset', { method: 'POST' })
        .then((r) => setDbSyncStatus(r.ok ? 'synced' : 'error'))
        .catch(() => setDbSyncStatus('error'));
    }
    showTransientBanner('Všechny úpravy a přidané pluginy byly obnoveny na výchozí stav.');
  };

  const handleCreatePlugin = (plugin: { path: string; content: string; description: string }) => {
    const newFile: ProjectFile = {
      path: plugin.path,
      category: 'mcp-runner',
      language: 'python',
      description: plugin.description,
      content: plugin.content,
    };
    setCustomFiles((prev) => {
      const filtered = prev.filter((f) => f.path !== plugin.path);
      return [...filtered, newFile];
    });
    setOverrides((prev) => {
      const next = { ...prev };
      delete next[plugin.path];
      return next;
    });
    if (getNexusAuthState().accessToken) {
      setDbSyncStatus('syncing');
      void nexusFetch('/api/v10/workspace/plugin', {
        method: 'POST',
        body: JSON.stringify({
          path: plugin.path,
          description: plugin.description,
          content: plugin.content,
          executable: false,
        }),
      })
        .then((r) => setDbSyncStatus(r.ok ? 'synced' : 'error'))
        .catch(() => setDbSyncStatus('error'));
    }
    showTransientBanner(`Plugin ${plugin.path} přidán do projektu a ZIP archivu.`);
  };

  const handleDeleteCustomFile = (path: string) => {
    setCustomFiles((prev) => prev.filter((f) => f.path !== path));
    setOverrides((prev) => {
      const next = { ...prev };
      delete next[path];
      return next;
    });
    setSelectedFilePath('docker-compose.yml');
    if (getNexusAuthState().accessToken) {
      setDbSyncStatus('syncing');
      void nexusFetch(`/api/v10/workspace/plugin?path=${encodeURIComponent(path)}`, {
        method: 'DELETE',
      })
        .then((r) => setDbSyncStatus(r.ok ? 'synced' : 'error'))
        .catch(() => setDbSyncStatus('error'));
    }
  };

  const handleOpenExplorer = (path?: string) => {
    if (path) setSelectedFilePath(path);
    setActiveTab('files');
    setMobileMenuOpen(false);
    window.scrollTo(0, 0);
  };

  const handleAskAiAboutFile = (path: string) => {
    setAiContextPath(path);
    setActiveTab('ai');
    setMobileMenuOpen(false);
    window.scrollTo(0, 0);
  };

  const handleSaveEnvToZip = (content: string, include: boolean) => {
    setCustomEnvContent(content);
    setIncludeEnvInZip(include);
  };

  const handleDownloadZip = async () => {
    if (isDownloading) return;
    setIsDownloading(true);
    setDownloadFeedback(null);
    try {
      const extraFiles = [
        ...customFiles.map((cf) => ({
          path: cf.path,
          content: overrides[cf.path] ?? cf.content,
          executable: cf.executable,
        })),
        ...(includeEnvInZip && customEnvContent ? [{ path: '.env', content: customEnvContent }] : []),
      ];
      const blob = await buildZipBlob(ALL_PROJECT_FILES, overrides, extraFiles);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${PROJECT_ROOT_NAME}.zip`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showTransientBanner(
        `Stažen ${PROJECT_ROOT_NAME}.zip (${ALL_PROJECT_FILES.length + extraFiles.length} souborů).`
      );
    } catch (err) {
      setDownloadFeedback(
        err instanceof Error ? err.message : 'Nepodařilo se vytvořit ZIP archiv.'
      );
    } finally {
      setIsDownloading(false);
    }
  };

  const selectTab = (tab: ActiveTab) => {
    setActiveTab(tab);
    setMobileMenuOpen(false);
    window.scrollTo(0, 0);
  };

  const handleNewTask = () => {
    setActiveTab('ai');
    setSelectedRunSignal({ id: null, nonce: Date.now() });
    setMobileMenuOpen(false);
    window.scrollTo(0, 0);
  };

  const handleLaunchSquadFromSidebar = (squad: AutonomousSquadDef) => {
    setPendingTask({
      id: `squad_${squad.id}_${Date.now()}`,
      prompt: squad.prompt,
      workflowId: squad.workflowId,
      rlIterations: squad.rlIterations,
      targetComputerTab: squad.targetComputerTab,
    });
    setActiveTab('ai');
    setMobileMenuOpen(false);
    window.scrollTo(0, 0);
  };

  const handleSelectRunFromSidebar = (runId: string) => {
    setActiveTab('ai');
    setSelectedRunSignal({ id: runId, nonce: Date.now() });
    setMobileMenuOpen(false);
    window.scrollTo(0, 0);
  };

  const activeNavMeta = WORKBENCH_NAV_ITEMS.find((item) => item.id === activeTab) ?? WORKBENCH_NAV_ITEMS[0];

  const renderSidebarInner = (isMobileDrawer: boolean) => (
    <div className="flex flex-col h-full bg-white text-slate-900">
      {/* Brand + Collapse Header */}
      <div className="h-12 px-3.5 border-b border-slate-200 flex items-center justify-between gap-2 shrink-0">
        <button
          type="button"
          onClick={handleNewTask}
          className="text-sm font-bold tracking-tight text-slate-900 whitespace-nowrap truncate focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded"
        >
          Autonomous Ship
        </button>
        <button
          type="button"
          onClick={() => (isMobileDrawer ? setMobileMenuOpen(false) : setSidebarOpen(false))}
          aria-label={isMobileDrawer ? 'Zavřít boční panel' : 'Sbalit boční panel'}
          className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors"
        >
          {isMobileDrawer ? <X className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
        </button>
      </div>

      {/* Scrollable Navigation Sections */}
      <div className="flex-1 overflow-y-auto px-3 py-3 space-y-5">
        {/* Primary CTA: New Task + AI Media Studio */}
        <div className="space-y-1.5">
          <button
            type="button"
            onClick={handleNewTask}
            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Nový úkol</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setPendingTask({
                id: `media_${Date.now()}`,
                prompt: 'Autonomous Ship v10 Zero-Key AI Architecture',
                workflowId: 'wf_video_factory',
                rlIterations: 2,
                targetComputerTab: 'video',
                mediaSubTab: 'image',
              });
              setActiveTab('ai');
              setMobileMenuOpen(false);
            }}
            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-[11px] font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg transition-colors whitespace-nowrap"
          >
            <ImageIcon className="w-3.5 h-3.5" />
            <span>AI Obrázky &amp; Video Export</span>
          </button>
        </div>

        {/* One-Click Autonomous Squads */}
        <div>
          <div className="px-2 mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Autonomní týmy
          </div>
          <div className="space-y-0.5">
            {AUTONOMOUS_SQUADS.map((sq) => (
              <button
                key={sq.id}
                type="button"
                onClick={() => handleLaunchSquadFromSidebar(sq)}
                className="w-full text-left px-2.5 py-1.5 rounded-md hover:bg-slate-100 transition-colors group"
              >
                <div className="text-xs font-medium text-slate-800 group-hover:text-blue-700 truncate">
                  {sq.title}
                </div>
                <div className="text-[10px] text-slate-500 truncate">{sq.subtitle}</div>
              </button>
            ))}
          </div>
        </div>

        {/* Recent GenAI Runs */}
        {studioRuns.length > 0 && (
          <div>
            <div className="px-2 mb-1.5 flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              <span>Nedávné úkoly</span>
              <span className="font-mono text-slate-400">{studioRuns.length}</span>
            </div>
            <div className="space-y-0.5">
              {studioRuns.slice(0, 5).map((run) => (
                <button
                  key={run.id}
                  type="button"
                  onClick={() => handleSelectRunFromSidebar(run.id)}
                  className="w-full text-left px-2.5 py-1.5 rounded-md hover:bg-slate-100 transition-colors"
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="text-[11px] font-medium text-slate-800 truncate">
                      {run.prompt || run.workflowName}
                    </span>
                    <span className="text-[10px] font-mono text-blue-700 shrink-0">
                      {run.rlScoreFinal}/10
                    </span>
                  </div>
                  <div className="text-[10px] text-slate-400 truncate">{run.workflowName}</div>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Workbench Modules */}
        <div>
          <div className="px-2 mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Workbench
          </div>
          <nav aria-label="Hlavní navigace" className="space-y-0.5">
            {WORKBENCH_NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => selectTab(item.id)}
                  className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    isActive
                      ? 'bg-blue-50 text-blue-700'
                      : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <Icon className={`w-3.5 h-3.5 shrink-0 ${isActive ? 'text-blue-700' : 'text-slate-400'}`} />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>
      </div>

      {/* Quiet Workspace Status Footer */}
      <div className="px-3.5 py-2.5 border-t border-slate-200 text-[11px] text-slate-500 flex items-center justify-between gap-2 shrink-0">
        <span className="inline-flex items-center gap-1.5 truncate">
          <Activity className="w-3 h-3 text-slate-400 shrink-0" />
          <span className="truncate">
            {dbSyncStatus === 'synced'
              ? 'PostgreSQL OK'
              : dbSyncStatus === 'syncing'
              ? 'Ukládám…'
              : dbSyncStatus === 'error'
              ? 'Chyba synchronizace'
              : 'Lokální režim'}
          </span>
        </span>
        <span className="font-mono text-slate-600 shrink-0">{allFiles.length} soub.</span>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900">
      {/* Desktop Collapsible Sidebar */}
      {sidebarOpen && (
        <aside
          aria-label="Boční panel"
          className="hidden lg:block w-64 shrink-0 border-r border-slate-200 bg-white sticky top-0 h-screen"
        >
          {renderSidebarInner(false)}
        </aside>
      )}

      {/* Mobile Slide-Over Sidebar Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/35 backdrop-blur-[1px]"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside
            aria-label="Mobilní boční panel"
            className="relative z-10 w-72 max-w-[82vw] h-full shadow-xl border-r border-slate-200 bg-white"
          >
            {renderSidebarInner(true)}
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 min-w-0 flex flex-col min-h-screen">
        {/* Compact Manus Top Bar */}
        <header className="sticky top-0 z-30 h-12 bg-white/95 backdrop-blur border-b border-slate-200 px-3 sm:px-5 flex items-center justify-between gap-3">
          {/* Left: Sidebar Toggle + Concise Breadcrumb */}
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen((v) => !v)}
              aria-label={sidebarOpen ? 'Skrýt boční panel' : 'Zobrazit boční panel'}
              className="hidden lg:inline-flex p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors shrink-0"
            >
              {sidebarOpen ? (
                <PanelLeftClose className="w-4 h-4" />
              ) : (
                <PanelLeftOpen className="w-4 h-4" />
              )}
            </button>

            <button
              type="button"
              aria-label={mobileMenuOpen ? 'Zavřít navigaci' : 'Otevřít navigaci'}
              aria-expanded={mobileMenuOpen}
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="lg:hidden p-1.5 text-slate-700 hover:text-slate-900 rounded-md border border-slate-200 shrink-0"
            >
              <Menu className="w-4 h-4" />
            </button>

            {!sidebarOpen && (
              <button
                type="button"
                onClick={handleNewTask}
                className="hidden sm:inline-block text-xs font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
              >
                Autonomous Ship
              </button>
            )}

            <span className="text-xs text-slate-400 hidden sm:inline">/</span>
            <span className="text-xs font-semibold text-slate-800 truncate">
              {activeNavMeta.label}
            </span>
            {activeTab === 'files' && (
              <span className="hidden md:inline text-[11px] font-mono text-slate-500 truncate">
                · {selectedFilePath}
              </span>
            )}
          </div>

          {/* Right: Command Palette + Quick Action + Primary Download CTA */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setCommandOpen(true)}
              aria-label="Otevřít pomocníky Cmd+K"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <Command className="w-3 h-3 text-slate-500" />
              <span className="hidden sm:inline">Pomocníci</span>
              <span className="hidden md:inline text-[10px] font-mono text-slate-400">⌘K</span>
            </button>
            {activeTab !== 'ai' && (
              <button
                type="button"
                onClick={handleNewTask}
                className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                <Sparkles className="w-3 h-3 text-blue-700" />
                <span>GenAI Studio</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleDownloadZip}
              disabled={isDownloading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:bg-blue-400 rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-1"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{isDownloading ? 'Balím…' : 'Stáhnout .zip'}</span>
            </button>
          </div>
        </header>

        {/* Transient confirmation banner */}
        {downloadFeedback && (
          <div role="status" className="bg-slate-900 text-white text-[11px] py-1.5 px-4 text-center">
            {downloadFeedback}
          </div>
        )}

        {/* Main Workspace */}
        <main className="flex-1 w-full max-w-[1600px] mx-auto px-3 sm:px-5 py-4">
          {activeTab === 'overview' && (
            <OverviewView
              stats={stats}
              customFileCount={customFiles.length}
              issues={validationIssues}
              isDownloading={isDownloading}
              hasCustomEnv={includeEnvInZip && Boolean(customEnvContent)}
              workflows={studioWorkflows}
              onDownloadZip={handleDownloadZip}
              onOpenExplorer={handleOpenExplorer}
              onNavigateTab={(tab) => selectTab(tab)}
              onLaunchTask={(task) => {
                setPendingTask({
                  id: `task_${Date.now()}`,
                  prompt: task.prompt,
                  workflowId: task.workflowId,
                  rlIterations: task.rlIterations,
                });
                selectTab('ai');
              }}
            />
          )}

          {activeTab === 'files' && (
            <FileExplorerView
              baseFiles={ALL_PROJECT_FILES}
              customFiles={customFiles}
              selectedPath={selectedFilePath}
              overrides={overrides}
              issues={validationIssues}
              onSelectPath={setSelectedFilePath}
              onUpdateFile={handleUpdateFile}
              onResetFile={handleResetFile}
              onResetAll={handleResetAll}
              onCreatePlugin={handleCreatePlugin}
              onDeleteCustomFile={handleDeleteCustomFile}
              onDownloadZip={handleDownloadZip}
              onAskAiAboutFile={handleAskAiAboutFile}
              dbSyncStatus={dbSyncStatus}
              dbSignedIn={Boolean(nexusUser)}
              onPullFromDb={() => void pullWorkspaceFromDb(false)}
              onPushToDb={() => void pushWorkspaceToDb()}
            />
          )}

          {activeTab === 'architecture' && (
            <ArchitectureView
              customFiles={customFiles}
              onOpenFile={(p) => handleOpenExplorer(p)}
            />
          )}

          {activeTab === 'brain' && (
            <BrainView
              currentBifrostJson={currentBifrostJson}
              onApplyBifrostConfig={(json, mode) => {
                handleUpdateFile('config/bifrost/config.json', json);
                showTransientBanner(
                  `Konfigurace Open-GenAI Brain (režim ${mode}) uložena do config/bifrost/config.json.`
                );
              }}
              onOpenDiff={(path) => handleOpenExplorer(path)}
            />
          )}

          {activeTab === 'auth' && (
            <AuthLabView
              onOpenFile={(p) => handleOpenExplorer(p)}
              onAuthChange={handleAuthChange}
            />
          )}

          {activeTab === 'deploy' && (
            <DeployView
              envTemplate={envTemplate}
              composeOriginal={composeOriginal}
              includeEnvInZip={includeEnvInZip}
              issues={validationIssues}
              onSaveEnvToZip={handleSaveEnvToZip}
              onApplyComposeOverride={(patched) => handleUpdateFile('docker-compose.yml', patched)}
              onOpenFile={(p) => handleOpenExplorer(p)}
            />
          )}

          {activeTab === 'ai' && (
            <ArchitectAiView
              files={allFiles}
              baseFiles={ALL_PROJECT_FILES}
              customFiles={customFiles}
              overrides={overrides}
              initialContextPath={aiContextPath}
              pendingTask={pendingTask}
              selectedRunSignal={selectedRunSignal}
              dbSignedIn={Boolean(nexusUser)}
              messages={aiMessages}
              onMessagesChange={setAiMessages}
              onApplyCodeToFile={(path, code) => {
                handleUpdateFile(path, code);
                showTransientBanner(`Změna ze SuperAgent Studia aplikována do ${path}.`);
              }}
              onCreatePlugin={handleCreatePlugin}
              onDeletePlugin={handleDeleteCustomFile}
              onOpenFileInDiff={(path) => handleOpenExplorer(path)}
              onWorkflowsChange={setStudioWorkflows}
              onRunsChange={setStudioRuns}
              onClearPendingTask={() => setPendingTask(null)}
            />
          )}
        </main>

        {/* Quiet minimal footer */}
        <footer className="border-t border-slate-200 bg-white mt-auto">
          <div className="max-w-[1600px] mx-auto px-3 sm:px-5 py-2.5 flex flex-wrap items-center justify-between gap-3 text-[11px] text-slate-500">
            <span>Autonomous Ship v10 · Manus GenAI Studio</span>
            <a
              href="/api/archive.zip"
              download={`${PROJECT_ROOT_NAME}.zip`}
              className="text-slate-700 hover:text-blue-700 font-medium underline underline-offset-2"
            >
              Přímé stažení {PROJECT_ROOT_NAME}.zip
            </a>
          </div>
        </footer>
      </div>

      {/* Global Cmd+K Frontier Quick Helper Modal */}
      {commandOpen && (
        <div className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] px-4">
          <div
            className="fixed inset-0 bg-slate-900/40 backdrop-blur-[1px]"
            onClick={() => setCommandOpen(false)}
          />
          <div
            role="dialog"
            aria-label="Globální paleta pomocníků"
            className="relative z-10 w-full max-w-xl bg-white border border-slate-200 rounded-2xl shadow-2xl overflow-hidden"
          >
            <div className="flex items-center gap-2 px-3.5 py-2.5 border-b border-slate-200">
              <Search className="w-4 h-4 text-slate-400 shrink-0" />
              <input
                type="text"
                autoFocus
                aria-label="Hledat pomocníka nebo příkaz"
                value={commandQuery}
                onChange={(e) => setCommandQuery(e.target.value)}
                placeholder="Hledat /image, /video, /osint, generátor, modul…"
                className="flex-1 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none"
              />
              <button
                type="button"
                aria-label="Zavřít paletu pomocníků"
                onClick={() => setCommandOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 rounded"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="max-h-[58vh] overflow-y-auto p-2.5 space-y-3">
              {/* Quick Media & Zip Actions */}
              <div>
                <div className="px-2 mb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Vizuály, Video &amp; Export
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setPendingTask({
                        id: `cmd_img_${Date.now()}`,
                        prompt: 'Autonomous Ship v10 Zero-Key AI Architecture',
                        workflowId: 'wf_video_factory',
                        rlIterations: 2,
                        targetComputerTab: 'video',
                        mediaSubTab: 'image',
                      });
                      setActiveTab('ai');
                      setCommandOpen(false);
                    }}
                    className="flex items-center gap-2 text-left px-2.5 py-2 rounded-lg hover:bg-blue-50 text-xs text-slate-800 border border-slate-100"
                  >
                    <ImageIcon className="w-3.5 h-3.5 text-blue-700 shrink-0" />
                    <span className="truncate font-medium">AI Generátor obrázků (PNG/WebP/SVG)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPendingTask({
                        id: `cmd_vid_${Date.now()}`,
                        prompt: 'Zero-Key Autonomous AI Video Export',
                        workflowId: 'wf_video_factory',
                        rlIterations: 2,
                        targetComputerTab: 'video',
                        mediaSubTab: 'video',
                      });
                      setActiveTab('ai');
                      setCommandOpen(false);
                    }}
                    className="flex items-center gap-2 text-left px-2.5 py-2 rounded-lg hover:bg-blue-50 text-xs text-slate-800 border border-slate-100"
                  >
                    <Film className="w-3.5 h-3.5 text-blue-700 shrink-0" />
                    <span className="truncate font-medium">Video Factory (WebM/MP4/SRT/ZIP)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPendingTask({
                        id: `cmd_asm_${Date.now()}`,
                        prompt: 'All-Visions Assembler & Smart Reprogrammer (RL s rollbackem)',
                        workflowId: 'wf_self_improve_assemble',
                        rlIterations: 3,
                        targetComputerTab: 'assembler',
                      });
                      setActiveTab('ai');
                      setCommandOpen(false);
                    }}
                    className="sm:col-span-2 flex items-center gap-2 text-left px-2.5 py-2 rounded-lg hover:bg-blue-50 text-xs text-slate-800 border border-slate-100"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-blue-700 shrink-0" />
                    <span className="truncate font-medium">
                      Frontier Multi-Evolution Arena · Smart Reprogrammer &amp; Assembler
                    </span>
                  </button>
                </div>
              </div>

              {/* Slash Helpers */}
              <div>
                <div className="px-2 mb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Frontier příkazy
                </div>
                <div className="space-y-1">
                  {SLASH_HELPERS.filter(
                    (h) =>
                      !commandQuery.trim() ||
                      `${h.command} ${h.label} ${h.description}`
                        .toLowerCase()
                        .includes(commandQuery.trim().toLowerCase())
                  ).map((h) => (
                    <button
                      key={h.command}
                      type="button"
                      onClick={() => {
                        setPendingTask({
                          id: `cmd_${Date.now()}`,
                          prompt: `${h.template}Autonomous Ship v10`,
                          workflowId: h.workflowId,
                          rlIterations: 2,
                          targetComputerTab: h.targetComputerTab,
                          mediaSubTab: h.command === '/image' ? 'image' : h.command === '/video' ? 'video' : undefined,
                        });
                        setActiveTab('ai');
                        setCommandOpen(false);
                      }}
                      className="w-full flex items-center justify-between gap-3 text-left px-2.5 py-1.5 rounded-lg hover:bg-slate-100"
                    >
                      <div className="min-w-0">
                        <span className="text-[11px] font-mono font-bold text-blue-700 mr-2">{h.command}</span>
                        <span className="text-xs font-medium text-slate-800">{h.label}</span>
                        <div className="text-[10px] text-slate-500 truncate">{h.description}</div>
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Workbench Jump */}
              <div>
                <div className="px-2 mb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Workbench moduly
                </div>
                <div className="flex flex-wrap gap-1.5 px-1">
                  {WORKBENCH_NAV_ITEMS.filter(
                    (item) =>
                      !commandQuery.trim() ||
                      item.label.toLowerCase().includes(commandQuery.trim().toLowerCase())
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        selectTab(item.id);
                        setCommandOpen(false);
                      }}
                      className="px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-slate-100 hover:bg-blue-50 hover:text-blue-700 rounded-md"
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
