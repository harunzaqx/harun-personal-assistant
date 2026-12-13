export const config = {
  runtime: 'edge',
};

const SHA256_HEX_RE = /^[a-f0-9]{64}$/i;
const SAFE_ID_RE = /^[a-zA-Z0-9_-]{4,80}$/;
const SAFE_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function isValidSupabaseUrl(rawUrl) {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') return Boolean(parsed.hostname);
    if (
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function getSupabaseConfig() {
  const url = String(process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '')
    .trim()
    .replace(/\/+$/, '');
  const key = String(
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
      process.env.SUPABASE_ANON_KEY ||
      process.env.VITE_SUPABASE_ANON_KEY ||
      ''
  ).trim();
  if (!isValidSupabaseUrl(url) || key.length < 16) return null;
  return { url, key };
}

function buildHeaders(req, extra = {}) {
  const headers = {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...extra,
  };
  const origin = req.headers.get('origin');
  if (origin) {
    try {
      const reqUrl = new URL(req.url);
      const originUrl = new URL(origin);
      const appUrl = process.env.APP_URL ? new URL(process.env.APP_URL) : null;
      if (originUrl.host === reqUrl.host || (appUrl && originUrl.origin === appUrl.origin)) {
        headers['Access-Control-Allow-Origin'] = origin;
        headers['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS';
        headers['Access-Control-Allow-Headers'] = 'Content-Type';
        headers['Vary'] = 'Origin';
      }
    } catch {
      // ignore invalid origin
    }
  }
  return headers;
}

function timingSafeEqualStr(a, b) {
  const strA = String(a || '');
  const strB = String(b || '');
  if (!strA || !strB) return false;
  const enc = new TextEncoder();
  const bufA = enc.encode(strA);
  const bufB = enc.encode(strB);
  const maxLen = Math.max(bufA.length, bufB.length);
  let diff = bufA.length ^ bufB.length;
  for (let i = 0; i < maxLen; i += 1) {
    diff |= (bufA[i] || 0) ^ (bufB[i] || 0);
  }
  return diff === 0;
}

async function sha256Hex(input) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(input || '')));
  const bytes = new Uint8Array(digest);
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

function parseEncryptedVault(raw) {
  if (!raw) return null;
  let obj = raw;
  if (typeof raw === 'string') {
    try {
      obj = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (
    !obj ||
    typeof obj !== 'object' ||
    typeof obj.iv !== 'string' ||
    obj.iv.length < 12 ||
    typeof obj.ciphertext !== 'string' ||
    obj.ciphertext.length < 32
  ) {
    return null;
  }
  return obj;
}

function sanitizeRowToSyncResult(row) {
  const id = String(row.id || '');
  const salt = String(row.salt || '');
  const authVerifier = String(row.auth_verifier || '');
  if (!id || !salt || !authVerifier) return null;
  return {
    record: {
      id,
      fullName: String(row.full_name || 'Harun'),
      username: String(row.username || 'harun'),
      email: String(row.email || '').toLowerCase(),
      role: row.role === 'member' ? 'member' : 'owner',
      status:
        row.status === 'pending' || row.status === 'rejected' || row.status === 'suspended'
          ? row.status
          : 'approved',
      salt,
      authVerifier,
      recoveryKeyHash: String(row.recovery_key_hash || ''),
      pinHash: String(row.pin_hash || ''),
      secQ1: String(row.sec_q1 || 'Security Question 1'),
      secA1Hash: String(row.sec_a1_hash || ''),
      secQ2: String(row.sec_q2 || 'Security Question 2'),
      secA2Hash: String(row.sec_a2_hash || ''),
      storageQuotaMb: Number(row.storage_quota_mb || 1024),
      createdAt: String(row.created_at || new Date().toISOString()),
    },
    encryptedVault: parseEncryptedVault(row.encrypted_vault),
  };
}

async function handleLookup(sb, hashRaw, req) {
  const hash = String(hashRaw || '').trim().toLowerCase();
  if (!SHA256_HEX_RE.test(hash)) {
    return new Response(JSON.stringify({ ok: false, error: 'Invalid lookup hash.' }), {
      status: 400,
      headers: buildHeaders(req),
    });
  }

  const queryUrl = `${sb.url}/rest/v1/harun_vault_sync?or=(email_hash.eq.${hash},username_hash.eq.${hash})&limit=1`;
  const resp = await fetch(queryUrl, {
    headers: {
      apikey: sb.key,
      Authorization: `Bearer ${sb.key}`,
    },
  });

  if (!resp.ok) {
    return new Response(JSON.stringify({ ok: false, error: 'Cloud sync query failed.' }), {
      status: 502,
      headers: buildHeaders(req),
    });
  }

  const rows = await resp.json();
  if (!Array.isArray(rows) || rows.length === 0) {
    return new Response(JSON.stringify({ ok: true, found: false }), {
      status: 200,
      headers: buildHeaders(req),
    });
  }

  const sanitized = sanitizeRowToSyncResult(rows[0]);
  if (!sanitized) {
    return new Response(JSON.stringify({ ok: true, found: false }), {
      status: 200,
      headers: buildHeaders(req),
    });
  }

  return new Response(
    JSON.stringify({
      ok: true,
      found: true,
      record: sanitized.record,
      encryptedVault: sanitized.encryptedVault,
    }),
    {
      status: 200,
      headers: buildHeaders(req),
    }
  );
}

async function handleUpsert(sb, body, req) {
  const record = body?.record;
  const previousAuthVerifier = String(body?.previousAuthVerifier || '').trim();
  const encryptedVault = parseEncryptedVault(body?.encryptedVault);

  if (!record || typeof record !== 'object') {
    return new Response(JSON.stringify({ ok: false, error: 'Missing account record.' }), {
      status: 400,
      headers: buildHeaders(req),
    });
  }

  const forbiddenFields = ['password', 'masterPassword', 'pin', 'recoveryWords'];
  for (const field of forbiddenFields) {
    if (field in record || field in body) {
      return new Response(JSON.stringify({ ok: false, error: 'Plaintext credentials are not accepted.' }), {
        status: 400,
        headers: buildHeaders(req),
      });
    }
  }

  if (!encryptedVault) {
    return new Response(JSON.stringify({ ok: false, error: 'A valid AES-256-GCM encrypted vault is required.' }), {
      status: 400,
      headers: buildHeaders(req),
    });
  }

  const id = String(record.id || '').trim();
  const email = String(record.email || '').trim().toLowerCase();
  const username = String(record.username || '').trim();
  const salt = String(record.salt || '').trim();
  const authVerifier = String(record.authVerifier || '').trim();

  if (
    !SAFE_ID_RE.test(id) ||
    !SAFE_EMAIL_RE.test(email) ||
    username.length < 2 ||
    username.length > 48 ||
    salt.length < 16 ||
    authVerifier.length < 32
  ) {
    return new Response(JSON.stringify({ ok: false, error: 'Invalid zero-trust credential record.' }), {
      status: 400,
      headers: buildHeaders(req),
    });
  }

  const [emailHash, usernameHash] = await Promise.all([
    sha256Hex(email),
    sha256Hex(username.toLowerCase()),
  ]);

  const existingByIdRes = await fetch(
    `${sb.url}/rest/v1/harun_vault_sync?id=eq.${encodeURIComponent(id)}&select=id,auth_verifier&limit=1`,
    {
      headers: {
        apikey: sb.key,
        Authorization: `Bearer ${sb.key}`,
      },
    }
  );
  if (existingByIdRes.ok) {
    const existingRows = await existingByIdRes.json();
    if (Array.isArray(existingRows) && existingRows.length > 0) {
      const storedVerifier = String(existingRows[0].auth_verifier || '');
      const matchesCurrent = timingSafeEqualStr(storedVerifier, authVerifier);
      const matchesPrevious = Boolean(previousAuthVerifier && timingSafeEqualStr(storedVerifier, previousAuthVerifier));
      if (!matchesCurrent && !matchesPrevious) {
        return new Response(JSON.stringify({ ok: false, error: 'Credential verification failed for cloud update.' }), {
          status: 403,
          headers: buildHeaders(req),
        });
      }
    } else {
      const collisionRes = await fetch(
        `${sb.url}/rest/v1/harun_vault_sync?or=(email_hash.eq.${emailHash},username_hash.eq.${usernameHash})&select=id,auth_verifier&limit=1`,
        {
          headers: {
            apikey: sb.key,
            Authorization: `Bearer ${sb.key}`,
          },
        }
      );
      if (collisionRes.ok) {
        const collisionRows = await collisionRes.json();
        if (Array.isArray(collisionRows) && collisionRows.length > 0 && collisionRows[0].id !== id) {
          return new Response(JSON.stringify({ ok: false, error: 'Account identifier already registered in cloud sync.' }), {
            status: 409,
            headers: buildHeaders(req),
          });
        }
      }
    }
  }

  const upsertRes = await fetch(`${sb.url}/rest/v1/harun_vault_sync?on_conflict=id`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: sb.key,
      Authorization: `Bearer ${sb.key}`,
      Prefer: 'resolution=merge-duplicates,return=minimal',
    },
    body: JSON.stringify({
      id,
      email_hash: emailHash,
      username_hash: usernameHash,
      full_name: String(record.fullName || 'Harun').slice(0, 100),
      username,
      email,
      role: record.role === 'member' ? 'member' : 'owner',
      status:
        record.status === 'pending' || record.status === 'rejected' || record.status === 'suspended'
          ? record.status
          : 'approved',
      salt,
      auth_verifier: authVerifier,
      recovery_key_hash: String(record.recoveryKeyHash || ''),
      pin_hash: String(record.pinHash || ''),
      sec_q1: String(record.secQ1 || '').slice(0, 200),
      sec_a1_hash: String(record.secA1Hash || ''),
      sec_q2: String(record.secQ2 || '').slice(0, 200),
      sec_a2_hash: String(record.secA2Hash || ''),
      storage_quota_mb: Number(record.storageQuotaMb || 1024),
      created_at: String(record.createdAt || new Date().toISOString()),
      encrypted_vault: encryptedVault,
      updated_at: new Date().toISOString(),
    }),
  });

  if (!upsertRes.ok) {
    return new Response(JSON.stringify({ ok: false, error: 'Cloud sync write failed.' }), {
      status: 502,
      headers: buildHeaders(req),
    });
  }

  return new Response(JSON.stringify({ ok: true, synced: true }), {
    status: 200,
    headers: buildHeaders(req),
  });
}

export default async function handler(req) {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: buildHeaders(req) });
  }

  const sb = getSupabaseConfig();
  if (!sb) {
    return new Response(
      JSON.stringify({ ok: false, configured: false, error: 'Cloud sync environment variables are not configured.' }),
      {
        status: 503,
        headers: buildHeaders(req),
      }
    );
  }

  try {
    if (req.method === 'GET') {
      const u = new URL(req.url);
      return await handleLookup(sb, u.searchParams.get('hash') || '', req);
    }

    if (req.method === 'POST') {
      const body = await req.json().catch(() => null);
      if (!body || typeof body !== 'object') {
        return new Response(JSON.stringify({ ok: false, error: 'Invalid JSON payload.' }), {
          status: 400,
          headers: buildHeaders(req),
        });
      }
      if (body.action === 'lookup') {
        return await handleLookup(sb, body.hash || body.identifierHash || '', req);
      }
      if (body.action === 'upsert') {
        return await handleUpsert(sb, body, req);
      }
      return new Response(JSON.stringify({ ok: false, error: 'Unsupported auth-sync action.' }), {
        status: 400,
        headers: buildHeaders(req),
      });
    }

    return new Response(JSON.stringify({ ok: false, error: 'Method not allowed.' }), {
      status: 405,
      headers: buildHeaders(req),
    });
  } catch {
    return new Response(JSON.stringify({ ok: false, error: 'Cloud sync service unavailable.' }), {
      status: 502,
      headers: buildHeaders(req),
    });
  }
}
