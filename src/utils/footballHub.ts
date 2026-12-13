import { fetchWithTimeout, isJsonResponse, safeStorageGet, safeStorageSet } from './safeWeb';
import { safeJsonParse, sanitizeMediaUrl } from './sanitize';

export type FootballLeagueKey = 'eng.1' | 'esp.1' | 'uefa.champions' | 'eth.1' | 'intl';

export const FOOTBALL_LEAGUES: Array<{ key: FootballLeagueKey; label: string; short: string }> = [
  { key: 'eng.1', label: 'Premier League', short: 'EPL' },
  { key: 'esp.1', label: 'La Liga', short: 'La Liga' },
  { key: 'uefa.champions', label: 'Champions League', short: 'UCL' },
  { key: 'eth.1', label: 'Ethiopian Premier League', short: 'Ethiopia PL' },
  { key: 'intl', label: 'International', short: 'Intl' },
];

export interface FootballTeamSide {
  id: string;
  name: string;
  shortName: string;
  badge: string;
  score: string;
}

export interface FootballMatchItem {
  id: string;
  league: FootballLeagueKey;
  leagueName: string;
  espnSlug?: string;
  status: 'live' | 'upcoming' | 'finished';
  statusText: string;
  clockDisplay: string;
  startTimeIso: string;
  venue: string;
  home: FootballTeamSide;
  away: FootballTeamSide;
  source: 'ESPN' | 'TheSportsDB';
}

export interface LeagueStandingRow {
  rank: number;
  teamId: string;
  teamName: string;
  badge: string;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  gd: number;
  points: number;
  form?: string;
  group?: string;
  note?: string;
}

export interface MatchLineupPlayer {
  name: string;
  position: string;
  jersey: string;
}

export interface MatchTeamLineup {
  teamName: string;
  formation: string;
  starters: MatchLineupPlayer[];
  bench: MatchLineupPlayer[];
}

export interface MatchH2HGame {
  date: string;
  competition: string;
  homeTeam: string;
  homeScore: string;
  awayTeam: string;
  awayScore: string;
}

export interface MatchKeyEvent {
  minute: string;
  type: string;
  text: string;
  teamName: string;
}

export interface MatchStatsDetail {
  eventId: string;
  hasLiveStats: boolean;
  stats: {
    possessionHome: number;
    possessionAway: number;
    shotsOnTargetHome: string;
    shotsOnTargetAway: string;
    totalShotsHome: string;
    totalShotsAway: string;
    xgHome: string;
    xgAway: string;
    passAccuracyHome: string;
    passAccuracyAway: string;
    cornersHome: string;
    cornersAway: string;
    foulsHome: string;
    foulsAway: string;
  };
  lineups: MatchTeamLineup[];
  headToHead: MatchH2HGame[];
  keyEvents: MatchKeyEvent[];
}

const HUB_CACHE_KEY = 'harun_football_hub_cache_v1';
const MATCH_STREAMS_KEY = 'harun_match_streams_v1';

interface FootballCacheBucket {
  updatedAt: string;
  matches: FootballMatchItem[];
  standings: LeagueStandingRow[];
}

