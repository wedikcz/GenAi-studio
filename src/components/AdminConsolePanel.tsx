import {
  KeyRound,
  LockOpen,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserX,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { nexusFetch, type NexusUserProfile } from '../lib/apiClient';

interface AdminUserRow {
  id: number;
  uid: string;
  username: string;
  email: string;
  roles: string[];
  scopes: string[];
  isActive: boolean;
  failedAttempts: number;
  lockedUntil: string | null;
  activeSessions: number;
  createdAt: string;
}

interface AdminSessionRow {
  id: string;
  userId: number;
  username: string;
  email: string;
  familyId: string;
  userAgent: string;
  ipAddress: string;
  used: boolean;
  revoked: boolean;
  expiresAt: string;
  createdAt: string;
}

interface AdminAuditRow {
  id: number;
  userId: number | null;
  action: string;
  resource: string;
  outcome: string;
  ipAddress: string;
  createdAt: string;
}

interface AdminConsolePanelProps {
  user: NexusUserProfile | null;
  onGoToAuth: () => void;
  onSelfUpdated: () => Promise<void>;
}

const ROLE_OPTIONS = ['admin', 'operator', 'viewer'];
const SCOPE_OPTIONS = [
  'chat:read',
  'chat:write',
  'osint:run',
  'web3:read',
  'web3:sign',
  'mcp:read',
  'mcp:reprogram',
  'auth:rotate',
  'audit:read',
];

export function AdminConsolePanel({ user, onGoToAuth, onSelfUpdated }: AdminConsolePanelProps) {
  const isAdmin = Boolean(user?.roles.includes('admin'));

  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [sessions, setSessions] = useState<AdminSessionRow[]>([]);
  const [auditLogs, setAuditLogs] = useState<AdminAuditRow[]>([]);
  const [auditFilter, setAuditFilter] = useState<'all' | 'allow' | 'deny' | 'error'>('all');

  const [drafts, setDrafts] = useState<Record<number, { roles: string[]; scopes: string[] }>>({});
  const [expandedUserId, setExpandedUserId] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const loadAll = async (outcomeFilter: string = auditFilter) => {
    if (!user || !isAdmin) return;
    setLoading(true);
    try {
      const auditUrl =
        outcomeFilter === 'all'
          ? '/api/v10/admin/audit?limit=60'
          : `/api/v10/admin/audit?outcome=${encodeURIComponent(outcomeFilter)}&limit=60`;
      const [uRes, sRes, aRes] = await Promise.all([
        nexusFetch('/api/v10/admin/users'),
        nexusFetch('/api/v10/admin/sessions'),
        nexusFetch(auditUrl),
      ]);
      if (uRes.ok) {
        const d = (await uRes.json()) as { users: AdminUserRow[] };
        setUsers(d.users || []);
        const nextDrafts: Record<number, { roles: string[]; scopes: string[] }> = {};
        for (const u of d.users || []) {
          nextDrafts[u.id] = { roles: [...u.roles], scopes: [...u.scopes] };
        }
        setDrafts(nextDrafts);
      }
      if (sRes.ok) {
        const d = (await sRes.json()) as { sessions: AdminSessionRow[] };
        setSessions(d.sessions || []);
      }
      if (aRes.ok) {
        const d = (await aRes.json()) as { logs: AdminAuditRow[] };
        setAuditLogs(d.logs || []);
      }
    } catch {
      setFeedback({ kind: 'err', text: 'Nepodařilo se načíst administrační data z PostgreSQL.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (user && isAdmin) {
      void loadAll(auditFilter);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.uid, isAdmin, auditFilter]);

  const toggleDraftItem = (userId: number, field: 'roles' | 'scopes', item: string) => {
    setDrafts((prev) => {
      const cur = prev[userId];
      if (!cur) return prev;
      const list = cur[field].includes(item)
        ? cur[field].filter((x) => x !== item)
        : [...cur[field], item];
      return { ...prev, [userId]: { ...cur, [field]: list } };
    });
  };

  const handleSaveUser = async (target: AdminUserRow) => {
    const draft = drafts[target.id];
    if (!draft) return;
    setBusyKey(`save-${target.id}`);
    setFeedback(null);
    try {
      const resp = await nexusFetch(`/api/v10/admin/users/${target.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ roles: draft.roles, scopes: draft.scopes }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        setFeedback({ kind: 'err', text: data.error || `HTTP ${resp.status}` });
        return;
      }
      setFeedback({ kind: 'ok', text: `Oprávnění uživatele ${target.username} uložena.` });
      await loadAll();
      if (target.uid === user?.uid) {
        await onSelfUpdated();
      }
    } finally {
      setBusyKey(null);
    }
  };

  const handleToggleActive = async (target: AdminUserRow) => {
    setBusyKey(`active-${target.id}`);
    setFeedback(null);
    try {
      const resp = await nexusFetch(`/api/v10/admin/users/${target.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !target.isActive }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        setFeedback({ kind: 'err', text: data.error || `HTTP ${resp.status}` });
        return;
      }
      setFeedback({
        kind: 'ok',
        text: target.isActive
          ? `Účet ${target.username} deaktivován a relace revokovány.`
          : `Účet ${target.username} znovu aktivován.`,
      });
      await loadAll();
    } finally {
      setBusyKey(null);
    }
  };

  const handleUnlockUser = async (target: AdminUserRow) => {
    setBusyKey(`unlock-${target.id}`);
    setFeedback(null);
    try {
      const resp = await nexusFetch(`/api/v10/admin/users/${target.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ unlock: true }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        setFeedback({ kind: 'err', text: data.error || `HTTP ${resp.status}` });
        return;
      }
      setFeedback({ kind: 'ok', text: `Zámek účtu ${target.username} zrušen.` });
      await loadAll();
    } finally {
      setBusyKey(null);
    }
  };

  const handleRevokeUserSessions = async (target: AdminUserRow) => {
    setBusyKey(`revoke-user-${target.id}`);
    setFeedback(null);
    try {
      const resp = await nexusFetch(`/api/v10/admin/users/${target.id}/revoke-all`, {
        method: 'POST',
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        setFeedback({ kind: 'err', text: data.error || `HTTP ${resp.status}` });
        return;
      }
      setFeedback({
        kind: 'ok',
        text: `Revokováno ${data.revokedCount ?? 0} aktivních relací pro ${target.username}.`,
      });
      await loadAll();
      if (target.uid === user?.uid) {
        await onSelfUpdated();
      }
    } finally {
      setBusyKey(null);
    }
  };

  const handleRevokeSingleSession = async (sessionId: string) => {
    setBusyKey(`sess-${sessionId}`);
    setFeedback(null);
    try {
      const resp = await nexusFetch(`/api/v10/admin/sessions/${encodeURIComponent(sessionId)}`, {
        method: 'DELETE',
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        setFeedback({ kind: 'err', text: data.error || `HTTP ${resp.status}` });
        return;
      }
      setFeedback({ kind: 'ok', text: `Relace ${sessionId.slice(0, 8)}… revokována.` });
      await loadAll();
    } finally {
      setBusyKey(null);
    }
  };

  if (!user) {
    return (
      <div className="bg-white border border-slate-200 rounded-md p-6 space-y-3">
        <div className="flex items-start gap-2.5">
          <KeyRound className="w-4 h-4 text-blue-700 mt-0.5 shrink-0" />
          <div className="space-y-1">
            <h2 className="text-xs font-bold text-slate-900">
              Správa rolí a relací vyžaduje přihlášení správce
            </h2>
            <p className="text-xs text-slate-600">
              Přihlaste se účtem s rolí <code className="font-mono">admin</code> v záložce Auth &amp; JWT.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onGoToAuth}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-md"
        >
          <KeyRound className="w-3.5 h-3.5" />
          Přejít na přihlášení
        </button>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="bg-white border border-amber-200 rounded-md p-5 flex items-start gap-2.5 text-xs text-amber-900">
        <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
        <div>
          <div className="font-bold">403 RBAC — vyžadována role admin</div>
          <p className="mt-0.5 text-amber-800">
            Jste přihlášen jako <code className="font-mono">{user.username}</code> s rolemi{' '}
            <code className="font-mono">{user.roles.join(', ')}</code>. Endpointy{' '}
            <code className="font-mono">/api/v10/admin/*</code> jsou přístupné pouze pro správce.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4 min-w-0">
      <div className="bg-white border border-slate-200 rounded-md px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs text-slate-700">
          <strong className="text-slate-900">Admin RBAC konzole</strong> · {users.length} účtů ·{' '}
          {sessions.filter((s) => !s.revoked && !s.used).length} aktivních relací
        </div>
        <button
          type="button"
          onClick={() => void loadAll()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Obnovit z DB
        </button>
      </div>

      {feedback && (
        <div
          className={`p-2.5 rounded-md border text-xs flex items-start gap-2 ${
            feedback.kind === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          {feedback.kind === 'ok' ? (
            <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-emerald-700" />
          ) : (
            <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-red-700" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* 1. Users & RBAC */}
      <section className="bg-white border border-slate-200 rounded-md overflow-hidden min-w-0">
        <div className="px-3.5 py-2 border-b border-slate-100 bg-slate-50 text-xs font-semibold text-slate-900">
          1. Uživatelé, role a scopes (ochrana proti uzamčení posledního admina)
        </div>
        <div className="divide-y divide-slate-200">
          {users.map((u) => {
            const draft = drafts[u.id] ?? { roles: u.roles, scopes: u.scopes };
            const isLocked = Boolean(u.lockedUntil && new Date(u.lockedUntil).getTime() > Date.now());
            const isExpanded = expandedUserId === u.id;
            const dirty =
              JSON.stringify([...draft.roles].sort()) !== JSON.stringify([...u.roles].sort()) ||
              JSON.stringify([...draft.scopes].sort()) !== JSON.stringify([...u.scopes].sort());

            return (
              <div key={u.id} className="p-3.5 space-y-2.5 min-w-0">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-mono font-bold text-slate-900">{u.username}</span>
                      <span className="text-[11px] text-slate-500 break-all">{u.email}</span>
                      {!u.isActive && (
                        <span className="text-[10px] font-mono px-1.5 py-0.5 bg-red-50 text-red-700 border border-red-200 rounded">
                          DEAKTIVOVÁN
                        </span>
                      )}
                      {isLocked && (
                        <span className="text-[10px] font-mono px-1.5 py-0.5 bg-amber-50 text-amber-800 border border-amber-200 rounded">
                          UZAMČEN ({u.failedAttempts} chyb)
                        </span>
                      )}
                      <span className="text-[10px] font-mono text-slate-500">
                        {u.activeSessions} aktiv. relací
                      </span>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {isLocked && (
                      <button
                        type="button"
                        disabled={busyKey === `unlock-${u.id}`}
                        onClick={() => void handleUnlockUser(u)}
                        className="inline-flex items-center gap-1 px-2 py-1 text-[10px] font-medium text-amber-900 bg-amber-50 border border-amber-200 hover:bg-amber-100 rounded"
                      >
                        <LockOpen className="w-3 h-3" />
                        Odemknout
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={busyKey === `revoke-user-${u.id}`}
                      onClick={() => void handleRevokeUserSessions(u)}
                      className="inline-flex items-center gap-1 px-2 py-1 text-[10px] font-medium text-red-700 bg-red-50 border border-red-200 hover:bg-red-100 rounded"
                    >
                      <Trash2 className="w-3 h-3" />
                      Revokovat relace
                    </button>
                    <button
                      type="button"
                      disabled={busyKey === `active-${u.id}`}
                      onClick={() => void handleToggleActive(u)}
                      className="inline-flex items-center gap-1 px-2 py-1 text-[10px] font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded"
                    >
                      {u.isActive ? <UserX className="w-3 h-3" /> : <UserCheck className="w-3 h-3" />}
                      {u.isActive ? 'Deaktivovat' : 'Aktivovat'}
                    </button>
                  </div>
                </div>

                {/* Role toggles */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                      Role:
                    </span>
                    {ROLE_OPTIONS.map((role) => (
                      <label key={role} className="inline-flex items-center gap-1 text-[11px] font-mono text-slate-800 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={draft.roles.includes(role)}
                          onChange={() => toggleDraftItem(u.id, 'roles', role)}
                          className="rounded border-slate-300"
                        />
                        {role}
                      </label>
                    ))}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setExpandedUserId(isExpanded ? null : u.id)}
                      className="text-[11px] text-blue-700 hover:underline"
                    >
                      {isExpanded ? 'Skrýt scopes' : `Upravit scopes (${draft.scopes.length})`}
                    </button>
                    {dirty && (
                      <button
                        type="button"
                        disabled={busyKey === `save-${u.id}`}
                        onClick={() => void handleSaveUser(u)}
                        className="px-2.5 py-1 text-[11px] font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded"
                      >
                        Uložit změny
                      </button>
                    )}
                  </div>
                </div>

                {isExpanded && (
                  <div className="pt-2 border-t border-slate-100 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-1.5">
                    {SCOPE_OPTIONS.map((scope) => (
                      <label key={scope} className="inline-flex items-center gap-1.5 text-[10px] font-mono text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={draft.scopes.includes(scope)}
                          onChange={() => toggleDraftItem(u.id, 'scopes', scope)}
                          className="rounded border-slate-300"
                        />
                        {scope}
                      </label>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
          {users.length === 0 && (
            <div className="p-4 text-xs text-slate-500">Zatím nejsou načteni žádní uživatelé.</div>
          )}
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* 2. Global Sessions */}
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-md overflow-hidden min-w-0">
          <div className="px-3.5 py-2 border-b border-slate-100 bg-slate-50 text-xs font-semibold text-slate-900">
            2. Globální seznam relací ({sessions.length})
          </div>
          <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
            {sessions.map((s) => (
              <div key={s.id} className="px-3.5 py-2 flex items-center justify-between gap-2 min-w-0">
                <div className="min-w-0 flex-1">
                  <div className={`text-[10px] font-mono truncate ${s.revoked ? 'text-red-500 line-through' : s.used ? 'text-slate-400' : 'text-slate-900'}`}>
                    {s.username} · {s.id.slice(0, 8)}… · {s.revoked ? 'REVOKED' : s.used ? 'USED' : 'ACTIVE'}
                  </div>
                  <div className="text-[10px] text-slate-500 truncate">
                    {s.ipAddress || 'unknown IP'} · {s.familyId}
                  </div>
                </div>
                {!s.revoked && (
                  <button
                    type="button"
                    disabled={busyKey === `sess-${s.id}`}
                    onClick={() => void handleRevokeSingleSession(s.id)}
                    className="shrink-0 px-2 py-0.5 text-[10px] font-medium text-red-700 bg-red-50 border border-red-200 hover:bg-red-100 rounded"
                  >
                    Revokovat
                  </button>
                )}
              </div>
            ))}
            {sessions.length === 0 && (
              <div className="p-4 text-xs text-slate-500">Žádné relace v databázi.</div>
            )}
          </div>
        </section>

        {/* 3. Filterable Audit Log */}
        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-md overflow-hidden min-w-0">
          <div className="px-3.5 py-2 border-b border-slate-100 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-900">3. Audit log ({auditLogs.length})</span>
            <div className="flex items-center gap-1">
              {(['all', 'allow', 'deny', 'error'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setAuditFilter(f)}
                  className={`px-1.5 py-0.5 text-[10px] font-mono rounded ${
                    auditFilter === f ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>
          </div>
          <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
            {auditLogs.map((l) => (
              <div key={l.id} className="px-3 py-1.5 flex items-center justify-between gap-2 text-[10px] font-mono">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-slate-900">{l.action}</div>
                  <div className="truncate text-slate-500">{l.resource}</div>
                </div>
                <span
                  className={`shrink-0 ${
                    l.outcome === 'allow'
                      ? 'text-emerald-700'
                      : l.outcome === 'deny'
                        ? 'text-red-700'
                        : 'text-amber-700'
                  }`}
                >
                  {l.outcome}
                </span>
              </div>
            ))}
            {auditLogs.length === 0 && (
              <div className="p-4 text-xs text-slate-500">Žádné záznamy pro zvolený filtr.</div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
