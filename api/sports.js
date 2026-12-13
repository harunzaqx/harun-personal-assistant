export const config = {
  runtime: 'edge',
};

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

const LEAGUE_META = {
  'eng.1': { name: 'Premier League', espnSlug: 'eng.1', sdbId: '4328' },
  'esp.1': { name: 'La Liga', espnSlug: 'esp.1', sdbId: '4335' },
  'uefa.champions': { name: 'UEFA Champions League', espnSlug: 'uefa.champions', sdbId: '4480' },
  'eth.1': { name: 'Ethiopian Premier League', espnSlug: null, sdbId: '4959' },
  intl: { name: 'International Tournaments', espnSlug: 'caf.nations', sdbId: null },
};

const SAFE_EVENT_ID_RE = /^[a-zA-Z0-9_-]{1,32}$/;

async function fetchJsonSafe(url, timeoutMs = 6000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function mapEspnEvent(ev, leagueKey, fallbackLeagueName) {
  const comp = ev?.competitions?.[0];
  const competitors = comp?.competitors || [];
  const homeComp = competitors.find((c) => c.homeAway === 'home') || competitors[0] || {};
  const awayComp = competitors.find((c) => c.homeAway === 'away') || competitors[1] || {};
  const state = ev?.status?.type?.state || 'pre';
  const status = state === 'in' ? 'live' : state === 'post' ? 'finished' : 'upcoming';

  return {
    id: String(ev?.id || ''),
    league: leagueKey,
    leagueName: fallbackLeagueName,
    espnSlug: ev?._espnSlug || leagueKey,
    status,
    statusText: String(
      ev?.status?.type?.shortDetail || ev?.status?.type?.description || (status === 'upcoming' ? 'Scheduled' : 'FT')
    ),
    clockDisplay: String(ev?.status?.displayClock || ''),
    startTimeIso: String(ev?.date || ''),
    venue: String(comp?.venue?.fullName || ''),
    home: {
      id: String(homeComp?.team?.id || ''),
      name: String(homeComp?.team?.displayName || homeComp?.team?.name || 'Home'),
      shortName: String(homeComp?.team?.abbreviation || homeComp?.team?.shortDisplayName || 'HOM'),
      badge: String(homeComp?.team?.logo || homeComp?.team?.logos?.[0]?.href || ''),
      score: status === 'upcoming' ? '' : String(homeComp?.score ?? '0'),
    },
    away: {
      id: String(awayComp?.team?.id || ''),
      name: String(awayComp?.team?.displayName || awayComp?.team?.name || 'Away'),
      shortName: String(awayComp?.team?.abbreviation || awayComp?.team?.shortDisplayName || 'AWY'),
      badge: String(awayComp?.team?.logo || awayComp?.team?.logos?.[0]?.href || ''),
      score: status === 'upcoming' ? '' : String(awayComp?.score ?? '0'),
    },
    source: 'ESPN',
  };
}

function mapSdbEvent(ev, leagueKey, leagueName) {
  const rawStatus = String(ev?.strStatus || '').toLowerCase();
  const hasScore = ev?.intHomeScore !== null && ev?.intHomeScore !== undefined && ev?.intHomeScore !== '';
  let status = 'upcoming';
  if (rawStatus.includes('match finished') || rawStatus === 'ft' || rawStatus === 'aet' || (hasScore && !rawStatus.includes('not'))) {
    status = 'finished';
  }
  if (rawStatus.includes('live') || rawStatus.includes('1h') || rawStatus.includes('2h') || rawStatus.includes('ht')) {
    status = 'live';
  }
  const iso = ev?.strTimestamp
    ? String(ev.strTimestamp).endsWith('Z')
      ? ev.strTimestamp
      : `${ev.strTimestamp}Z`
    : ev?.dateEvent
      ? `${ev.dateEvent}T${ev.strTime || '15:00:00'}Z`
      : '';

  return {
    id: String(ev?.idEvent || ''),
    league: leagueKey,
    leagueName,
    status,
    statusText: String(ev?.strStatus || (status === 'finished' ? 'FT' : 'Scheduled')),
    clockDisplay: String(ev?.strProgress || ''),
    startTimeIso: iso,
    venue: String(ev?.strVenue || ev?.strCity || ''),
    home: {
      id: String(ev?.idHomeTeam || ''),
      name: String(ev?.strHomeTeam || 'Home'),
      shortName: String(ev?.strHomeTeam || 'HOM').slice(0, 3).toUpperCase(),
      badge: String(ev?.strHomeTeamBadge || ''),
      score: status === 'upcoming' ? '' : String(ev?.intHomeScore ?? '0'),
    },
    away: {
      id: String(ev?.idAwayTeam || ''),
      name: String(ev?.strAwayTeam || 'Away'),
      shortName: String(ev?.strAwayTeam || 'AWY').slice(0, 3).toUpperCase(),
      badge: String(ev?.strAwayTeamBadge || ''),
      score: status === 'upcoming' ? '' : String(ev?.intAwayScore ?? '0'),
    },
    source: 'TheSportsDB',
  };
}

async function getScoreboard(leagueKey) {
  const meta = LEAGUE_META[leagueKey];
  if (!meta) return [];

  if (leagueKey === 'eth.1') {
    const [nextJson, pastJson] = await Promise.all([
      fetchJsonSafe('https://www.thesportsdb.com/api/v1/json/123/eventsnextleague.php?id=4959'),
      fetchJsonSafe('https://www.thesportsdb.com/api/v1/json/123/eventspastleague.php?id=4959'),
    ]);
    const nextEvents = Array.isArray(nextJson?.events) ? nextJson.events : [];
    const pastEvents = Array.isArray(pastJson?.events) ? pastJson.events : [];
    const seen = new Set();
    const merged = [];
    for (const ev of [...nextEvents, ...pastEvents]) {
      const m = mapSdbEvent(ev, leagueKey, meta.name);
      if (m.id && !seen.has(m.id)) {
        seen.add(m.id);
        merged.push(m);
      }
    }
    return merged.slice(0, 20);
  }

  if (leagueKey === 'intl') {
    const slugs = ['caf.nations', 'fifa.world', 'fifa.friendly'];
    const results = await Promise.all(
      slugs.map((slug) =>
        fetchJsonSafe(`https://site.api.espn.com/apis/site/v2/sports/soccer/${slug}/scoreboard`).then((j) => ({
          slug,
          json: j,
        }))
      )
    );
    const matches = [];
    for (const { slug, json } of results) {
      const leagueLabel = String(json?.leagues?.[0]?.name || meta.name);
      for (const ev of json?.events || []) {
        ev._espnSlug = slug;
        matches.push(mapEspnEvent(ev, leagueKey, leagueLabel));
      }
    }
    return matches.slice(0, 20);
  }

  const json = await fetchJsonSafe(
    `https://site.api.espn.com/apis/site/v2/sports/soccer/${meta.espnSlug}/scoreboard`
  );
  const events = Array.isArray(json?.events) ? json.events : [];
  return events.map((ev) => {
    ev._espnSlug = meta.espnSlug;
    return mapEspnEvent(ev, leagueKey, meta.name);
  });
}

async function getStandings(leagueKey) {
  const meta = LEAGUE_META[leagueKey];
  if (!meta) return [];

  if (leagueKey === 'eth.1') {
    let tableJson = await fetchJsonSafe(
      'https://www.thesportsdb.com/api/v1/json/123/lookuptable.php?l=4959&s=2026-2027'
    );
    if (!Array.isArray(tableJson?.table) || tableJson.table.length === 0) {
      tableJson = await fetchJsonSafe(
        'https://www.thesportsdb.com/api/v1/json/123/lookuptable.php?l=4959&s=2025-2026'
      );
    }
    const rows = Array.isArray(tableJson?.table) ? tableJson.table : [];
    return rows.map((r, idx) => ({
      rank: Number(r.intRank || idx + 1),
      teamId: String(r.idTeam || ''),
      teamName: String(r.strTeam || 'Club'),
      badge: String(r.strBadge || ''),
      played: Number(r.intPlayed || 0),
      won: Number(r.intWin || 0),
      drawn: Number(r.intDraw || 0),
      lost: Number(r.intLoss || 0),
      gd: Number(r.intGoalDifference || 0),
      points: Number(r.intPoints || 0),
      form: String(r.strForm || ''),
      group: String(r.strGroup || ''),
      note: String(r.strDescription || ''),
    }));
  }

  const espnSlug = leagueKey === 'intl' ? 'caf.nations' : meta.espnSlug;
  const json = await fetchJsonSafe(`https://site.api.espn.com/apis/v2/sports/soccer/${espnSlug}/standings`);
  const groups = Array.isArray(json?.children) ? json.children : [];
  const entries = [];
  for (const g of groups) {
    const gName = groups.length > 1 ? String(g.name || '') : '';
    const gEntries = Array.isArray(g?.standings?.entries) ? g.standings.entries : [];
    for (let i = 0; i < gEntries.length; i += 1) {
      const e = gEntries[i];
      const statMap = new Map();
      for (const s of e?.stats || []) {
        statMap.set(s.name, s);
      }
      entries.push({
        rank: Number(statMap.get('rank')?.value ?? i + 1),
        teamId: String(e?.team?.id || ''),
        teamName: String(e?.team?.displayName || e?.team?.name || 'Club'),
        badge: String(e?.team?.logos?.[0]?.href || ''),
        played: Number(statMap.get('gamesPlayed')?.value ?? 0),
        won: Number(statMap.get('wins')?.value ?? 0),
        drawn: Number(statMap.get('ties')?.value ?? 0),
        lost: Number(statMap.get('losses')?.value ?? 0),
        gd: Number(statMap.get('pointDifferential')?.value ?? 0),
        points: Number(statMap.get('points')?.value ?? 0),
        form: '',
        group: gName,
        note: String(e?.note?.description || ''),
      });
    }
  }
  return entries;
}

function buildStatMap(statsArr) {
  const map = new Map();
  for (const s of statsArr || []) {
    if (s?.name) map.set(s.name, s.displayValue ?? s.value ?? '0');
  }
  return map;
}

function estimateXg(map, goalsFallback = 0) {
  const rawXg = map.get('expectedGoals');
  if (rawXg !== undefined && rawXg !== '') return String(rawXg);
  const onTarget = Number(map.get('shotsOnTarget') || 0);
  const totalShots = Number(map.get('totalShots') || 0);
  const blocked = Number(map.get('blockedShots') || 0);
  const pkGoals = Number(map.get('penaltyKickGoals') || 0);
  if (totalShots === 0 && onTarget === 0) {
    return goalsFallback > 0 ? (goalsFallback * 0.85).toFixed(2) : '0.00';
  }
  const offTarget = Math.max(0, totalShots - onTarget - blocked);
  const val = onTarget * 0.31 + offTarget * 0.06 + blocked * 0.04 + pkGoals * 0.76;
  return val.toFixed(2);
}

function formatPassAcc(map) {
  const acc = Number(map.get('accuratePasses') || 0);
  const tot = Number(map.get('totalPasses') || 0);
  if (tot > 0) return `${Math.round((acc / tot) * 100)}%`;
  const pct = Number(map.get('passPct') || 0);
  if (pct > 0 && pct <= 1) return `${Math.round(pct * 100)}%`;
  if (pct > 1) return `${Math.round(pct)}%`;
  return '—';
}

async function getMatchSummary(leagueKey, eventId, customSlug) {
  if (!SAFE_EVENT_ID_RE.test(eventId)) return null;
  const meta = LEAGUE_META[leagueKey];
  if (!meta) return null;

  if (leagueKey === 'eth.1') {
    const [evJson, statsJson, lineupsJson, tlJson] = await Promise.all([
      fetchJsonSafe(`https://www.thesportsdb.com/api/v1/json/123/lookupevent.php?id=${encodeURIComponent(eventId)}`),
      fetchJsonSafe(`https://www.thesportsdb.com/api/v1/json/123/lookupeventstats.php?id=${encodeURIComponent(eventId)}`),
      fetchJsonSafe(`https://www.thesportsdb.com/api/v1/json/123/lookuplineup.php?id=${encodeURIComponent(eventId)}`),
      fetchJsonSafe(`https://www.thesportsdb.com/api/v1/json/123/lookuptimeline.php?id=${encodeURIComponent(eventId)}`),
    ]);
    const ev = evJson?.events?.[0];
    const statRows = Array.isArray(statsJson?.eventstats) ? statsJson.eventstats : [];
    const findSdbStat = (needle) =>
      statRows.find((s) => String(s.strStat || '').toLowerCase().includes(needle));
    const poss = findSdbStat('possession');
    const sot = findSdbStat('shots on');
    const shots = findSdbStat('total shots');
    const passes = findSdbStat('passes');
    const corners = findSdbStat('corner');
    const fouls = findSdbStat('foul');

    const lineups = Array.isArray(lineupsJson?.lineup) ? lineupsJson.lineup : [];
    const homeTeamName = String(ev?.strHomeTeam || 'Home');
    const awayTeamName = String(ev?.strAwayTeam || 'Away');
    const splitLineup = (teamName) => {
      const items = lineups.filter((l) => l.strTeam === teamName);
      return {
        teamName,
        formation: String(items[0]?.strFormation || '4-3-3'),
        starters: items
          .filter((l) => l.strSubstitute !== 'Yes')
          .map((l) => ({
            name: String(l.strPlayer || ''),
            position: String(l.strPositionShort || l.strPosition || ''),
            jersey: String(l.intSquadNumber || ''),
          })),
        bench: items
          .filter((l) => l.strSubstitute === 'Yes')
          .map((l) => ({
            name: String(l.strPlayer || ''),
            position: String(l.strPositionShort || l.strPosition || ''),
            jersey: String(l.intSquadNumber || ''),
          })),
      };
    };

    const timeline = Array.isArray(tlJson?.timeline) ? tlJson.timeline : [];
    return {
      eventId,
      hasLiveStats: statRows.length > 0,
      stats: {
        possessionHome: Number(poss?.intHome || 50),
        possessionAway: Number(poss?.intAway || 50),
        shotsOnTargetHome: String(sot?.intHome ?? '—'),
        shotsOnTargetAway: String(sot?.intAway ?? '—'),
        totalShotsHome: String(shots?.intHome ?? '—'),
        totalShotsAway: String(shots?.intAway ?? '—'),
        xgHome: sot ? (Number(sot.intHome || 0) * 0.31).toFixed(2) : '—',
        xgAway: sot ? (Number(sot.intAway || 0) * 0.31).toFixed(2) : '—',
        passAccuracyHome: passes ? `${passes.intHome}%` : '—',
        passAccuracyAway: passes ? `${passes.intAway}%` : '—',
        cornersHome: String(corners?.intHome ?? '—'),
        cornersAway: String(corners?.intAway ?? '—'),
        foulsHome: String(fouls?.intHome ?? '—'),
        foulsAway: String(fouls?.intAway ?? '—'),
      },
      lineups: [splitLineup(homeTeamName), splitLineup(awayTeamName)],
      headToHead: [],
      keyEvents: timeline.slice(0, 12).map((t) => ({
        minute: String(t.intTime || ''),
        type: String(t.strTimeline || ''),
        text: `${t.strTimelineDetail || ''} ${t.strPlayer || ''}`.trim(),
        teamName: String(t.strTeam || ''),
      })),
    };
  }

  const slug = customSlug && /^[a-z0-9.]+$/i.test(customSlug) ? customSlug : meta.espnSlug || 'eng.1';
  const sum = await fetchJsonSafe(
    `https://site.api.espn.com/apis/site/v2/sports/soccer/${slug}/summary?event=${encodeURIComponent(eventId)}`
  );
  if (!sum) return null;

  const comp = sum?.header?.competitions?.[0];
  const competitors = comp?.competitors || [];
  const homeComp = competitors.find((c) => c.homeAway === 'home') || competitors[0];
  const awayComp = competitors.find((c) => c.homeAway === 'away') || competitors[1];
  const homeId = String(homeComp?.team?.id || '');

  const boxTeams = Array.isArray(sum.boxscore?.teams) ? sum.boxscore.teams : [];
  const homeBox = boxTeams.find((t) => String(t.team?.id) === homeId) || boxTeams[0];
  const awayBox = boxTeams.find((t) => String(t.team?.id) !== String(homeBox?.team?.id)) || boxTeams[1];

  const hMap = buildStatMap(homeBox?.statistics);
  const aMap = buildStatMap(awayBox?.statistics);
  const hasStats = hMap.has('possessionPct') || hMap.has('shotsOnTarget') || hMap.has('totalShots');

  const hPoss = Number(hMap.get('possessionPct') ?? 50);
  const aPoss = Number(aMap.get('possessionPct') ?? (100 - hPoss));

  const lineups = (Array.isArray(sum.rosters) ? sum.rosters : []).map((r) => {
    const players = Array.isArray(r.roster) ? r.roster : [];
    return {
      teamName: String(r.team?.displayName || 'Team'),
      formation: String(r.formation || '4-3-3'),
      starters: players
        .filter((p) => p.starter)
        .map((p) => ({
          name: String(p.athlete?.displayName || ''),
          position: String(p.position?.abbreviation || ''),
          jersey: String(p.jersey || ''),
        })),
      bench: players
        .filter((p) => !p.starter)
        .slice(0, 9)
        .map((p) => ({
          name: String(p.athlete?.displayName || ''),
          position: String(p.position?.abbreviation || ''),
          jersey: String(p.jersey || ''),
        })),
    };
  });

  const h2hEvents = [];
  for (const grp of sum.headToHeadGames || []) {
    for (const ev of grp?.events || []) {
      const c0 = ev?.competitors?.[0];
      const c1 = ev?.competitors?.[1];
      if (!c0 || !c1) continue;
      const hm = ev.competitors.find((c) => c.homeAway === 'home') || c0;
      const aw = ev.competitors.find((c) => c.homeAway === 'away') || c1;
      h2hEvents.push({
        date: String(ev.date || '').slice(0, 10),
        competition: String(ev.competitionName || ''),
        homeTeam: String(hm.team?.displayName || ''),
        homeScore: String(hm.score ?? '0'),
        awayTeam: String(aw.team?.displayName || ''),
        awayScore: String(aw.score ?? '0'),
      });
    }
  }

  const keyEvents = (Array.isArray(sum.keyEvents) ? sum.keyEvents : [])
    .filter((k) => {
      const t = String(k.type?.type || '').toLowerCase();
      return t.includes('goal') || t.includes('card') || k.scoringPlay;
    })
    .slice(0, 14)
    .map((k) => ({
      minute: String(k.clock?.displayValue || ''),
      type: String(k.type?.text || k.type?.type || 'Event'),
      text: String(k.shortText || k.text || ''),
      teamName: String(k.team?.displayName || ''),
    }));

  return {
    eventId,
    hasLiveStats: hasStats,
    stats: {
      possessionHome: Number.isFinite(hPoss) ? hPoss : 50,
      possessionAway: Number.isFinite(aPoss) ? aPoss : 50,
      shotsOnTargetHome: String(hMap.get('shotsOnTarget') ?? '—'),
      shotsOnTargetAway: String(aMap.get('shotsOnTarget') ?? '—'),
      totalShotsHome: String(hMap.get('totalShots') ?? '—'),
      totalShotsAway: String(aMap.get('totalShots') ?? '—'),
      xgHome: hasStats ? estimateXg(hMap, Number(homeComp?.score || 0)) : '—',
      xgAway: hasStats ? estimateXg(aMap, Number(awayComp?.score || 0)) : '—',
      passAccuracyHome: hasStats ? formatPassAcc(hMap) : '—',
      passAccuracyAway: hasStats ? formatPassAcc(aMap) : '—',
      cornersHome: String(hMap.get('wonCorners') ?? '—'),
      cornersAway: String(aMap.get('wonCorners') ?? '—'),
      foulsHome: String(hMap.get('foulsCommitted') ?? '—'),
      foulsAway: String(aMap.get('foulsCommitted') ?? '—'),
    },
    lineups,
    headToHead: h2hEvents.slice(0, 5),
    keyEvents,
  };
}

export default async function handler(req) {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const u = new URL(req.url);
  const action = String(u.searchParams.get('action') || 'scoreboard');
  const league = String(u.searchParams.get('league') || 'eng.1');
  const eventId = String(u.searchParams.get('eventId') || '');
  const espnSlug = String(u.searchParams.get('espnSlug') || '');

  if (!(league in LEAGUE_META)) {
    return new Response(JSON.stringify({ ok: false, error: 'Unsupported league.' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
    });
  }

  try {
    if (action === 'scoreboard') {
      const matches = await getScoreboard(league);
      return new Response(JSON.stringify({ ok: true, league, matches }), {
        status: 200,
        headers: {
          'Content-Type': 'application/json',
          'Cache-Control': 'public, max-age=30',
          ...CORS_HEADERS,
        },
      });
    }

    if (action === 'standings') {
      const standings = await getStandings(league);
      return new Response(JSON.stringify({ ok: true, league, standings }), {
        status: 200,
        headers: {
          'Content-Type': 'application/json',
          'Cache-Control': 'public, max-age=120',
          ...CORS_HEADERS,
        },
      });
    }

    if (action === 'summary') {
      if (!SAFE_EVENT_ID_RE.test(eventId)) {
        return new Response(JSON.stringify({ ok: false, error: 'Invalid eventId.' }), {
          status: 400,
          headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
        });
      }
      const summary = await getMatchSummary(league, eventId, espnSlug);
      return new Response(JSON.stringify({ ok: Boolean(summary), summary }), {
        status: summary ? 200 : 404,
        headers: {
          'Content-Type': 'application/json',
          'Cache-Control': 'public, max-age=30',
          ...CORS_HEADERS,
        },
      });
    }

    return new Response(JSON.stringify({ ok: false, error: 'Unsupported sports action.' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
    });
  } catch {
    return new Response(JSON.stringify({ ok: false, error: 'Sports data feed temporarily unavailable.' }), {
      status: 502,
      headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
    });
  }
}