function readAllCache(): Partial<Record<FootballLeagueKey, FootballCacheBucket>> {
  const raw = safeStorageGet(HUB_CACHE_KEY);
  if (!raw) return {};
  try {
    const parsed = safeJsonParse<Partial<Record<FootballLeagueKey, FootballCacheBucket>>>(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeLeagueCache(
  league: FootballLeagueKey,
  patch: Partial<FootballCacheBucket>
): void {
  const all = readAllCache();
  const prev = all[league] || { updatedAt: '', matches: [], standings: [] };
  all[league] = {
    ...prev,
    ...patch,
    updatedAt: new Date().toISOString(),
  };
  try {
    safeStorageSet(HUB_CACHE_KEY, JSON.stringify(all));
  } catch {
    // ignore storage quota errors
  }
}

export function getCachedFootballLeague(league: FootballLeagueKey): FootballCacheBucket | null {
  const bucket = readAllCache()[league];
  if (!bucket) return null;
  if ((!bucket.matches || bucket.matches.length === 0) && (!bucket.standings || bucket.standings.length === 0)) {
    return null;
  }
  return bucket;
}

export function getSavedMatchStreamLinks(): Record<string, string> {
  const raw = safeStorageGet(MATCH_STREAMS_KEY);
  if (!raw) return {};
  try {
    const parsed = safeJsonParse<Record<string, string>>(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveMatchStreamLink(matchId: string, rawUrl: string): string {
  const clean = sanitizeMediaUrl(rawUrl.trim());
  const map = getSavedMatchStreamLinks();
  if (clean) {
    map[matchId] = clean;
  } else {
    delete map[matchId];
  }
  safeStorageSet(MATCH_STREAMS_KEY, JSON.stringify(map));
  return clean;
}

export function formatMatchKickoffEAT(iso: string): string {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return new Intl.DateTimeFormat('en-US', {
      timeZone: 'Africa/Addis_Ababa',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(d);
  } catch {
    return '';
  }
}

export async function fetchLeagueScoreboard(league: FootballLeagueKey): Promise<{
  matches: FootballMatchItem[];
  fromCache: boolean;
  cachedAt?: string;
}> {
  try {
    const res = await fetchWithTimeout(
      `/api/sports?action=scoreboard&league=${encodeURIComponent(league)}`,
      { timeoutMs: 8500 }
    );
    if (res.ok && isJsonResponse(res)) {
      const data = (await res.json()) as { ok?: boolean; matches?: FootballMatchItem[] };
      if (data.ok && Array.isArray(data.matches)) {
        writeLeagueCache(league, { matches: data.matches });
        return { matches: data.matches, fromCache: false };
      }
    }
  } catch {
    // fallback below
  }

  // Client direct ESPN fallback for non-Ethiopian leagues on static deployments
  if (league !== 'eth.1') {
    const slug = league === 'intl' ? 'caf.nations' : league;
    try {
      const espnRes = await fetchWithTimeout(
        `https://site.api.espn.com/apis/site/v2/sports/soccer/${slug}/scoreboard`,
        { timeoutMs: 6500 }
      );
      if (espnRes.ok && isJsonResponse(espnRes)) {
        const j = (await espnRes.json()) as {
          leagues?: Array<{ name?: string }>;
          events?: Array<{
            id?: string;
            date?: string;
            status?: { displayClock?: string; type?: { state?: string; shortDetail?: string; description?: string } };
            competitions?: Array<{
              venue?: { fullName?: string };
              competitors?: Array<{
                homeAway?: string;
                score?: string;
                team?: { id?: string; displayName?: string; abbreviation?: string; logo?: string };
              }>;
            }>;
          }>;
        };
        const leagueName = j.leagues?.[0]?.name || league;
        const matches: FootballMatchItem[] = (j.events || []).map((ev) => {
          const comp = ev.competitions?.[0];
          const homeC = comp?.competitors?.find((c) => c.homeAway === 'home') || comp?.competitors?.[0];
          const awayC = comp?.competitors?.find((c) => c.homeAway === 'away') || comp?.competitors?.[1];
          const st = ev.status?.type?.state || 'pre';
          const status: FootballMatchItem['status'] =
            st === 'in' ? 'live' : st === 'post' ? 'finished' : 'upcoming';
          return {
            id: String(ev.id || ''),
            league,
            leagueName,
            espnSlug: slug,
            status,
            statusText: String(ev.status?.type?.shortDetail || ev.status?.type?.description || 'Scheduled'),
            clockDisplay: String(ev.status?.displayClock || ''),
            startTimeIso: String(ev.date || ''),
            venue: String(comp?.venue?.fullName || ''),
            home: {
              id: String(homeC?.team?.id || ''),
              name: String(homeC?.team?.displayName || 'Home'),
              shortName: String(homeC?.team?.abbreviation || 'HOM'),
              badge: String(homeC?.team?.logo || ''),
              score: status === 'upcoming' ? '' : String(homeC?.score ?? '0'),
            },
            away: {
              id: String(awayC?.team?.id || ''),
              name: String(awayC?.team?.displayName || 'Away'),
              shortName: String(awayC?.team?.abbreviation || 'AWY'),
              badge: String(awayC?.team?.logo || ''),
              score: status === 'upcoming' ? '' : String(awayC?.score ?? '0'),
            },
            source: 'ESPN',
          };
        });
        writeLeagueCache(league, { matches });
        return { matches, fromCache: false };
      }
    } catch {
      // fall through to offline cache
    }
  }

  const cached = getCachedFootballLeague(league);
  if (cached?.matches?.length) {
    return { matches: cached.matches, fromCache: true, cachedAt: cached.updatedAt };
  }
  return { matches: [], fromCache: true };
}

export async function fetchLeagueStandings(league: FootballLeagueKey): Promise<{
  standings: LeagueStandingRow[];
  fromCache: boolean;
  cachedAt?: string;
}> {
  try {
    const res = await fetchWithTimeout(
      `/api/sports?action=standings&league=${encodeURIComponent(league)}`,
      { timeoutMs: 8500 }
    );
    if (res.ok && isJsonResponse(res)) {
      const data = (await res.json()) as { ok?: boolean; standings?: LeagueStandingRow[] };
      if (data.ok && Array.isArray(data.standings)) {
        writeLeagueCache(league, { standings: data.standings });
        return { standings: data.standings, fromCache: false };
      }
    }
  } catch {
    // fallback to offline cache
  }

  const cached = getCachedFootballLeague(league);
  if (cached?.standings?.length) {
    return { standings: cached.standings, fromCache: true, cachedAt: cached.updatedAt };
  }
  return { standings: [], fromCache: true };
}

export async function fetchMatchStatsDetail(
  league: FootballLeagueKey,
  eventId: string,
  espnSlug?: string
): Promise<MatchStatsDetail | null> {
  try {
    const qs = new URLSearchParams({
      action: 'summary',
      league,
      eventId,
      ...(espnSlug ? { espnSlug } : {}),
    });
    const res = await fetchWithTimeout(`/api/sports?${qs.toString()}`, { timeoutMs: 8500 });
    if (res.ok && isJsonResponse(res)) {
      const data = (await res.json()) as { ok?: boolean; summary?: MatchStatsDetail | null };
      if (data.ok && data.summary) return data.summary;
    }
  } catch {
    // ignore
  }
  return null;
}
