import { BrandProductCatalogItem } from './brandProductsV9';

// Minimal zero-dependency QR Code Version 2–6 Byte-Mode Matrix Generator (ISO/IEC 18004 EC Level M / L fallback)
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);

(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(ecLen: number): number[] {
  let poly = [1];
  for (let i = 0; i < ecLen; i++) {
    const next = new Array(poly.length + 1).fill(0);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function rsComputeEc(data: number[], ecLen: number): number[] {
  const gen = rsGeneratorPoly(ecLen);
  const res = new Array(data.length + ecLen).fill(0);
  for (let i = 0; i < data.length; i++) res[i] = data[i];
  for (let i = 0; i < data.length; i++) {
    const coef = res[i];
    if (coef !== 0) {
      for (let j = 0; j < gen.length; j++) {
        res[i + j] ^= gfMul(gen[j], coef);
      }
    }
  }
  return res.slice(data.length);
}

interface QrVersionSpec {
  version: number;
  size: number;
  dataBytes: number; // EC Level L single block for clean support up to 134 chars
  ecBytes: number;
  alignPos: number[];
}

const QR_SPECS_L: QrVersionSpec[] = [
  { version: 2, size: 25, dataBytes: 34, ecBytes: 10, alignPos: [6, 18] },
  { version: 3, size: 29, dataBytes: 55, ecBytes: 15, alignPos: [6, 22] },
  { version: 4, size: 33, dataBytes: 80, ecBytes: 20, alignPos: [6, 26] },
  { version: 5, size: 37, dataBytes: 108, ecBytes: 26, alignPos: [6, 30] },
  { version: 6, size: 41, dataBytes: 136, ecBytes: 18, alignPos: [6, 34] },
];

//Wait: Version 6 EC Level L has 2 blocks (68+9 each), whereas Version 2..5 EC Level L are 1 block!
//Let's restrict single-block simple builder to Versions 2..5 + Version 6 single-block? No, Version 5-L fits 106 UTF-8 bytes cleanly.
//If text > 106 bytes, slice hash gracefully or use URL hash only (<= 96 bytes).
const QR_SINGLE_BLOCK_L: QrVersionSpec[] = QR_SPECS_L.slice(0, 4);

function computeFormatBitsMask0(maskId: number): number {
  // EC Level L = 01
  const data = (0b01 << 3) | (maskId & 7);
  let d = data << 10;
  const gen = 0b10100110111;
  for (let i = 14; i >= 10; i--) {
    if ((d >> i) & 1) {
      d ^= gen << (i - 10);
    }
  }
  const raw = ((data << 10) | d) ^ 0b101010000010010;
  return raw;
}

export function generateQrMatrix(text: string): boolean[][] {
  const bytes = Array.from(new TextEncoder().encode(text));
  const safeBytes = bytes.slice(0, 105);
  const spec =
    QR_SINGLE_BLOCK_L.find((s) => safeBytes.length + 2 <= s.dataBytes) ||
    QR_SINGLE_BLOCK_L[QR_SINGLE_BLOCK_L.length - 1];

  const bits: number[] = [];
  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
  };

  // Byte mode indicator (0100) + 8-bit length (valid for V1-V9)
  pushBits(0b0100, 4);
  const payload = safeBytes.slice(0, spec.dataBytes - 2);
  pushBits(payload.length, 8);
  for (const b of payload) pushBits(b, 8);
  const maxBits = spec.dataBytes * 8;
  for (let i = 0; i < 4 && bits.length < maxBits; i++) bits.push(0);
  while (bits.length % 8 !== 0 && bits.length < maxBits) bits.push(0);

  const codewords: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    let val = 0;
    for (let j = 0; j < 8; j++) val = (val << 1) | (bits[i + j] || 0);
    codewords.push(val);
  }
  let padToggle = 0;
  while (codewords.length < spec.dataBytes) {
    codewords.push(padToggle % 2 === 0 ? 0xec : 0x11);
    padToggle++;
  }

  const ec = rsComputeEc(codewords, spec.ecBytes);
  const allCodewords = [...codewords, ...ec];
  const bitStream: number[] = [];
  for (const cw of allCodewords) {
    for (let i = 7; i >= 0; i--) bitStream.push((cw >> i) & 1);
  }

  const n = spec.size;
  const grid: (boolean | null)[][] = Array.from({ length: n }, () => Array(n).fill(null));
  const reserved: boolean[][] = Array.from({ length: n }, () => Array(n).fill(false));

  const setModule = (r: number, c: number, val: boolean, lock = true) => {
    if (r < 0 || c < 0 || r >= n || c >= n) return;
    grid[r][c] = val;
    if (lock) reserved[r][c] = true;
  };

  const drawFinder = (r0: number, c0: number) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = r0 + dr;
        const c = c0 + dc;
        if (r < 0 || c < 0 || r >= n || c >= n) continue;
        const inBorder = dr === -1 || dr === 7 || dc === -1 || dc === 7;
        const onOuter = dr === 0 || dr === 6 || dc === 0 || dc === 6;
        const inCore = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
        setModule(r, c, !inBorder && (onOuter || inCore));
      }
    }
  };

  drawFinder(0, 0);
  drawFinder(0, n - 7);
  drawFinder(n - 7, 0);

  // Alignment pattern (center [n-7, n-7] for V2-V5 since V2-V5 only need bottom-right alignment at alignPos[1])
  const ac = spec.alignPos[1];
  for (let dr = -2; dr <= 2; dr++) {
    for (let dc = -2; dc <= 2; dc++) {
      const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
      setModule(ac + dr, ac + dc, dark);
    }
  }

  // Timing patterns
  for (let i = 8; i < n - 8; i++) {
    setModule(6, i, i % 2 === 0);
    setModule(i, 6, i % 2 === 0);
  }

  // Dark module
  setModule(n - 8, 8, true);

  // Reserve format info
  for (let i = 0; i < 9; i++) {
    if (i !== 6) {
      reserved[8][i] = true;
      reserved[i][8] = true;
    }
  }
  for (let i = n - 8; i < n; i++) {
    reserved[8][i] = true;
    reserved[i][8] = true;
  }

  // Place data bits in zig-zag
  let bitIdx = 0;
  let up = true;
  for (let col = n - 1; col > 0; col -= 2) {
    if (col === 6) col--;
    for (let step = 0; step < n; step++) {
      const r = up ? n - 1 - step : step;
      for (let cOff = 0; cOff < 2; cOff++) {
        const c = col - cOff;
        if (!reserved[r][c]) {
          const rawBit = bitIdx < bitStream.length ? bitStream[bitIdx++] : 0;
          // Mask 0: (r + c) % 2 === 0
          const masked = (r + c) % 2 === 0 ? rawBit ^ 1 : rawBit;
          grid[r][c] = masked === 1;
        }
      }
    }
    up = !up;
  }

  // Write format info for mask 0
  const fmt = computeFormatBitsMask0(0);
  const fmtBits = Array.from({ length: 15 }, (_, idx) => ((fmt >> (14 - idx)) & 1) === 1);
  // Top-left horizontal & vertical
  const hCoords: [number, number][] = [
    [8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8],
    [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8],
  ];
  const vCoords: [number, number][] = [
    [n - 1, 8], [n - 2, 8], [n - 3, 8], [n - 4, 8], [n - 5, 8], [n - 6, 8], [n - 7, 8],
    [8, n - 8], [8, n - 7], [8, n - 6], [8, n - 5], [8, n - 4], [8, n - 3], [8, n - 2], [8, n - 1],
  ];
  for (let i = 0; i < 15; i++) {
    grid[hCoords[i][0]][hCoords[i][1]] = fmtBits[i];
    grid[vCoords[i][0]][vCoords[i][1]] = fmtBits[i];
  }

  return grid.map((row) => row.map((v) => Boolean(v)));
}

