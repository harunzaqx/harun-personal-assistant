export const config = {
  runtime: 'edge',
};

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

const TRUSTED_CLIENT_TOKEN = '6A5AA1D4EAFF4E9FB37E23D68491D6F4';
const SEC_MS_GEC_VERSION = '1-130.0.2849.68';

const ALLOWED_NEURAL_VOICES = [
  'en-US-AndrewMultilingualNeural',
  'en-US-GuyNeural',
  'en-US-ChristopherNeural',
];

function cleanSpeechText(raw) {
  return String(raw || '')
    .replace(/```[\s\S]*?```/g, ' Code snippet omitted. ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '$1')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/[*_~>#]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 1200);
}

function escapeXml(str) {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function normalizeRate(raw) {
  const s = String(raw || '').trim();
  return /^[+-]?\d{1,2}%$/.test(s) ? s : '-4%';
}

function normalizePitch(raw) {
  const s = String(raw || '').trim();
  return /^[+-]?\d{1,2}Hz$/.test(s) ? s : '-2Hz';
}

function hexFromBuffer(buf) {
  const bytes = new Uint8Array(buf);
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

async function generateSecMsGec() {
  const unixMs = BigInt(Date.now());
  let ticks = (unixMs + 11644473600000n) * 10000n;
  ticks -= ticks % 3000000000n;
  const input = new TextEncoder().encode(`${ticks.toString()}${TRUSTED_CLIENT_TOKEN}`);
  const digest = await crypto.subtle.digest('SHA-256', input);
  return hexFromBuffer(digest).toUpperCase();
}

function concatUint8Arrays(chunks) {
  let total = 0;
  for (const c of chunks) total += c.byteLength;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}

async function synthesizeEdgeNeuralEdgeRuntime(text, voice, rate, pitch) {
  if (typeof WebSocket === 'undefined') return null;

  const secMsGec = await generateSecMsGec();
  const connId = crypto.randomUUID().replace(/-/g, '');
  const reqId = crypto.randomUUID().replace(/-/g, '');
  const wssUrl =
    `wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1` +
    `?TrustedClientToken=${TRUSTED_CLIENT_TOKEN}` +
    `&Sec-MS-GEC=${secMsGec}` +
    `&Sec-MS-GEC-Version=${SEC_MS_GEC_VERSION}` +
    `&ConnectionId=${connId}`;

  return new Promise((resolve) => {
    let settled = false;
    const chunks = [];
    let ws;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        try {
          ws?.close();
        } catch {
          // ignore
        }
        resolve(chunks.length > 0 ? concatUint8Arrays(chunks) : null);
      }
    }, 4500);

    const finish = (bytes) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        ws?.close();
      } catch {
        // ignore
      }
      resolve(bytes && bytes.byteLength > 256 ? bytes : null);
    };

    try {
      ws = new WebSocket(wssUrl);
      ws.binaryType = 'arraybuffer';

      ws.onopen = () => {
        const ts = new Date().toISOString();
        const cfgMsg =
          `X-Timestamp:${ts}\r\nContent-Type:application/json; charset=utf-8\r\nPath:speech.config\r\n\r\n` +
          JSON.stringify({
            context: {
              synthesis: {
                audio: {
                  metadataoptions: {
                    sentenceBoundaryEnabled: 'false',
                    wordBoundaryEnabled: 'false',
                  },
                  outputFormat: 'audio-24khz-48kbitrate-mono-mp3',
                },
              },
            },
          });
        ws.send(cfgMsg);

        const ssml =
          `<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='en-US'>` +
          `<voice name='${voice}'>` +
          `<prosody rate='${rate}' pitch='${pitch}'>${escapeXml(text)}</prosody>` +
          `</voice></speak>`;

        const ssmlMsg =
          `X-RequestId:${reqId}\r\nContent-Type:application/ssml+xml\r\nX-Timestamp:${ts}\r\nPath:ssml\r\n\r\n${ssml}`;
        ws.send(ssmlMsg);
      };

      ws.onmessage = async (ev) => {
        if (typeof ev.data === 'string') {
          if (ev.data.includes('Path:turn.end')) {
            finish(concatUint8Arrays(chunks));
          }
          return;
        }
        let buf;
        if (ev.data instanceof ArrayBuffer) {
          buf = new Uint8Array(ev.data);
        } else if (ev.data && typeof ev.data.arrayBuffer === 'function') {
          buf = new Uint8Array(await ev.data.arrayBuffer());
        }
        if (!buf || buf.byteLength < 2) return;
        const headerLen = (buf[0] << 8) | buf[1];
        const audioOffset = 2 + headerLen;
        if (audioOffset < buf.byteLength) {
          const headerText = new TextDecoder().decode(buf.subarray(2, audioOffset));
          if (headerText.includes('Path:audio')) {
            chunks.push(buf.subarray(audioOffset));
          }
        }
      };

      ws.onerror = () => finish(null);
      ws.onclose = () => finish(chunks.length > 0 ? concatUint8Arrays(chunks) : null);
    } catch {
      finish(null);
    }
  });
}

