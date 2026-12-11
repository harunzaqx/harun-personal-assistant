import React, { useCallback, useEffect, useState } from 'react';
import {
  Ban,
  Check,
  CheckCircle2,
  Edit3,
  Laptop,
  LogOut,
  RefreshCw,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Tablet,
  Unlock,
  X,
} from 'lucide-react';
import { useVault } from '../context/VaultContext';
import { BannedDeviceEntry, DeviceRecord } from '../types/vault';
import { SecurityAuthEngine } from '../utils/SecurityAuthEngine';
import { SoundFX } from '../utils/soundfx';

function formatTimestamp(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 16);
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const DevicesManager: React.FC = () => {
  const { user, token, vault, updateVault, lockSession, refreshDevicesCount } = useVault();
  const [devices, setDevices] = useState<DeviceRecord[]>([]);
  const [bannedList, setBannedList] = useState<BannedDeviceEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  const currentDeviceId = SecurityAuthEngine.getCurrentDeviceId();
  const isOwner = user?.role === 'owner';

  const syncVaultBannedDevices = useCallback(
    (entries: BannedDeviceEntry[]) => {
      setBannedList(entries);
      updateVault((prev) => ({
        ...prev,
        security: {
          ...(prev.security || { bannedDevices: [] }),
          bannedDevices: entries,
        },
      }));
    },
    [updateVault]
  );

  const loadDevices = useCallback(async () => {
    setLoading(true);
    try {
      const list = await SecurityAuthEngine.listDevices(token);
      setDevices(list);
      setBannedList(SecurityAuthEngine.getBannedDevicesList());
      await refreshDevicesCount();
    } finally {
      setLoading(false);
    }
  }, [refreshDevicesCount, token]);

  useEffect(() => {
    loadDevices();
  }, [loadDevices]);

  const handleRenameSave = async (deviceId: string) => {
    if (!renameDraft.trim()) {
      setEditingId(null);
      return;
    }
    SoundFX.click();
    setBusyId(deviceId);
    try {
      const updated = await SecurityAuthEngine.renameDevice(deviceId, renameDraft.trim(), token);
      setDevices(updated);
      setEditingId(null);
      setStatusMsg('Device name updated.');
      SoundFX.chime();
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleTrust = async (dev: DeviceRecord) => {
    SoundFX.click();
    setBusyId(dev.deviceId);
    try {
      const updated = await SecurityAuthEngine.setDeviceTrusted(dev.deviceId, !dev.trusted, token);
      setDevices(updated);
      setStatusMsg(!dev.trusted ? `Marked "${dev.deviceName}" as Trusted.` : `Removed Trusted status from "${dev.deviceName}".`);
    } finally {
      setBusyId(null);
    }
  };

  const handleRemoveSession = async (dev: DeviceRecord) => {
    SoundFX.click();
    setBusyId(dev.deviceId);
    try {
      const updated = await SecurityAuthEngine.removeDeviceSession(dev.deviceId, token);
      setDevices(updated);
      await refreshDevicesCount();
      if (dev.deviceId === currentDeviceId) {
        lockSession('Current device session removed from Devices Manager.');
        return;
      }
      setStatusMsg(`Forced logout on "${dev.deviceName}". It must re-enter its Master Password to unlock.`);
      SoundFX.chime();
    } finally {
      setBusyId(null);
    }
  };

  const handleBanDevice = async (dev: DeviceRecord) => {
    SoundFX.click();
    setBusyId(dev.deviceId);
    try {
      const res = await SecurityAuthEngine.banDevice(
        dev.deviceId,
        'Access Blocked: This device has been banned by the Administrator',
        token
      );
      setDevices(res.devices);
      syncVaultBannedDevices(res.bannedDevices);
      await refreshDevicesCount();
      if (dev.deviceId === currentDeviceId) {
        lockSession('Access Blocked: This device has been banned by the Administrator');
        return;
      }
      setStatusMsg(`Permanently banned "${dev.deviceName}" (${dev.deviceId}).`);
    } finally {
      setBusyId(null);
    }
  };

  const handleUnbanDevice = async (deviceId: string, label?: string) => {
    SoundFX.click();
    setBusyId(deviceId);
    try {
      const res = await SecurityAuthEngine.unbanDevice(deviceId, token);
      setDevices(res.devices);
      syncVaultBannedDevices(res.bannedDevices);
      await refreshDevicesCount();
      setStatusMsg(`Unbanned "${label || deviceId}". It may now request access or log in again.`);
      SoundFX.chime();
    } finally {
      setBusyId(null);
    }
  };

  const handleLogoutAllOthers = async () => {
    SoundFX.click();
    setBusyId('__all_others__');
    try {
      const updated = await SecurityAuthEngine.logoutAllOtherDevices(token);
      setDevices(updated);
      await refreshDevicesCount();
      setStatusMsg('All other active sessions across browsers and devices were terminated cleanly.');
      SoundFX.chime();
    } finally {
      setBusyId(null);
    }
  };

  const activeCount = devices.filter((d) => d.status === 'active').length;
  const bannedCount = Math.max(
    devices.filter((d) => d.status === 'banned').length,
    bannedList.length,
    vault?.security?.bannedDevices?.length || 0
  );
  const otherActiveCount = devices.filter((d) => d.status === 'active' && d.deviceId !== currentDeviceId).length;

  const renderPlatformIcon = (platformType: DeviceRecord['platformType']) => {
    if (platformType === 'mobile') return <Smartphone className="w-5 h-5 text-[#00F0FF]" />;
    if (platformType === 'tablet') return <Tablet className="w-5 h-5 text-[#F5B041]" />;
    return <Laptop className="w-5 h-5 text-[#10B981]" />;
  };

  return (
    <div className="space-y-5">
      {/* Header Summary & Nuclear Panic Action */}
      <div className="glass-panel rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border border-white/10">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-display text-lg font-bold text-white">Devices &amp; Active Session Control</h2>
            <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/35 text-emerald-300 text-[11px] font-mono">
              {activeCount} Active
            </span>
            <span className="px-2.5 py-0.5 rounded-full bg-white/5 border border-white/10 text-slate-300 text-[11px] font-mono">
              {devices.length} Total
            </span>
            {bannedCount > 0 && (
              <span className="px-2.5 py-0.5 rounded-full bg-rose-500/15 border border-rose-400/35 text-rose-300 text-[11px] font-mono">
                {bannedCount} Banned
              </span>
            )}
          </div>
          <p className="text-xs text-slate-400">
            Monitor every browser &amp; device session, rename trusted hardware, kick sessions remotely, or enforce device bans.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              SoundFX.click();
              loadDevices();
            }}
            className="min-h-[42px] px-3.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-slate-200 flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>

          {isOwner && (
            <button
              type="button"
              disabled={busyId === '__all_others__' || otherActiveCount === 0}
              onClick={handleLogoutAllOthers}
              className="min-h-[42px] px-4 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/45 text-rose-200 font-bold text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
            >
              <LogOut className="w-4 h-4 shrink-0" />
              Log Out All Other Devices ({otherActiveCount})
            </button>
          )}
        </div>
      </div>

      {statusMsg && (
        <div className="p-3.5 rounded-xl bg-emerald-500/15 border border-emerald-400/30 text-xs text-emerald-200 flex items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            {statusMsg}
          </span>
          <button type="button" onClick={() => setStatusMsg('')} className="text-emerald-300/80 hover:text-white cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Registered Devices Registry */}
      {loading && devices.length === 0 ? (
        <div className="glass-panel rounded-2xl p-8 text-center text-xs text-slate-400">Loading device registry...</div>
      ) : devices.length === 0 ? (
        <div className="glass-panel rounded-2xl p-8 text-center text-xs text-slate-400">
          No devices recorded yet.
        </div>
      ) : (
        <div className="space-y-3">
          {devices.map((dev) => {
            const isCurrent = dev.deviceId === currentDeviceId;
            const isBanned = dev.status === 'banned';
            const isActive = dev.status === 'active';
            const isBusy = busyId === dev.deviceId;

            return (
              <div
                key={dev.deviceId}
                className={`glass-panel rounded-2xl p-4 sm:p-5 border transition ${
                  isBanned
                    ? 'border-rose-500/45 bg-rose-950/20'
                    : isCurrent
                    ? 'border-[#00F0FF]/45 bg-[#00F0FF]/[0.04]'
                    : 'border-white/10'
                }`}
              >
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  {/* Left Device Metadata */}
                  <div className="flex items-start gap-3.5 min-w-0">
                    <div className="w-11 h-11 rounded-2xl bg-black/50 border border-white/10 flex items-center justify-center shrink-0 mt-0.5">
                      {isBanned ? <Ban className="w-5 h-5 text-rose-400" /> : renderPlatformIcon(dev.platformType)}
                    </div>

                    <div className="min-w-0 flex-1 space-y-1.5">
                      {/* Device Name + Inline Rename */}
                      <div className="flex flex-wrap items-center gap-2">
                        {editingId === dev.deviceId ? (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <input
                              type="text"
                              value={renameDraft}
                              onChange={(e) => setRenameDraft(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') handleRenameSave(dev.deviceId);
                                if (e.key === 'Escape') setEditingId(null);
                              }}
                              placeholder="e.g. Harun's Phone"
                              className="min-h-[36px] px-2.5 rounded-lg bg-black/60 border border-[#00F0FF]/60 text-xs text-white outline-none"
                              autoFocus
                            />
                            <button
                              type="button"
                              onClick={() => handleRenameSave(dev.deviceId)}
                              className="min-h-[36px] px-2.5 rounded-lg bg-emerald-500 text-slate-950 font-bold text-xs flex items-center gap-1 cursor-pointer"
                            >
                              <Check className="w-3.5 h-3.5" /> Save
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingId(null)}
                              className="min-h-[36px] px-2.5 rounded-lg bg-white/10 text-slate-300 text-xs cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <>
                            <span className="font-display font-bold text-sm text-white break-words">
                              {dev.deviceName}
                            </span>
                            {(isOwner || dev.userId === user?.id) && (
                              <button
                                type="button"
                                onClick={() => {
                                  SoundFX.click();
                                  setEditingId(dev.deviceId);
                                  setRenameDraft(dev.deviceName);
                                }}
                                title="Rename Device"
                                className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-slate-400 hover:text-[#00F0FF] cursor-pointer"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </>
                        )}

                        {/* Live Status Badge */}
                        {isBanned ? (
                          <span className="px-2.5 py-0.5 rounded-full bg-rose-500/20 border border-rose-400/50 text-rose-300 text-[11px] font-bold">
                            BANNED
                          </span>
                        ) : isCurrent && isActive ? (
                          <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/50 text-emerald-300 text-[11px] font-bold">
                            Current Device • Active
                          </span>
                        ) : isActive ? (
                          <span className="px-2.5 py-0.5 rounded-full bg-[#00F0FF]/15 border border-[#00F0FF]/45 text-[#00F0FF] text-[11px] font-bold">
                            Active Session
                          </span>
                        ) : (
                          <span className="px-2.5 py-0.5 rounded-full bg-white/5 border border-white/15 text-slate-400 text-[11px] font-semibold">
                            Logged Out
                          </span>
                        )}

                        {dev.trusted && !isBanned && (
                          <span className="px-2 py-0.5 rounded-full bg-[#F5B041]/15 border border-[#F5B041]/40 text-[#F5B041] text-[10px] font-bold inline-flex items-center gap-1">
                            <ShieldCheck className="w-3 h-3" />
                            {dev.isPrimary ? 'Primary Trusted' : 'Trusted'}
                          </span>
                        )}
                      </div>

                      {/* OS/Browser + Linked User */}
                      <div className="text-xs text-slate-300 flex flex-wrap items-center gap-x-3 gap-y-1">
                        <span>{dev.osBrowser}</span>
                        <span className="text-slate-600">•</span>
                        <span>
                          Account: <strong className="text-white">{dev.userFullName}</strong>{' '}
                          <span className="font-mono text-[#00F0FF]">@{dev.username}</span>
                        </span>
                      </div>

                      {/* Device ID + First Seen / Last Active / Login Count */}
                      <div className="text-[11px] text-slate-400 flex flex-wrap items-center gap-x-4 gap-y-1 font-mono">
                        <span>ID: {dev.deviceId}</span>
                        <span>First seen: {formatTimestamp(dev.firstSeenAt)}</span>
                        <span>Last active: {formatTimestamp(dev.lastActiveAt)}</span>
                        <span>Logins: {dev.loginCount}</span>
                      </div>
                    </div>
                  </div>

                  {/* Right Control Actions */}
                  {isOwner && (
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {!isBanned && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleToggleTrust(dev)}
                          className={`min-h-[40px] px-3 rounded-xl border text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${
                            dev.trusted
                              ? 'bg-[#F5B041]/15 border-[#F5B041]/40 text-[#F5B041]'
                              : 'bg-white/5 border-white/15 text-slate-300 hover:bg-white/10'
                          }`}
                        >
                          <Shield className="w-3.5 h-3.5 shrink-0" />
                          {dev.trusted ? 'Trusted' : 'Trust Device'}
                        </button>
                      )}

                      {isActive && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleRemoveSession(dev)}
                          className="min-h-[40px] px-3 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/40 text-amber-200 text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          <LogOut className="w-3.5 h-3.5 shrink-0" />
                          Remove Session
                        </button>
                      )}

                      {isBanned ? (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleUnbanDevice(dev.deviceId, dev.deviceName)}
                          className="min-h-[40px] px-3.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/45 text-emerald-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          <Unlock className="w-3.5 h-3.5 shrink-0" />
                          Unban Device
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleBanDevice(dev)}
                          className="min-h-[40px] px-3.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/45 text-rose-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          <Ban className="w-3.5 h-3.5 shrink-0" />
                          Ban Device
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Encrypted Banned Devices Blacklist Summary */}
      <div className="glass-panel-subtle rounded-2xl p-4 border border-white/10 space-y-2.5">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="text-xs font-bold text-slate-200 flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-[#F5B041]" />
            Encrypted <code className="font-mono text-[#00F0FF]">bannedDevices</code> Blacklist ({bannedCount})
          </div>
          <span className="text-[11px] font-mono text-emerald-400">AES-256-GCM Vault Synced</span>
        </div>

        {bannedList.length === 0 ? (
          <p className="text-xs text-slate-400">
            Zero banned devices. Any banned Device ID is permanently blocked from Login and Account Requests until unbanned by Harun.
          </p>
        ) : (
          <div className="space-y-2">
            {bannedList.map((b) => (
              <div
                key={b.deviceId}
                className="p-3 rounded-xl bg-black/45 border border-rose-500/30 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div className="space-y-0.5 min-w-0">
                  <div className="font-semibold text-rose-200 truncate">
                    {b.deviceName || 'Banned Device'} <span className="font-mono text-[11px] text-slate-400">({b.deviceId})</span>
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Banned {formatTimestamp(b.bannedAt)} · {b.reason}
                  </div>
                </div>
                {isOwner && (
                  <button
                    type="button"
                    disabled={busyId === b.deviceId}
                    onClick={() => handleUnbanDevice(b.deviceId, b.deviceName)}
                    className="min-h-[36px] px-3 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-emerald-200 font-semibold text-xs flex items-center gap-1 cursor-pointer"
                  >
                    <Unlock className="w-3.5 h-3.5" /> Unban
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
