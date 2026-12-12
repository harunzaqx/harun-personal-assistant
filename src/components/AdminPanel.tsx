import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, CloudDownload, Download, HardDrive, ShieldAlert, Unlock, Upload, UserCheck, UserX } from 'lucide-react';
import { useVault } from '../context/VaultContext';
import { SoundFX } from '../utils/soundfx';
import { fetchWithTimeout, isJsonResponse } from '../utils/safeWeb';
import { SecurityAuthEngine } from '../utils/SecurityAuthEngine';
import { getPublicSupabaseBridge, resolveCloudConnectorConfig } from '../utils/cloudStorage';

interface AdminUserRow {
  id: string;
  fullName: string;
  username: string;
  email: string;
  role: 'owner' | 'member';
  status: 'approved' | 'pending' | 'rejected' | 'suspended';
  noteToHarun: string;
  storageQuotaMb: number;
  failedAttempts: number;
  lockedUntil: number;
  createdAt: string;
}

export const AdminPanel: React.FC = () => {
  const { user, vault, token, refreshPendingCount } = useVault();
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncingQueue, setSyncingQueue] = useState(false);
  const [adminError, setAdminError] = useState('');
  const [adminInfo, setAdminInfo] = useState('');
  const [quotaMap, setQuotaMap] = useState<Record<string, number>>({});
  const importSyncInputRef = useRef<HTMLInputElement | null>(null);

  const resolvedCloud = resolveCloudConnectorConfig(vault?.finance?.cloudConnectors);
  const fallbackBridge = getPublicSupabaseBridge();
  const activeSupabaseUrl = resolvedCloud.supabaseConfigured
    ? resolvedCloud.supabaseUrl
    : fallbackBridge?.supabaseUrl || '';
  const activeSupabaseKey = resolvedCloud.supabaseConfigured
    ? resolvedCloud.supabaseAnonKey
    : fallbackBridge?.supabaseAnonKey || '';
  const hasSupabaseSync = Boolean(activeSupabaseUrl && activeSupabaseKey);

  const loadUsers = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setAdminError('');
    try {
      const res = await fetchWithTimeout('/api/admin/users', {
        headers: { Authorization: `Bearer ${token}` },
        timeoutMs: 8000,
      });
      if (res.ok && isJsonResponse(res)) {
        const json = (await res.json()) as { users: AdminUserRow[] };
        setUsers(json.users);
        const q: Record<string, number> = {};
        json.users.forEach((u) => {
          q[u.id] = u.storageQuotaMb || 250;
        });
        setQuotaMap(q);
      } else if (token.startsWith('local_') || !isJsonResponse(res)) {
        const localRows: AdminUserRow[] = SecurityAuthEngine.getLocalUsers().map((u) => ({
          id: u.id,
          fullName: u.fullName,
          username: u.username,
          email: u.email,
          role: u.role,
          status: u.status,
          noteToHarun: u.noteToHarun || '',
          storageQuotaMb: u.storageQuotaMb,
          failedAttempts: u.failedAttempts || 0,
          lockedUntil: u.lockedUntil || 0,
          createdAt: u.createdAt,
        }));
        setUsers(localRows);
      } else {
        setAdminError('Failed to load user directory.');
      }
    } catch {
      setAdminError('Network timeout while loading user directory.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  if (user?.role !== 'owner') {
    return (
      <div className="glass-panel rounded-2xl p-8 text-center">
        <ShieldAlert className="w-10 h-10 text-rose-400 mx-auto mb-3" />
        <h2 className="font-display text-lg font-bold">Supreme Owner Access Only</h2>
        <p className="text-sm text-slate-400 mt-1">This console is restricted exclusively to Harun.</p>
      </div>
    );
  }

  const sendDecision = async (targetUserId: string, action: 'approve' | 'reject' | 'suspend' | 'unlock' | 'quota') => {
    if (!token) return;
    SoundFX.click();
    setAdminError('');
    setAdminInfo('');
    const nextQuota = Math.max(50, quotaMap[targetUserId] || 250);
    const nextStatus =
      action === 'approve'
        ? 'approved'
        : action === 'reject'
        ? 'rejected'
        : action === 'suspend'
        ? 'suspended'
        : null;

    try {
      const res = await fetchWithTimeout('/api/admin/decision', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          targetUserId,
          action,
          storageQuotaMb: nextQuota,
        }),
        timeoutMs: 8000,
      });
      if (!res.ok || !isJsonResponse(res)) {
        if (token.startsWith('local_') || !isJsonResponse(res)) {
          const target = SecurityAuthEngine.getLocalUsers().find((u) => u.id === targetUserId);
          if (target && target.role !== 'owner') {
            SecurityAuthEngine.upsertLocalUser({
              ...target,
              status: nextStatus || target.status,
              storageQuotaMb: action === 'approve' || action === 'quota' ? nextQuota : target.storageQuotaMb,
            });
            if (hasSupabaseSync && nextStatus) {
              await SecurityAuthEngine.pushSupabaseRequestDecision(
                targetUserId,
                nextStatus,
                nextQuota,
                activeSupabaseUrl,
                activeSupabaseKey
              );
            }
            SoundFX.chime();
            await loadUsers();
            await refreshPendingCount();
            return;
          }
        }
        setAdminError('Remote admin server is unavailable in local/static mode.');
        return;
      }
      if (hasSupabaseSync && nextStatus) {
        await SecurityAuthEngine.pushSupabaseRequestDecision(
          targetUserId,
          nextStatus,
          nextQuota,
          activeSupabaseUrl,
          activeSupabaseKey
        );
      }
      SoundFX.chime();
      await loadUsers();
      await refreshPendingCount();
    } catch {
      setAdminError('Network timeout while saving admin decision.');
    }
  };

  const exportAdminSync = () => {
    SoundFX.click();
    const localMap = new Map(SecurityAuthEngine.getLocalUsers().map((u) => [u.email.toLowerCase(), u]));
    const mergedRecords = users.map((u) => {
      const local = localMap.get(u.email.toLowerCase());
      return {
        ...local,
        id: u.id,
        fullName: u.fullName,
        username: u.username,
        email: u.email,
        role: u.role,
        status: u.status,
        noteToHarun: u.noteToHarun || local?.noteToHarun || '',
        storageQuotaMb: u.storageQuotaMb,
        createdAt: u.createdAt,
      };
    });
    const payload = SecurityAuthEngine.buildAdminSyncPayload(mergedRecords);
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `harun-users-${new Date().toISOString().slice(0, 10)}.adminsync`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportAdminSync = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    SoundFX.click();
    setAdminError('');
    setAdminInfo('');
    setSyncingQueue(true);
    try {
      const raw = await file.text();
      const result = await SecurityAuthEngine.importAdminSyncText(raw, token);
      SoundFX.chime();
      setAdminInfo(result.message);
      await loadUsers();
      await refreshPendingCount();
    } catch (err) {
      setAdminError(err instanceof Error ? err.message : 'Invalid .adminsync file.');
    } finally {
      setSyncingQueue(false);
    }
  };

  const handleSupabaseSyncQueue = async () => {
    SoundFX.click();
    setAdminError('');
    setAdminInfo('');
    setSyncingQueue(true);
    try {
      const res = await SecurityAuthEngine.syncSupabaseAccessRequests(
        activeSupabaseUrl,
        activeSupabaseKey,
        token
      );
      SoundFX.chime();
      setAdminInfo(res.message);
      await loadUsers();
      await refreshPendingCount();
    } catch (err) {
      setAdminError(err instanceof Error ? err.message : 'Failed to pull pending requests from Supabase.');
    } finally {
      setSyncingQueue(false);
    }
  };

  const pendingUsers = users.filter((u) => u.status === 'pending');
  const managedUsers = users.filter((u) => u.status !== 'pending');

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">Owner Admin &amp; User Approval Console</h1>
          <p className="text-sm text-slate-400">Approve public access requests, manage storage quotas, and enforce vault security.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {hasSupabaseSync && (
            <button
              type="button"
              disabled={syncingQueue}
              onClick={handleSupabaseSyncQueue}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-[#00F0FF]/15 hover:bg-[#00F0FF]/25 border border-[#00F0FF]/40 text-xs font-semibold text-[#00F0FF] flex items-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <CloudDownload className="w-4 h-4" />
              {syncingQueue ? 'Syncing...' : 'Sync Supabase Queue'}
            </button>
          )}
          <input
            ref={importSyncInputRef}
            type="file"
            accept=".adminsync,.json"
            className="hidden"
            onChange={handleImportAdminSync}
          />
          <button
            type="button"
            disabled={syncingQueue}
            onClick={() => {
              SoundFX.click();
              importSyncInputRef.current?.click();
            }}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-[#F5B041]/15 hover:bg-[#F5B041]/25 border border-[#F5B041]/40 text-xs font-semibold text-[#F5B041] flex items-center gap-2 cursor-pointer disabled:opacity-50"
          >
            <Upload className="w-4 h-4" />
            Import .adminsync
          </button>
          <button
            type="button"
            onClick={exportAdminSync}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-semibold text-white flex items-center gap-2 cursor-pointer"
          >
            <Download className="w-4 h-4 text-[#00F0FF]" />
            Export .adminsync
          </button>
        </div>
      </div>

      {adminError && (
        <div className="rounded-xl bg-rose-500/15 border border-rose-400/30 px-4 py-2.5 text-xs text-rose-200">
          {adminError}
        </div>
      )}

      {adminInfo && (
        <div className="rounded-xl bg-emerald-500/15 border border-emerald-400/30 px-4 py-2.5 text-xs text-emerald-200">
          {adminInfo}
        </div>
      )}

      {/* Pending Approval Queue */}
      <div className="glass-panel rounded-2xl p-5">
        <h2 className="font-display text-base font-bold text-[#F5B041] mb-4">
          Pending Approval Queue ({pendingUsers.length})
        </h2>
        {loading ? (
          <p className="text-xs text-slate-400">Loading user directory...</p>
        ) : pendingUsers.length === 0 ? (
          <p className="text-sm text-slate-400 py-4">No pending access requests right now.</p>
        ) : (
          <div className="space-y-3">
            {pendingUsers.map((u) => (
              <div key={u.id} className="glass-panel-subtle rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="font-semibold text-white">
                    {u.fullName} <span className="text-xs text-slate-400 font-mono">@{u.username}</span>
                  </div>
                  <div className="text-xs text-slate-400">
                    {u.email} · Requested {u.createdAt.slice(0, 10)}
                  </div>
                  {u.noteToHarun && (
                    <div className="text-xs text-slate-200 bg-black/40 p-2.5 rounded-lg border border-white/10 mt-1">
                      “{u.noteToHarun}”
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <label className="flex items-center gap-1.5 text-xs text-slate-300 bg-black/40 px-2.5 py-1.5 rounded-lg border border-white/10">
                    <HardDrive className="w-3.5 h-3.5 text-[#00F0FF]" />
                    <input
                      type="number"
                      min={50}
                      max={5000}
                      value={quotaMap[u.id] ?? 250}
                      onChange={(e) => setQuotaMap((prev) => ({ ...prev, [u.id]: Number(e.target.value) }))}
                      className="w-16 bg-transparent text-white font-mono focus:outline-none"
                    />
                    MB
                  </label>
                  <button
                    type="button"
                    onClick={() => sendDecision(u.id, 'approve')}
                    className="min-h-[44px] px-4 py-2 rounded-xl bg-emerald-500 text-slate-950 font-bold text-xs flex items-center gap-1.5 cursor-pointer hover:bg-emerald-400"
                  >
                    <UserCheck className="w-4 h-4" />
                    Approve Access
                  </button>
                  <button
                    type="button"
                    onClick={() => sendDecision(u.id, 'reject')}
                    className="min-h-[44px] px-4 py-2 rounded-xl bg-rose-500/20 border border-rose-400/40 text-rose-200 font-semibold text-xs flex items-center gap-1.5 cursor-pointer hover:bg-rose-500/30"
                  >
                    <UserX className="w-4 h-4" />
                    Reject
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Approved & Managed Users */}
      <div className="glass-panel rounded-2xl p-5">
        <h2 className="font-display text-base font-bold text-white mb-4">
          User Directory ({managedUsers.length})
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-white/10 text-slate-400">
                <th className="py-2.5 pr-4">User</th>
                <th className="py-2.5 pr-4">Role / Status</th>
                <th className="py-2.5 pr-4">Quota (MB)</th>
                <th className="py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {managedUsers.map((u) => (
                <tr key={u.id} className="hover:bg-white/[0.02]">
                  <td className="py-3 pr-4">
                    <div className="font-semibold text-white">{u.fullName}</div>
                    <div className="text-slate-400 font-mono">@{u.username} · {u.email}</div>
                  </td>
                  <td className="py-3 pr-4">
                    <span className={u.role === 'owner' ? 'text-[#F5B041] font-semibold' : 'text-slate-300'}>
                      {u.role === 'owner' ? 'Supreme Owner' : 'Member'}
                    </span>
                    <span className="mx-1.5 text-slate-600">·</span>
                    <span className={u.status === 'approved' ? 'text-emerald-400' : 'text-rose-400'}>
                      {u.status}
                    </span>
                  </td>
                  <td className="py-3 pr-4 font-mono tabular-nums">
                    {u.role === 'owner' ? (
                      <span>{u.storageQuotaMb} MB</span>
                    ) : (
                      <div className="flex items-center gap-1.5">
                        <input
                          type="number"
                          value={quotaMap[u.id] ?? u.storageQuotaMb}
                          onChange={(e) => setQuotaMap((p) => ({ ...p, [u.id]: Number(e.target.value) }))}
                          className="w-16 px-2 py-1 rounded bg-black/40 border border-white/15 text-white"
                        />
                        <button
                          type="button"
                          onClick={() => sendDecision(u.id, 'quota')}
                          className="px-2 py-1 rounded bg-white/10 hover:bg-white/20 text-white cursor-pointer"
                        >
                          Save
                        </button>
                      </div>
                    )}
                  </td>
                  <td className="py-3 text-right">
                    {u.role !== 'owner' && (
                      <div className="inline-flex items-center gap-2">
                        {u.lockedUntil > Date.now() && (
                          <button
                            type="button"
                            onClick={() => sendDecision(u.id, 'unlock')}
                            className="px-2.5 py-1.5 rounded-lg bg-[#00F0FF]/15 text-[#00F0FF] cursor-pointer flex items-center gap-1"
                          >
                            <Unlock className="w-3.5 h-3.5" /> Reset Lock
                          </button>
                        )}
                        {u.status === 'approved' ? (
                          <button
                            type="button"
                            onClick={() => sendDecision(u.id, 'suspend')}
                            className="px-2.5 py-1.5 rounded-lg bg-rose-500/15 text-rose-300 cursor-pointer"
                          >
                            Revoke
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => sendDecision(u.id, 'approve')}
                            className="px-2.5 py-1.5 rounded-lg bg-emerald-500/15 text-emerald-300 cursor-pointer flex items-center gap-1"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" /> Restore
                          </button>
                        )}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