function splitTtsChunks(text, maxLen = 220) {
  if (text.length <= maxLen) return [text];
  const sentences = text.split(/(?<=[.!?])\s+/);
  const chunks = [];
  let buf = '';
  for (const s of sentences) {
    if (!s) continue;
    if ((buf ? `${buf} ${s}` : s).length <= maxLen) {
      buf = buf ? `${buf} ${s}` : s;
    } else {
      if (buf) chunks.push(buf);
      if (s.length <= maxLen) {
        buf = s;
      } else {
        for (let i = 0; i < s.length; i += maxLen) {
          chunks.push(s.slice(i, i + maxLen));
        }
        buf = '';
      }
    }
  }
  if (buf) chunks.push(buf);
  return chunks;
}

function base64ToUint8Array(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

async function synthesizeNeuralMaleHttpFallback(text, primaryVoice) {
  const voiceMap = {
    'en-US-AndrewMultilingualNeural': [
      { id: 'en_male_narration', label: 'Andrew Neural Male' },
      { id: 'en_us_006', label: 'Guy Neural Male' },
    ],
    'en-US-GuyNeural': [
      { id: 'en_us_006', label: 'Guy Neural Male' },
      { id: 'en_male_narration', label: 'Andrew Neural Male' },
    ],
    'en-US-ChristopherNeural': [
      { id: 'en_us_007', label: 'Christopher Neural Male' },
      { id: 'en_us_010', label: 'Confident Neural Male' },
    ],
  };

  const candidates = voiceMap[primaryVoice] || voiceMap['en-US-AndrewMultilingualNeural'];
  const chunks = splitTtsChunks(text, 220);

  for (const cand of candidates) {
    const audioParts = [];
    let okAll = true;
    for (const chunk of chunks) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4500);
      try {
        const res = await fetch('https://tiktok-tts.weilnet.workers.dev/api/generation', {
          method: 'POST',
          signal: controller.signal,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: chunk, voice: cand.id }),
        });
        if (!res.ok) {
          okAll = false;
          break;
        }
        const json = await res.json();
        if (!json?.success || typeof json?.data !== 'string' || !json.data) {
          okAll = false;
          break;
        }
        const bytes = base64ToUint8Array(json.data);
        if (bytes.byteLength < 128) {
          okAll = false;
          break;
        }
        audioParts.push(bytes);
      } catch {
        okAll = false;
        break;
      } finally {
        clearTimeout(timer);
      }
    }
    if (okAll && audioParts.length > 0) {
      return { audio: concatUint8Arrays(audioParts), voiceName: cand.label };
    }
  }
  return null;
}

export default async function handler(req) {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  let rawText = '';
  let rawVoice = '';
  let rawRate = '';
  let rawPitch = '';

  if (req.method === 'POST') {
    try {
      const body = await req.json();
      rawText = body?.text || '';
      rawVoice = body?.voice || '';
      rawRate = body?.rate || '';
      rawPitch = body?.pitch || '';
    } catch {
      return new Response(JSON.stringify({ error: 'Invalid JSON payload' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
      });
    }
  } else {
    const u = new URL(req.url);
    rawText = u.searchParams.get('text') || '';
    rawVoice = u.searchParams.get('voice') || '';
    rawRate = u.searchParams.get('rate') || '';
    rawPitch = u.searchParams.get('pitch') || '';
  }

  const text = cleanSpeechText(rawText);
  if (!text) {
    return new Response(JSON.stringify({ error: 'No speakable text provided.' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
    });
  }

  const primaryVoice = ALLOWED_NEURAL_VOICES.includes(rawVoice)
    ? rawVoice
    : ALLOWED_NEURAL_VOICES[0];
  const rate = normalizeRate(rawRate);
  const pitch = normalizePitch(rawPitch);

  const edgeAudio = await synthesizeEdgeNeuralEdgeRuntime(text, primaryVoice, rate, pitch);
  if (edgeAudio && edgeAudio.byteLength > 256) {
    return new Response(edgeAudio, {
      status: 200,
      headers: {
        'Content-Type': 'audio/mpeg',
        'Cache-Control': 'no-store',
        'X-Spruce-Voice-Engine': 'neural-male',
        'X-Spruce-Voice-Name': primaryVoice,
        ...CORS_HEADERS,
      },
    });
  }

  const fallback = await synthesizeNeuralMaleHttpFallback(text, primaryVoice);
  if (fallback) {
    return new Response(fallback.audio, {
      status: 200,
      headers: {
        'Content-Type': 'audio/mpeg',
        'Cache-Control': 'no-store',
        'X-Spruce-Voice-Engine': 'neural-male',
        'X-Spruce-Voice-Name': fallback.voiceName,
        ...CORS_HEADERS,
      },
    });
  }

  return new Response(
    JSON.stringify({ fallback: 'offline', error: 'Neural TTS temporarily unavailable.' }),
    {
      status: 503,
      headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
    }
  );
}
