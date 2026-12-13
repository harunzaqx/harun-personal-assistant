export const config = {
  runtime: 'edge',
};

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Range, Authorization',
};

const PIPED_MIRRORS = [
  'https://pipedapi.kavin.rocks',
  'https://pipedapi.adminforge.de',
  'https://api.piped.private.coffee',
  'https://pipedapi.tokhmi.xyz',
];

const INVIDIOUS_MIRRORS = [
  'https://inv.nadeko.net',
  'https://invidious.nerdvpn.de',
  'https://yewtu.be',
  'https://iv.melmac.space',
];

const COBALT_MIRRORS = [
  'https://api.cobalt.tools',
  'https://cobalt-api.kwiatekmiki.com',
];

function isPrivateOrReservedIp(ipRaw) {
  let ip = String(ipRaw || '').replace(/^\[|\]$/g, '').toLowerCase();
  if (!ip) return true;
  if (ip.startsWith('::ffff:')) ip = ip.slice(7);

  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }

  if (ip.includes(':')) {
    if (ip === '::' || ip === '::1') return true;
    if (ip.startsWith('fe80:') || ip.startsWith('fc') || ip.startsWith('fd')) return true;
    return false;
  }

  return false;
}

function isSafePublicHttpUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    if (u.username || u.password) return false;
    const host = u.hostname.replace(/^\[|\]$/g, '').toLowerCase();
    if (
      !host ||
      host === 'localhost' ||
      host === 'metadata.google.internal' ||
      host.endsWith('.internal') ||
      host.endsWith('.local') ||
      host.endsWith('.localhost')
    ) {
      return false;
    }
    if (/^\d+$/.test(host) || /^0x[0-9a-f]+$/i.test(host)) return false;
    if (isPrivateOrReservedIp(host)) return false;
    return true;
  } catch {
    return false;
  }
}

