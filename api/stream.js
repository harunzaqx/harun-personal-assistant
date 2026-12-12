export const config = {
  runtime: 'edge',
};

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
  'Access-Control-Allow-Headers': 'Range, Content-Type, Accept, Origin',
  'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Accept-Ranges, Content-Type',
  'Access-Control-Max-Age': '86400',
};

function jsonError(status, message) {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...CORS_HEADERS,
    },
  });
}

function isPrivateOrReservedIpv4(ip) {
  const parts = ip.split('.');
  if (parts.length !== 4) return false;
  const nums = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return true;
    // Reject leading-zero octal ambiguity like 0177.0.0.1
    if (part.length > 1 && part.startsWith('0')) return true;
    const n = Number(part);
    if (!Number.isInteger(n) || n < 0 || n > 255) return true;
    nums.push(n);
  }
  const [a, b, c] = nums;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true;
  if (a === 198 && b === 51 && c === 100) return true;
  if (a === 203 && b === 0 && c === 113) return true;
  if (a >= 224) return true;
  return false;
}

function isPrivateOrReservedIpv6(host) {
  const clean = host.toLowerCase().split('%')[0];
  if (clean === '::' || clean === '::1') return true;
  if (clean.startsWith('fc') || clean.startsWith('fd')) return true;
  if (/^fe[89ab][0-9a-f]:/.test(clean)) return true;
  if (clean.startsWith('ff')) return true;
  if (clean.startsWith('::ffff:')) {
    const mapped = clean.slice('::ffff:'.length);
    if (/^\d+\.\d+\.\d+\.\d+$/.test(mapped)) {
      return isPrivateOrReservedIpv4(mapped);
    }
    // Check hex mapped forms like ::ffff:7f00:1
    if (/^[0-9a-f]{1,4}:[0-9a-f]{1,4}$/.test(mapped)) {
      const [hi, lo] = mapped.split(':').map((h) => parseInt(h, 16));
      const ipv4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
      return isPrivateOrReservedIpv4(ipv4);
    }
    return true;
  }
  return false;
}

function isSafePublicHttpUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string' || rawUrl.length > 4096) return null;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;

    const host = parsed.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '').toLowerCase();
    if (!host) return null;

    if (
      host === 'localhost' ||
      host === 'metadata.google.internal' ||
      host === 'metadata' ||
      host.endsWith('.localhost') ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host.endsWith('.arpa')
    ) {
      return null;
    }

    // Disallow single-integer, hex, or octal-prefixed IP bypasses
    if (/^\d+$/.test(host) || /^0x[0-9a-f]+$/i.test(host)) return null;

    if (host.includes(':')) {
      if (isPrivateOrReservedIpv6(host)) return null;
    } else if (/^\d+(\.\d+){1,3}$/.test(host)) {
      if (isPrivateOrReservedIpv4(host)) return null;
    } else if (host.split('.').some((seg) => /^0[0-7]+$/.test(seg))) {
      return null;
    }

    return parsed;
  } catch {
    return null;
  }
}

export default async function handler(req) {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return jsonError(405, 'Method not allowed');
  }

  let reqUrl;
  try {
    reqUrl = new URL(req.url);
  } catch {
    return jsonError(400, 'Invalid request URL');
  }

  const targetParam = reqUrl.searchParams.get('url');
  const initialParsed = isSafePublicHttpUrl(targetParam);
  if (!initialParsed) {
    return jsonError(400, 'Invalid or blocked stream target URL.');
  }

  const upstreamHeaders = new Headers();
  const rangeHeader = req.headers.get('range');
  if (rangeHeader) {
    upstreamHeaders.set('Range', rangeHeader);
  }
  const acceptHeader = req.headers.get('accept');
  upstreamHeaders.set('Accept', acceptHeader || '*/*');
  upstreamHeaders.set(
    'User-Agent',
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
  );

  let currentUrl = initialParsed;
  const maxRedirects = 4;

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const controller = new AbortController();
    const connectTimer = setTimeout(() => controller.abort(), 12000);

    try {
      // Pass clean Origin/Referer for media hosts unless Google Drive download link
      if (!currentUrl.hostname.includes('drive.google.com')) {
        upstreamHeaders.set('Referer', `${currentUrl.origin}/`);
      } else {
        upstreamHeaders.delete('Referer');
      }

      const upstream = await fetch(currentUrl.toString(), {
        method: req.method === 'HEAD' ? 'HEAD' : 'GET',
        headers: upstreamHeaders,
        redirect: 'manual',
        signal: controller.signal,
      });
      clearTimeout(connectTimer);

      if (upstream.status >= 300 && upstream.status < 400) {
        const location = upstream.headers.get('location');
        if (!location) {
          return jsonError(502, 'Upstream redirect missing location');
        }
        const resolvedRedirect = new URL(location, currentUrl.toString()).toString();
        const safeNext = isSafePublicHttpUrl(resolvedRedirect);
        if (!safeNext) {
          return jsonError(403, 'Blocked redirect to unsafe destination.');
        }
        currentUrl = safeNext;
        continue;
      }

      const responseHeaders = new Headers(CORS_HEADERS);
      const passHeaders = ['content-type', 'content-length', 'content-range', 'etag', 'last-modified'];
      for (const h of passHeaders) {
        const val = upstream.headers.get(h);
        if (val) responseHeaders.set(h, val);
      }
      if (!responseHeaders.has('content-type')) {
        responseHeaders.set('content-type', 'application/octet-stream');
      }
      responseHeaders.set('Accept-Ranges', upstream.headers.get('accept-ranges') || 'bytes');
      if (upstream.ok) {
        responseHeaders.set('Cache-Control', 'public, max-age=300');
      }

      return new Response(req.method === 'HEAD' ? null : upstream.body, {
        status: upstream.status,
        statusText: upstream.statusText,
        headers: responseHeaders,
      });
    } catch (err) {
      clearTimeout(connectTimer);
      const isAbort = err instanceof Error && err.name === 'AbortError';
      return jsonError(isAbort ? 504 : 502, isAbort ? 'Upstream stream timed out.' : 'Upstream stream unreachable.');
    }
  }

  return jsonError(502, 'Too many upstream redirects.');
}