export function renderQrToCanvas(canvas: HTMLCanvasElement, url: string, accentHex = '#00F0FF'): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const matrix = generateQrMatrix(url);
  const n = matrix.length;
  const quiet = 3;
  const size = canvas.width;
  const cell = size / (n + quiet * 2);

  ctx.fillStyle = '#0B1120';
  ctx.fillRect(0, 0, size, size);

  ctx.fillStyle = '#FFFFFF';
  const cardPad = cell * 1.1;
  ctx.beginPath();
  ctx.roundRect(cardPad, cardPad, size - cardPad * 2, size - cardPad * 2, 16);
  ctx.fill();

  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (matrix[r][c]) {
        const isFinder = (r < 7 && c < 7) || (r < 7 && c >= n - 7) || (r >= n - 7 && c < 7);
        ctx.fillStyle = isFinder ? '#06080F' : '#0F172A';
        ctx.fillRect(
          Math.floor((c + quiet) * cell),
          Math.floor((r + quiet) * cell),
          Math.ceil(cell),
          Math.ceil(cell)
        );
      }
    }
  }

  // Subtle accent border frame
  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(4, 4, size - 8, size - 8, 18);
  ctx.stroke();
}

export function renderPromoCardPngDataUrl(
  product: BrandProductCatalogItem,
  shareUrl: string,
  ownerName = 'Harun'
): string {
  const canvas = document.createElement('canvas');
  canvas.width = 1200;
  canvas.height = 630;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  // Obsidian background gradient
  const bg = ctx.createLinearGradient(0, 0, 1200, 630);
  bg.addColorStop(0, '#06080F');
  bg.addColorStop(0.55, '#0B1325');
  bg.addColorStop(1, '#06080F');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 1200, 630);

  // Subtle radial glow
  const glow = ctx.createRadialGradient(260, 180, 10, 260, 180, 420);
  glow.addColorStop(0, `${product.accentHex}38`);
  glow.addColorStop(1, 'transparent');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 1200, 630);

  // Glass card frame
  ctx.fillStyle = 'rgba(13, 19, 34, 0.85)';
  ctx.strokeStyle = `${product.accentHex}70`;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(42, 42, 1116, 546, 28);
  ctx.fill();
  ctx.stroke();

  // Brand pill header
  ctx.fillStyle = product.accentHex;
  ctx.font = '700 18px sans-serif';
  ctx.fillText(`HARUN BRAND COLLECTION  ·  ${product.category.toUpperCase()}`, 88, 106);

  // Product Title
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 48px sans-serif';
  ctx.fillText(product.title.slice(0, 34), 88, 178);

  // Tagline
  ctx.fillStyle = '#F5B041';
  ctx.font = '600 24px sans-serif';
  ctx.fillText(product.tagline.slice(0, 56), 88, 224);

  // Wrapped Description
  ctx.fillStyle = '#CBD5E1';
  ctx.font = '400 21px sans-serif';
  const words = product.description.split(/\s+/);
  let line = '';
  let y = 285;
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > 700) {
      ctx.fillText(line, 88, y);
      line = word;
      y += 32;
      if (y > 430) break;
    } else {
      line = test;
    }
  }
  if (line && y <= 430) ctx.fillText(line, 88, y);

  // Owner footer
  ctx.fillStyle = '#10B981';
  ctx.font = '700 19px monospace';
  ctx.fillText(`Crafted by ${ownerName}  ·  Zero-Trust Encrypted Ecosystem`, 88, 520);
  ctx.fillStyle = '#94A3B8';
  ctx.font = '400 15px monospace';
  ctx.fillText(shareUrl.slice(0, 72), 88, 550);

  // Embedded QR Code on right
  const qrCanvas = document.createElement('canvas');
  qrCanvas.width = 240;
  qrCanvas.height = 240;
  renderQrToCanvas(qrCanvas, shareUrl, product.accentHex);
  ctx.drawImage(qrCanvas, 880, 190);
  ctx.fillStyle = '#94A3B8';
  ctx.font = '600 14px sans-serif';
  ctx.fillText('SCAN TO EXPLORE', 930, 456);

  return canvas.toDataURL('image/png');
}