async function fetchSafeWithTimeout(url, init = {}, timeoutMs = 4500, maxRedirects = 3) {
  let current = url;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    if (!isSafePublicHttpUrl(current)) {
      throw new Error('Unsafe URL target blocked.');
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const resp = await fetch(current, {
        ...init,
        redirect: 'manual',
        signal: controller.signal,
      });
      if (resp.status >= 300 && resp.status < 400) {
        const loc = resp.headers.get('location');
        if (!loc) return resp;
        current = new URL(loc, current).toString();
        continue;
      }
      return resp;
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error('Too many redirects');
}

function extractYouTubeId(rawUrl) {
  try {
    const u = new URL(rawUrl);
    const host = u.hostname.toLowerCase();
    if (host === 'youtu.be') {
      const id = u.pathname.split('/').filter(Boolean)[0] || '';
      return /^[a-zA-Z0-9_-]{6,20}$/.test(id) ? id : '';
    }
    if (host.endsWith('youtube.com') || host.endsWith('youtube-nocookie.com')) {
      if (u.pathname.startsWith('/shorts/') || u.pathname.startsWith('/embed/') || u.pathname.startsWith('/live/')) {
        const id = u.pathname.split('/').filter(Boolean)[1] || '';
        return /^[a-zA-Z0-9_-]{6,20}$/.test(id) ? id : '';
      }
      const v = u.searchParams.get('v') || '';
      return /^[a-zA-Z0-9_-]{6,20}$/.test(v) ? v : '';
    }
  } catch {
    // ignore
  }
  return '';
}

function decodeHtmlEntities(str) {
  return String(str || '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

function extractMetaTag(html, key) {
  const re1 = new RegExp(
    `<meta[^>]+(?:property|name)=["']${key}["'][^>]+content=["']([^"']+)["']`,
    'i'
  );
  const m1 = html.match(re1);
  if (m1?.[1]) return decodeHtmlEntities(m1[1].trim());

  const re2 = new RegExp(
    `<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${key}["']`,
    'i'
  );
  const m2 = html.match(re2);
  return m2?.[1] ? decodeHtmlEntities(m2[1].trim()) : '';
}

async function resolveYouTube(videoId, pageOrigin) {
  const streams = [];
  let audioUrl = '';
  let title = `YouTube Video (${videoId})`;
  let thumbnail = `https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/hqdefault.jpg`;

  // 1. Race Piped mirrors
  try {
    const piped = await Promise.any(
      PIPED_MIRRORS.map(async (mirror) => {
        const r = await fetchSafeWithTimeout(`${mirror}/streams/${encodeURIComponent(videoId)}`, {}, 3500);
        if (!r.ok) throw new Error('piped non-ok');
        const json = await r.json();
        if (!json.hls && (!Array.isArray(json.videoStreams) || json.videoStreams.length === 0)) {
          throw new Error('no piped streams');
        }
        return json;
      })
    );
    if (piped.title) title = piped.title;
    if (piped.thumbnailUrl) thumbnail = piped.thumbnailUrl;
    if (piped.hls) {
      streams.push({
        url: piped.hls,
        quality: 'Adaptive HLS',
        mimeType: 'application/x-mpegURL',
        isHls: true,
      });
    }
    const muxed = (piped.videoStreams || []).filter((v) => !v.videoOnly && v.url);
    for (const m of muxed.slice(0, 3)) {
      if (isSafePublicHttpUrl(m.url)) {
        streams.push({
          url: m.url,
          quality: m.quality || 'HD',
          mimeType: m.mimeType || 'video/mp4',
          isHls: false,
        });
      }
    }
    const bestAudio = (piped.audioStreams || [])
      .filter((a) => a.url && isSafePublicHttpUrl(a.url))
      .sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0))[0];
    if (bestAudio?.url) audioUrl = bestAudio.url;
  } catch {
    // fallback to Invidious
  }

  if (streams.length === 0) {
    try {
      const inv = await Promise.any(
        INVIDIOUS_MIRRORS.map(async (mirror) => {
          const r = await fetchSafeWithTimeout(`${mirror}/api/v1/videos/${encodeURIComponent(videoId)}`, {}, 3500);
          if (!r.ok) throw new Error('inv non-ok');
          const json = await r.json();
          if (!json.hlsUrl && (!Array.isArray(json.formatStreams) || json.formatStreams.length === 0)) {
            throw new Error('no inv streams');
          }
          return json;
        })
      );
      if (inv.title) title = inv.title;
      if (inv.hlsUrl) {
        streams.push({
          url: inv.hlsUrl,
          quality: 'Adaptive HLS',
          mimeType: 'application/x-mpegURL',
          isHls: true,
        });
      }
      for (const fs of (inv.formatStreams || []).slice(0, 3)) {
        if (fs.url && isSafePublicHttpUrl(fs.url)) {
          streams.push({
            url: fs.url,
            quality: fs.qualityLabel || 'HD',
            mimeType: fs.type || 'video/mp4',
            isHls: false,
          });
        }
      }
      if (!audioUrl) {
        const bestInvAudio = (inv.adaptiveFormats || [])
          .filter((f) => f.url && (f.type || '').startsWith('audio/') && isSafePublicHttpUrl(f.url))
          .sort((a, b) => Number(b.bitrate || 0) - Number(a.bitrate || 0))[0];
        if (bestInvAudio?.url) audioUrl = bestInvAudio.url;
      }
    } catch {
      // continue to oEmbed + canonical embed fallback
    }
  }

  // Enrich title via YouTube oEmbed if still generic
  if (title.startsWith('YouTube Video (')) {
    try {
      const oe = await fetchSafeWithTimeout(
        `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}&format=json`,
        {},
        2200
      );
      if (oe.ok) {
        const oj = await oe.json();
        if (oj.title) title = oj.title;
        if (oj.thumbnail_url) thumbnail = oj.thumbnail_url;
      }
    } catch {
      // ignore
    }
  }

  const originParam = pageOrigin ? `&origin=${encodeURIComponent(pageOrigin)}` : '';
  const embedUrl = `https://www.youtube.com/embed/${encodeURIComponent(videoId)}?autoplay=1&rel=0&modestbranding=1&playsinline=1${originParam}`;

  return {
    ok: true,
    title,
    thumbnail,
    mediaType: 'video',
    streams,
    audioUrl: audioUrl || undefined,
    embedUrl,
  };
}

async function tryCobaltResolve(targetUrl) {
  try {
    const res = await Promise.any(
      COBALT_MIRRORS.map(async (mirror) => {
        const r = await fetchSafeWithTimeout(
          mirror,
          {
            method: 'POST',
            headers: {
              Accept: 'application/json',
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              url: targetUrl,
              downloadMode: 'auto',
              videoQuality: '720',
            }),
          },
          4200
        );
        if (!r.ok) throw new Error('cobalt non-ok');
        const json = await r.json();
        if (!json || (json.status === 'error') || (!json.url && !Array.isArray(json.picker))) {
          throw new Error('cobalt empty');
        }
        return json;
      })
    );

    const streams = [];
    if (res.url && isSafePublicHttpUrl(res.url)) {
      streams.push({
        url: res.url,
        quality: '720p',
        mimeType: 'video/mp4',
        isHls: /\.m3u8(\?|$)/i.test(res.url),
      });
    }
    if (Array.isArray(res.picker)) {
      for (const item of res.picker.slice(0, 4)) {
        if (item?.url && isSafePublicHttpUrl(item.url)) {
          streams.push({
            url: item.url,
            quality: item.type || 'HD',
            mimeType: item.type === 'audio' ? 'audio/mpeg' : 'video/mp4',
            isHls: /\.m3u8(\?|$)/i.test(item.url),
          });
        }
      }
    }
    if (streams.length > 0) {
      return {
        ok: true,
        title: res.filename || 'Resolved Social Stream',
        thumbnail: '',
        mediaType: 'video',
        streams,
      };
    }
  } catch {
    // fallback to OpenGraph extraction
  }
  return null;
}

