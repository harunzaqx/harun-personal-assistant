import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  BarChart3,
  Clock,
  Film,
  Radio,
  RefreshCw,
  Shield,
  Trophy,
  Users,
  WifiOff,
  X,
} from 'lucide-react';
import { useVault } from '../context/VaultContext';
import { SoundFX } from '../utils/soundfx';
import { sanitizeImageUrl, sanitizeMediaUrl } from '../utils/sanitize';
import {
  fetchLeagueScoreboard,
  fetchLeagueStandings,
  fetchMatchStatsDetail,
  FOOTBALL_LEAGUES,
  FootballLeagueKey,
  FootballMatchItem,
  formatMatchKickoffEAT,
  getCachedFootballLeague,
  getSavedMatchStreamLinks,
  LeagueStandingRow,
  MatchStatsDetail,
  saveMatchStreamLink,
} from '../utils/footballHub';

interface FootballMatchdayHubProps {
  onLaunchStreamInCinema: (streamUrl: string, title: string) => void;
}

export const FootballMatchdayHub: React.FC<FootballMatchdayHubProps> = ({
  onLaunchStreamInCinema,
}) => {
  const { vault, updateVault } = useVault();
  const [league, setLeague] = useState<FootballLeagueKey>('eng.1');
  const [subTab, setSubTab] = useState<'matches' | 'standings' | 'dreamxi'>('matches');
  const [matches, setMatches] = useState<FootballMatchItem[]>(
    () => getCachedFootballLeague('eng.1')?.matches || []
  );
  const [standings, setStandings] = useState<LeagueStandingRow[]>(
    () => getCachedFootballLeague('eng.1')?.standings || []
  );
  const [loadingMatches, setLoadingMatches] = useState(false);
  const [loadingStandings, setLoadingStandings] = useState(false);
  const [fromCache, setFromCache] = useState(false);
  const [cachedAt, setCachedAt] = useState<string | undefined>(undefined);

  // Per-match Official Broadcast / Custom HLS URL
  const [savedStreams, setSavedStreams] = useState<Record<string, string>>(() =>
    getSavedMatchStreamLinks()
  );
  const [openStreamBoxId, setOpenStreamBoxId] = useState<string | null>(null);
  const [streamDraft, setStreamDraft] = useState('');
  const [streamError, setStreamError] = useState('');

  // Match Stats Drawer
  const [selectedMatch, setSelectedMatch] = useState<FootballMatchItem | null>(null);
  const [matchDetail, setMatchDetail] = useState<MatchStatsDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [drawerTab, setDrawerTab] = useState<'stats' | 'lineups' | 'h2h'>('stats');

  const loadLeagueData = useCallback(async (targetLeague: FootballLeagueKey) => {
    const cached = getCachedFootballLeague(targetLeague);
    if (cached) {
      if (cached.matches.length > 0) setMatches(cached.matches);
      if (cached.standings.length > 0) setStandings(cached.standings);
    }

    setLoadingMatches(true);
    setLoadingStandings(true);
    try {
      const [mRes, sRes] = await Promise.all([
        fetchLeagueScoreboard(targetLeague),
        fetchLeagueStandings(targetLeague),
      ]);
      setMatches(mRes.matches);
      setStandings(sRes.standings);
      setFromCache(mRes.fromCache || sRes.fromCache);
      setCachedAt(mRes.cachedAt || sRes.cachedAt);
    } finally {
      setLoadingMatches(false);
      setLoadingStandings(false);
    }
  }, []);

  useEffect(() => {
    void loadLeagueData(league);
  }, [league, loadLeagueData]);

  const openMatchDrawer = async (m: FootballMatchItem) => {
    SoundFX.click();
    setSelectedMatch(m);
    setDrawerTab('stats');
    setMatchDetail(null);
    setLoadingDetail(true);
    try {
      const detail = await fetchMatchStatsDetail(m.league, m.id, m.espnSlug);
      setMatchDetail(detail);
    } finally {
      setLoadingDetail(false);
    }
  };

  const handleLaunchBroadcast = (m: FootballMatchItem, rawUrl: string) => {
    const clean = sanitizeMediaUrl(rawUrl.trim());
    if (!clean) {
      setStreamError('Enter a valid http:// or https:// .m3u8 / broadcast stream URL.');
      return;
    }
    setStreamError('');
    saveMatchStreamLink(m.id, clean);
    setSavedStreams(getSavedMatchStreamLinks());
    SoundFX.chime();
    onLaunchStreamInCinema(clean, `${m.home.name} vs ${m.away.name}`);
  };

  if (!vault) return null;

  return (
    <div className="glass-panel rounded-2xl p-5 space-y-4 lg:col-span-2 border border-white/15">
      {/* Header & Refresh */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-display font-bold text-white text-base flex items-center gap-2">
            <Trophy className="w-5 h-5 text-[#F5B041]" />
            Football Matchday Hub &amp; Dream XI
          </h3>
          <p className="text-xs text-slate-400">
            Live scores, league standings, interactive match stats &amp; authorized HLS stream launcher (EAT).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {fromCache && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#F5B041]/15 border border-[#F5B041]/35 text-[10px] font-semibold text-[#F5B041]">
              <WifiOff className="w-3 h-3" />
              Offline Cache{cachedAt ? ` · ${formatMatchKickoffEAT(cachedAt)}` : ''}
            </span>
          )}
          <button
            type="button"
            disabled={loadingMatches || loadingStandings}
            onClick={() => {
              SoundFX.click();
              void loadLeagueData(league);
            }}
            className="min-h-[38px] px-3 rounded-xl bg-white/5 hover:bg-[#00F0FF]/15 border border-white/15 hover:border-[#00F0FF]/40 text-xs font-semibold text-slate-200 hover:text-[#00F0FF] flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingMatches ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* League Selector Pills */}
      <div className="flex flex-wrap gap-1.5">
        {FOOTBALL_LEAGUES.map((lg) => (
          <button
            key={lg.key}
            type="button"
            onClick={() => {
              SoundFX.click();
              setLeague(lg.key);
            }}
            className={`min-h-[36px] px-3 rounded-full text-xs font-semibold border cursor-pointer transition ${
              league === lg.key
                ? 'bg-[#00F0FF]/20 border-[#00F0FF] text-[#00F0FF]'
                : 'bg-black/40 border-white/10 text-slate-300 hover:border-white/25'
            }`}
          >
            {lg.label}
          </button>
        ))}
      </div>

      {/* Sub-Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-white/10 pb-3">
        {[
          { id: 'matches', label: `Live & Fixtures (${matches.length})`, icon: Activity },
          { id: 'standings', label: 'League Standings', icon: BarChart3 },
          { id: 'dreamxi', label: 'Dream XI Builder', icon: Users },
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                SoundFX.click();
                setSubTab(t.id as typeof subTab);
              }}
              className={`min-h-[38px] px-3.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition ${
                subTab === t.id
                  ? 'bg-[#10B981] text-slate-950'
                  : 'bg-white/5 text-slate-300 hover:bg-white/10'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: LIVE & UPCOMING FIXTURES */}
      {subTab === 'matches' && (
        <div className="space-y-3">
          {loadingMatches && matches.length === 0 ? (
            <div className="p-8 rounded-2xl bg-black/35 border border-white/10 text-center text-xs text-slate-400">
              Loading live matchday feed...
            </div>
          ) : matches.length === 0 ? (
            <div className="p-8 rounded-2xl bg-black/35 border border-white/10 text-center text-xs text-slate-400">
              No active matches returned for this competition right now. Check League Standings or switch competitions.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {matches.map((m) => {
                const homeBadge = sanitizeImageUrl(m.home.badge);
                const awayBadge = sanitizeImageUrl(m.away.badge);
                const savedUrl = savedStreams[m.id] || '';
                const isStreamOpen = openStreamBoxId === m.id;
                return (
                  <div
                    key={m.id}
                    className="p-3.5 rounded-2xl bg-[#06080F]/85 border border-white/12 hover:border-[#00F0FF]/40 transition space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2 text-[10px]">
                      <span className="font-mono text-slate-400 truncate">
                        {m.leagueName} {m.venue ? `· ${m.venue}` : ''}
                      </span>
                      {m.status === 'live' ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 font-bold">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                          LIVE {m.clockDisplay || m.statusText}
                        </span>
                      ) : m.status === 'finished' ? (
                        <span className="px-2 py-0.5 rounded-full bg-white/10 text-slate-300 font-semibold">
                          {m.statusText || 'FT'}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#F5B041]/15 border border-[#F5B041]/30 text-[#F5B041] font-semibold">
                          <Clock className="w-2.5 h-2.5" />
                          {formatMatchKickoffEAT(m.startTimeIso) || m.statusText}
                        </span>
                      )}
                    </div>

                    {/* Teams & Scoreline */}
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        {homeBadge ? (
                          <img src={homeBadge} alt={m.home.name} className="w-7 h-7 object-contain shrink-0" />
                        ) : (
                          <Shield className="w-6 h-6 text-slate-500 shrink-0" />
                        )}
                        <span className="text-xs font-semibold text-white truncate">{m.home.name}</span>
                      </div>

                      <div className="px-3 py-1 rounded-xl bg-black/60 border border-white/10 font-mono text-sm font-bold text-[#00F0FF] shrink-0">
                        {m.status === 'upcoming' ? 'vs' : `${m.home.score} - ${m.away.score}`}
                      </div>

                      <div className="flex items-center justify-end gap-2 min-w-0 flex-1 text-right">
                        <span className="text-xs font-semibold text-white truncate">{m.away.name}</span>
                        {awayBadge ? (
                          <img src={awayBadge} alt={m.away.name} className="w-7 h-7 object-contain shrink-0" />
                        ) : (
                          <Shield className="w-6 h-6 text-slate-500 shrink-0" />
                        )}
                      </div>
                    </div>

                    {/* Actions */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-white/10">
                      <button
                        type="button"
                        onClick={() => void openMatchDrawer(m)}
                        className="min-h-[34px] px-3 rounded-xl bg-[#00F0FF]/15 hover:bg-[#00F0FF]/25 border border-[#00F0FF]/35 text-[11px] font-semibold text-[#00F0FF] flex items-center gap-1.5 cursor-pointer"
                      >
                        <BarChart3 className="w-3.5 h-3.5" />
                        Match Stats &amp; XI
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          SoundFX.click();
                          setStreamError('');
                          if (isStreamOpen) {
                            setOpenStreamBoxId(null);
                          } else {
                            setOpenStreamBoxId(m.id);
                            setStreamDraft(savedUrl);
                          }
                        }}
                        className="min-h-[34px] px-3 rounded-xl bg-[#F5B041]/15 hover:bg-[#F5B041]/25 border border-[#F5B041]/35 text-[11px] font-semibold text-[#F5B041] flex items-center gap-1.5 cursor-pointer"
                      >
                        <Radio className="w-3.5 h-3.5" />
                        {savedUrl ? 'Authorized Stream ✓' : 'Official Broadcast / HLS'}
                      </button>
                    </div>

                    {isStreamOpen && (
                      <div className="p-2.5 rounded-xl bg-black/55 border border-[#F5B041]/30 space-y-2">
                        <div className="text-[10px] font-semibold text-[#F5B041]">
                          Open Official Broadcast / Custom HLS Link in Cinema Player
                        </div>
                        <div className="flex flex-wrap sm:flex-nowrap gap-1.5">
                          <input
                            type="url"
                            value={streamDraft}
                            onChange={(e) => setStreamDraft(e.target.value)}
                            placeholder="https://.../stream.m3u8 or .mp4"
                            className="flex-1 min-w-[140px] min-h-[36px] px-2.5 rounded-lg bg-[#06080F] border border-white/15 text-xs text-white"
                          />
                          <button
                            type="button"
                            onClick={() => handleLaunchBroadcast(m, streamDraft)}
                            className="min-h-[36px] px-3 rounded-lg bg-[#00F0FF] text-slate-950 font-bold text-xs flex items-center gap-1 cursor-pointer shrink-0"
                          >
                            <Film className="w-3.5 h-3.5" />
                            Watch
                          </button>
                        </div>
                        {streamError && <div className="text-[10px] text-rose-400">{streamError}</div>}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: LEAGUE STANDINGS */}
      {subTab === 'standings' && (
        <div className="overflow-x-auto rounded-2xl border border-white/10 bg-[#06080F]/75">
          {loadingStandings && standings.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-400">Loading league table...</div>
          ) : standings.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-400">
              No standings table currently published for this competition.
            </div>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="bg-white/5 text-[11px] font-mono text-slate-400 border-b border-white/10">
                <tr>
                  <th className="py-2.5 px-3">#</th>
                  <th className="py-2.5 px-3">Club</th>
                  <th className="py-2.5 px-2 text-center">P</th>
                  <th className="py-2.5 px-2 text-center">W</th>
                  <th className="py-2.5 px-2 text-center">D</th>
                  <th className="py-2.5 px-2 text-center">L</th>
                  <th className="py-2.5 px-2 text-center">GD</th>
                  <th className="py-2.5 px-3 text-right text-[#00F0FF]">PTS</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {standings.map((row, idx) => {
                  const badge = sanitizeImageUrl(row.badge);
                  return (
                    <tr key={`${row.teamId || row.teamName}_${idx}`} className="hover:bg-white/5">
                      <td className="py-2 px-3 font-mono font-bold text-slate-300">
                        <span
                          className={`inline-block w-5 text-center rounded ${
                            row.rank <= 4
                              ? 'text-emerald-300'
                              : row.rank >= standings.length - 2 && standings.length > 10
                                ? 'text-rose-400'
                                : 'text-slate-300'
                          }`}
                        >
                          {row.rank}
                        </span>
                      </td>
                      <td className="py-2 px-3">
                        <div className="flex items-center gap-2 min-w-[140px]">
                          {badge && <img src={badge} alt={row.teamName} className="w-5 h-5 object-contain shrink-0" />}
                          <span className="font-semibold text-white truncate">{row.teamName}</span>
                        </div>
                      </td>
                      <td className="py-2 px-2 text-center font-mono text-slate-300">{row.played}</td>
                      <td className="py-2 px-2 text-center font-mono text-emerald-300">{row.won}</td>
                      <td className="py-2 px-2 text-center font-mono text-slate-400">{row.drawn}</td>
                      <td className="py-2 px-2 text-center font-mono text-rose-300">{row.lost}</td>
                      <td className="py-2 px-2 text-center font-mono text-slate-300">
                        {row.gd > 0 ? `+${row.gd}` : row.gd}
                      </td>
                      <td className="py-2 px-3 text-right font-mono font-bold text-[#F5B041]">
                        {row.points}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      )}

      {/* TAB 3: DREAM XI BUILDER */}
      {subTab === 'dreamxi' && (
        <div className="space-y-4">
          <div className="p-4 rounded-2xl bg-gradient-to-b from-emerald-950/60 via-emerald-900/25 to-emerald-950/60 border border-emerald-500/30">
            <div className="text-[11px] font-mono text-emerald-300 uppercase tracking-wider mb-3 text-center">
              Harun&apos;s Tactical 4-3-3 Dream XI Pitch
            </div>
            <div className="space-y-3">
              {[
                ['LW', 'ST', 'RW'],
                ['CM1', 'CDM', 'CM2'],
                ['LB', 'CB1', 'CB2', 'RB'],
                ['GK'],
              ].map((line, rIdx) => (
                <div key={rIdx} className="flex flex-wrap items-center justify-center gap-2.5">
                  {line.map((slot) => {
                    const player = vault.dreamXI.find((p) => p.slot === slot);
                    return (
                      <div
                        key={slot}
                        className="px-3 py-1.5 rounded-xl bg-[#06080F]/85 border border-[#00F0FF]/35 text-center min-w-[82px]"
                      >
                        <div className="text-[9px] font-mono text-[#F5B041]">{slot}</div>
                        <div className="text-xs font-bold text-white truncate max-w-[100px]">
                          {player?.name || slot}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
            {vault.dreamXI.map((pl, idx) => (
              <div key={pl.slot} className="p-2.5 rounded-xl bg-emerald-950/40 border border-emerald-500/25">
                <div className="text-[10px] font-mono text-emerald-400">{pl.slot}</div>
                <input
                  type="text"
                  value={pl.name}
                  onChange={(e) => {
                    const val = e.target.value;
                    updateVault((prev) => ({
                      ...prev,
                      dreamXI: prev.dreamXI.map((x, i) => (i === idx ? { ...x, name: val } : x)),
                    }));
                  }}
                  className="w-full bg-transparent text-xs font-semibold text-white focus:outline-none"
                />
              </div>
            ))}
          </div>
        </div>
      )}

      {/* MATCH STATS & LINEUP DRAWER */}
      {selectedMatch && (
        <div
          className="fixed inset-0 z-modal bg-black/75 backdrop-blur-md flex justify-end"
          onClick={() => setSelectedMatch(null)}
        >
          <div
            className="w-full max-w-xl h-full bg-[#06080F] border-l border-white/15 overflow-y-auto p-5 space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-white/10">
              <div>
                <div className="text-[11px] font-mono text-[#00F0FF]">{selectedMatch.leagueName}</div>
                <h4 className="font-display font-bold text-white text-base">
                  {selectedMatch.home.name} vs {selectedMatch.away.name}
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setSelectedMatch(null)}
                className="min-w-[40px] min-h-[40px] rounded-xl bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer"
                aria-label="Close match stats drawer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Score Summary Card */}
            <div className="p-4 rounded-2xl bg-black/50 border border-white/15 flex items-center justify-between gap-3">
              <div className="flex flex-col items-center gap-1.5 flex-1 text-center">
                {sanitizeImageUrl(selectedMatch.home.badge) && (
                  <img
                    src={sanitizeImageUrl(selectedMatch.home.badge)}
                    alt={selectedMatch.home.name}
                    className="w-10 h-10 object-contain"
                  />
                )}
                <span className="text-xs font-bold text-white">{selectedMatch.home.name}</span>
              </div>
              <div className="text-center">
                <div className="text-2xl font-mono font-extrabold text-[#00F0FF]">
                  {selectedMatch.status === 'upcoming'
                    ? 'VS'
                    : `${selectedMatch.home.score} - ${selectedMatch.away.score}`}
                </div>
                <div className="text-[11px] text-[#F5B041] font-semibold mt-0.5">
                  {selectedMatch.clockDisplay || selectedMatch.statusText}
                </div>
              </div>
              <div className="flex flex-col items-center gap-1.5 flex-1 text-center">
                {sanitizeImageUrl(selectedMatch.away.badge) && (
                  <img
                    src={sanitizeImageUrl(selectedMatch.away.badge)}
                    alt={selectedMatch.away.name}
                    className="w-10 h-10 object-contain"
                  />
                )}
                <span className="text-xs font-bold text-white">{selectedMatch.away.name}</span>
              </div>
            </div>

            {/* Authorized Broadcast Launcher inside Drawer */}
            <div className="p-3 rounded-2xl bg-black/45 border border-[#F5B041]/30 space-y-2">
              <div className="text-[11px] font-semibold text-[#F5B041] flex items-center gap-1.5">
                <Radio className="w-3.5 h-3.5" />
                Open Official Broadcast / Custom HLS Link
              </div>
              <div className="flex gap-2">
                <input
                  type="url"
                  defaultValue={savedStreams[selectedMatch.id] || ''}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      handleLaunchBroadcast(selectedMatch, (e.target as HTMLInputElement).value);
                    }
                  }}
                  id={`drawer-hls-${selectedMatch.id}`}
                  placeholder="https://.../official-stream.m3u8"
                  className="flex-1 min-h-[38px] px-3 rounded-xl bg-[#06080F] border border-white/15 text-xs text-white"
                />
                <button
                  type="button"
                  onClick={() => {
                    const el = document.getElementById(
                      `drawer-hls-${selectedMatch.id}`
                    ) as HTMLInputElement | null;
                    if (el) handleLaunchBroadcast(selectedMatch, el.value);
                  }}
                  className="min-h-[38px] px-3.5 rounded-xl bg-[#00F0FF] text-slate-950 font-bold text-xs cursor-pointer shrink-0"
                >
                  Open in Cinema
                </button>
              </div>
            </div>

            {/* Drawer Tabs */}
            <div className="flex flex-wrap gap-1.5">
              {[
                { id: 'stats', label: 'Match Stats & xG' },
                { id: 'lineups', label: 'Starting XI vs Dream XI' },
                { id: 'h2h', label: 'H2H & Key Events' },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setDrawerTab(t.id as typeof drawerTab)}
                  className={`min-h-[36px] px-3 rounded-xl text-xs font-semibold cursor-pointer ${
                    drawerTab === t.id
                      ? 'bg-[#00F0FF] text-slate-950'
                      : 'bg-white/5 text-slate-300 hover:bg-white/10'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {loadingDetail ? (
              <div className="p-8 rounded-2xl bg-black/40 border border-white/10 text-center text-xs text-slate-400">
                Fetching match telemetry, lineups &amp; head-to-head...
              </div>
            ) : !matchDetail ? (
              <div className="p-6 rounded-2xl bg-black/40 border border-white/10 text-center text-xs text-slate-400">
                Detailed live telemetry is published near kickoff or once match stats become available.
              </div>
            ) : (
              <>
                {drawerTab === 'stats' && (
                  <div className="space-y-3">
                    {/* Possession Bar */}
                    <div className="p-3.5 rounded-2xl bg-black/45 border border-white/10 space-y-2">
                      <div className="flex justify-between text-xs font-bold">
                        <span className="text-[#00F0FF]">{matchDetail.stats.possessionHome}%</span>
                        <span className="text-slate-300">Possession</span>
                        <span className="text-[#F5B041]">{matchDetail.stats.possessionAway}%</span>
                      </div>
                      <div className="h-2.5 rounded-full bg-white/10 overflow-hidden flex">
                        <div
                          className="h-full bg-[#00F0FF]"
                          style={{ width: `${matchDetail.stats.possessionHome}%` }}
                        />
                        <div
                          className="h-full bg-[#F5B041]"
                          style={{ width: `${matchDetail.stats.possessionAway}%` }}
                        />
                      </div>
                    </div>

                    {[
                      {
                        label: 'Expected Goals (xG)',
                        h: matchDetail.stats.xgHome,
                        a: matchDetail.stats.xgAway,
                      },
                      {
                        label: 'Shots on Target',
                        h: matchDetail.stats.shotsOnTargetHome,
                        a: matchDetail.stats.shotsOnTargetAway,
                      },
                      {
                        label: 'Total Shots',
                        h: matchDetail.stats.totalShotsHome,
                        a: matchDetail.stats.totalShotsAway,
                      },
                      {
                        label: 'Pass Accuracy',
                        h: matchDetail.stats.passAccuracyHome,
                        a: matchDetail.stats.passAccuracyAway,
                      },
                      {
                        label: 'Corners',
                        h: matchDetail.stats.cornersHome,
                        a: matchDetail.stats.cornersAway,
                      },
                      {
                        label: 'Fouls Committed',
                        h: matchDetail.stats.foulsHome,
                        a: matchDetail.stats.foulsAway,
                      },
                    ].map((row) => (
                      <div
                        key={row.label}
                        className="px-4 py-2.5 rounded-xl bg-black/40 border border-white/10 flex items-center justify-between text-xs"
                      >
                        <span className="font-mono font-bold text-[#00F0FF]">{row.h}</span>
                        <span className="text-slate-300">{row.label}</span>
                        <span className="font-mono font-bold text-[#F5B041]">{row.a}</span>
                      </div>
                    ))}
                  </div>
                )}

                {drawerTab === 'lineups' && (
                  <div className="space-y-4">
                    {matchDetail.lineups.length === 0 ? (
                      <div className="p-4 rounded-xl bg-black/40 border border-white/10 text-xs text-slate-400">
                        Official Starting XI sheets are typically announced ~60 minutes before kickoff.
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {matchDetail.lineups.map((lu) => (
                          <div
                            key={lu.teamName}
                            className="p-3.5 rounded-2xl bg-black/45 border border-white/10 space-y-2"
                          >
                            <div className="flex items-center justify-between">
                              <span className="text-xs font-bold text-white">{lu.teamName}</span>
                              <span className="px-2 py-0.5 rounded-md bg-[#00F0FF]/15 text-[#00F0FF] font-mono text-[10px]">
                                {lu.formation}
                              </span>
                            </div>
                            <div className="space-y-1">
                              {lu.starters.map((p, idx) => (
                                <div key={`${p.name}_${idx}`} className="flex items-center justify-between text-[11px]">
                                  <span className="text-slate-200 truncate">
                                    {p.jersey ? `#${p.jersey} ` : ''}
                                    {p.name}
                                  </span>
                                  <span className="font-mono text-[10px] text-emerald-300">{p.position}</span>
                                </div>
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Harun's Dream XI Reference Comparison */}
                    <div className="p-3.5 rounded-2xl bg-emerald-950/35 border border-emerald-500/30 space-y-2">
                      <div className="text-xs font-bold text-emerald-300">
                        Harun&apos;s Dream XI Reference
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {vault.dreamXI.map((pl) => (
                          <span
                            key={pl.slot}
                            className="px-2 py-1 rounded-lg bg-black/50 border border-emerald-400/25 text-[11px] text-white"
                          >
                            <span className="font-mono text-emerald-400 mr-1">{pl.slot}:</span>
                            {pl.name}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {drawerTab === 'h2h' && (
                  <div className="space-y-4">
                    <div className="space-y-2">
                      <div className="text-xs font-bold text-[#00F0FF]">Match Events Timeline</div>
                      {matchDetail.keyEvents.length === 0 ? (
                        <div className="text-xs text-slate-400">No key match events recorded yet.</div>
                      ) : (
                        matchDetail.keyEvents.map((ev, idx) => (
                          <div
                            key={`${ev.minute}_${idx}`}
                            className="p-2.5 rounded-xl bg-black/45 border border-white/10 flex items-center gap-2 text-xs"
                          >
                            <span className="px-2 py-0.5 rounded bg-[#00F0FF]/15 text-[#00F0FF] font-mono text-[10px]">
                              {ev.minute || '•'}
                            </span>
                            <span className="text-white flex-1">{ev.text || ev.type}</span>
                            <span className="text-[10px] text-slate-400">{ev.teamName}</span>
                          </div>
                        ))
                      )}
                    </div>

                    <div className="space-y-2">
                      <div className="text-xs font-bold text-[#F5B041]">Head-to-Head History</div>
                      {matchDetail.headToHead.length === 0 ? (
                        <div className="text-xs text-slate-400">No recent H2H records in feed.</div>
                      ) : (
                        matchDetail.headToHead.map((g, idx) => (
                          <div
                            key={`${g.date}_${idx}`}
                            className="p-2.5 rounded-xl bg-black/45 border border-white/10 flex items-center justify-between gap-2 text-xs"
                          >
                            <span className="text-[10px] font-mono text-slate-400">{g.date}</span>
                            <span className="text-white font-semibold truncate flex-1 text-center">
                              {g.homeTeam} {g.homeScore} - {g.awayScore} {g.awayTeam}
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