async function resolveOpenGraphOrDirect(targetUrl) {
  // Check Google Drive / Dropbox quick transforms
  try {
    const u = new URL(targetUrl);
    const host = u.hostname.toLowerCase();

    if (host.includes('drive.google.com') || host.includes('docs.google.com')) {
      const m = u.pathname.match(/\/file\/d\/([a-zA-Z0-9_-]{10,})/);
      const driveId = m?.[1] || u.searchParams.get('id') || '';
      if (driveId) {
        return {
          ok: true,
          title: `Google Drive Media (${driveId.slice(0, 8)})`,
          thumbnail: '',
          mediaType: 'video',
          streams: [
            {
              url: `https://drive.google.com/uc?export=download&id=${encodeURIComponent(driveId)}`,
              quality: 'Original',
              mimeType: 'video/mp4',
              isHls: false,
            },
          ],
          embedUrl: `https://drive.google.com/file/d/${encodeURIComponent(driveId)}/preview`,
        };
      }
    }

    if (host.includes('dropbox.com') || host.includes('dropboxusercontent.com')) {
      const next = new URL(u.toString());
      next.searchParams.delete('dl');
      next.searchParams.set('raw', '1');
      return {
        ok: true,
        title: decodeURIComponent(next.pathname.split('/').pop() || 'Dropbox Stream'),
        thumbnail: '',
        mediaType: /\.(mp3|m4a|ogg|wav|flac)(\?|$)/i.test(next.pathname) ? 'audio' : 'video',
        streams: [
          {
            url: next.toString(),
            quality: 'Original',
            mimeType: /\.(mp3|m4a|ogg|wav|flac)(\?|$)/i.test(next.pathname) ? 'audio/mpeg' : 'video/mp4',
            isHls: /\.m3u8(\?|$)/i.test(next.pathname),
          },
        ],
      };
    }

    if (host.endsWith('vimeo.com')) {
      const m = u.pathname.match(/\/(?:video\/)?(\d{5,14})/);
      if (m) {
        return {
          ok: true,
          title: `Vimeo Video #${m[1]}`,
          thumbnail: '',
          mediaType: 'video',
          streams: [],
          embedUrl: `https://player.vimeo.com/video/${encodeURIComponent(m[1])}?autoplay=1`,
        };
      }
    }

    if (/\.(mp4|webm|mov|m3u8|mp3|m4a|ogg|wav|flac)(\?|$|#)/i.test(u.pathname)) {
      const isAudio = /\.(mp3|m4a|ogg|wav|flac)(\?|$|#)/i.test(u.pathname);
      const isHls = /\.m3u8(\?|$|#)/i.test(u.pathname);
      return {
        ok: true,
        title: decodeURIComponent(u.pathname.split('/').pop() || 'Direct Media Stream'),
        thumbnail: '',
        mediaType: isAudio ? 'audio' : 'video',
        streams: [
          {
            url: targetUrl,
            quality: isHls ? 'HLS' : 'Direct',
            mimeType: isAudio ? 'audio/mpeg' : isHls ? 'application/x-mpegURL' : 'video/mp4',
            isHls,
          },
        ],
        audioUrl: isAudio ? targetUrl : undefined,
      };
    }
  } catch {
    // ignore
  }

  // Try Cobalt for social URLs first
  const cobalt = await tryCobaltResolve(targetUrl);
  if (cobalt) return cobalt;

  // Fetch HTML for OpenGraph / Twitter Card / <video> tags
  try {
    const res = await fetchSafeWithTimeout(
      targetUrl,
      {
        headers: {
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        },
      },
      5500
    );
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (ct.startsWith('video/') || ct.startsWith('audio/')) {
      const isAudio = ct.startsWith('audio/');
      return {
        ok: true,
        title: new URL(targetUrl).hostname + ' Stream',
        thumbnail: '',
        mediaType: isAudio ? 'audio' : 'video',
        streams: [{ url: targetUrl, quality: 'Direct', mimeType: ct.split(';')[0], isHls: false }],
        audioUrl: isAudio ? targetUrl : undefined,
      };
    }

    if (res.ok && ct.includes('text/html')) {
      const html = (await res.text()).slice(0, 260_000);
      const titleTag = html.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1]?.trim() || '';
      const ogTitle = extractMetaTag(html, 'og:title') || extractMetaTag(html, 'twitter:title') || decodeHtmlEntities(titleTag);
      const ogImage = extractMetaTag(html, 'og:image') || extractMetaTag(html, 'twitter:image');
      const candidates = [
        extractMetaTag(html, 'og:video:secure_url'),
        extractMetaTag(html, 'og:video:url'),
        extractMetaTag(html, 'og:video'),
        extractMetaTag(html, 'twitter:player:stream'),
      ].filter((u) => u && isSafePublicHttpUrl(u));

      const ogAudio = extractMetaTag(html, 'og:audio:secure_url') || extractMetaTag(html, 'og:audio');
      const videoTagMatch = html.match(/<(?:video|source)[^>]+src=["']([^"']+)["']/i)?.[1];
      if (videoTagMatch) {
        try {
          const abs = new URL(decodeHtmlEntities(videoTagMatch), targetUrl).toString();
          if (isSafePublicHttpUrl(abs) && !candidates.includes(abs)) {
            candidates.push(abs);
          }
        } catch {
          // ignore invalid relative url
        }
      }

      const streams = candidates.map((u) => ({
        url: u,
        quality: 'Extracted',
        mimeType: /\.m3u8(\?|$)/i.test(u) ? 'application/x-mpegURL' : 'video/mp4',
        isHls: /\.m3u8(\?|$)/i.test(u),
      }));

      return {
        ok: streams.length > 0 || Boolean(ogAudio),
        title: ogTitle || 'Web Media Link',
        thumbnail: ogImage && isSafePublicHttpUrl(ogImage) ? ogImage : '',
        mediaType: ogAudio && streams.length === 0 ? 'audio' : 'video',
        streams,
        audioUrl: ogAudio && isSafePublicHttpUrl(ogAudio) ? ogAudio : undefined,
      };
    }
  } catch {
    // fall through
  }

  return {
    ok: false,
    title: 'External Stream',
    thumbnail: '',
    mediaType: 'video',
    streams: [],
    error: 'Could not extract direct playable stream from this URL.',
  };
}

export default async function handler(req) {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const reqUrl = new URL(req.url);
  let targetUrl = reqUrl.searchParams.get('url') || '';
  if (!targetUrl && req.method === 'POST') {
    try {
      const body = await req.json();
      targetUrl = String(body?.url || '').trim();
    } catch {
      targetUrl = '';
    }
  }

  targetUrl = targetUrl.trim();
  if (!isSafePublicHttpUrl(targetUrl)) {
    return new Response(JSON.stringify({ ok: false, error: 'Invalid or unsafe external URL.' }), {
      status: 400,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
    });
  }

  const originHeader = req.headers.get('origin') || reqUrl.origin;
  const ytId = extractYouTubeId(targetUrl);
  const result = ytId
    ? await resolveYouTube(ytId, originHeader)
    : await resolveOpenGraphOrDirect(targetUrl);

  return new Response(JSON.stringify(result), {
    status: 200,
    headers: {
      ...CORS_HEADERS,
      'Content-Type': 'application/json',
      'Cache-Control': 'public, max-age=180',
    },
  });
}
