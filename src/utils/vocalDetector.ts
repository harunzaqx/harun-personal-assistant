import { VocalRegion } from '../types/vault';

export type VocalSensitivity = 'low' | 'auto' | 'high';
export type VocalActivityState = 'VOCAL_ACTIVE' | 'SILENT_OR_INSTRUMENTAL';

export interface VocalActivityFrame {
  state: VocalActivityState;
  vocalEnergy: number;
  bassEnergy: number;
  overallRms: number;
  vocalDominance: number;
}

export interface AdaptiveVadTracker {
  noiseFloor: number;
  flatZeroFrames: number;
  isCorsBlocked: boolean;
  activeHoldFrames: number;
  lastState: VocalActivityState;
}

export function createAdaptiveVadTracker(): AdaptiveVadTracker {
  return {
    noiseFloor: 0.04,
    flatZeroFrames: 0,
    isCorsBlocked: false,
    activeHoldFrames: 0,
    lastState: 'VOCAL_ACTIVE',
  };
}

interface SensitivityThresholds {
  absVocalMin: number;
  floorMultiplier: number;
  rmsMin: number;
  vocalToBassRatio: number;
  offlineEnergyPercentile: number;
}

function getThresholds(sensitivity: VocalSensitivity): SensitivityThresholds {
  if (sensitivity === 'low') {
    // Strict: ignores louder drums/guitars, requires strong clear vocal energy
    return {
      absVocalMin: 0.14,
      floorMultiplier: 1.55,
      rmsMin: 0.028,
      vocalToBassRatio: 0.62,
      offlineEnergyPercentile: 0.34,
    };
  }
  if (sensitivity === 'high') {
    // Sensitive: catches quiet acoustic singing / soft vocals
    return {
      absVocalMin: 0.055,
      floorMultiplier: 1.15,
      rmsMin: 0.011,
      vocalToBassRatio: 0.32,
      offlineEnergyPercentile: 0.16,
    };
  }
  // Balanced 'auto'
  return {
    absVocalMin: 0.09,
    floorMultiplier: 1.32,
    rmsMin: 0.018,
    vocalToBassRatio: 0.45,
    offlineEnergyPercentile: 0.24,
  };
}

function bandAverageNormalized(
  bins: Uint8Array,
  hzPerBin: number,
  minHz: number,
  maxHz: number
): number {
  const startIdx = Math.max(0, Math.floor(minHz / hzPerBin));
  const endIdx = Math.min(bins.length - 1, Math.ceil(maxHz / hzPerBin));
  if (endIdx < startIdx) return 0;
  let sum = 0;
  let count = 0;
  for (let i = startIdx; i <= endIdx; i++) {
    sum += bins[i];
    count += 1;
  }
  return count > 0 ? sum / (count * 255) : 0;
}

/**
 * Real-Time 60fps Web Audio Vocal-Band Activity Detector (300Hz - 3400Hz)
 * Compares human vocal frequencies against low-bass (20-250Hz) and adaptive instrumental floor.
 */
export function analyzeRealtimeVocalFrame(
  analyser: AnalyserNode,
  sampleRate: number,
  sensitivity: VocalSensitivity,
  tracker: AdaptiveVadTracker,
  freqBuffer: Uint8Array<ArrayBuffer>,
  timeBuffer: Uint8Array<ArrayBuffer>,
  isPlaying: boolean
): VocalActivityFrame {
  if (!isPlaying) {
    tracker.lastState = 'SILENT_OR_INSTRUMENTAL';
    tracker.activeHoldFrames = 0;
    return {
      state: 'SILENT_OR_INSTRUMENTAL',
      vocalEnergy: 0,
      bassEnergy: 0,
      overallRms: 0,
      vocalDominance: 0,
    };
  }

  analyser.getByteFrequencyData(freqBuffer);
  analyser.getByteTimeDomainData(timeBuffer);

  // Compute time-domain RMS amplitude (0..1)
  let sqSum = 0;
  for (let i = 0; i < timeBuffer.length; i++) {
    const centered = (timeBuffer[i] - 128) / 128;
    sqSum += centered * centered;
  }
  const overallRms = Math.sqrt(sqSum / Math.max(1, timeBuffer.length));

  const nyquist = (sampleRate || 44100) / 2;
  const hzPerBin = nyquist / Math.max(1, freqBuffer.length);

  // Core bands
  const bassEnergy = bandAverageNormalized(freqBuffer, hzPerBin, 20, 250);
  const vocalEnergy = bandAverageNormalized(freqBuffer, hzPerBin, 300, 3400);
  const formantCore = bandAverageNormalized(freqBuffer, hzPerBin, 450, 2400);
  const highShimmer = bandAverageNormalized(freqBuffer, hzPerBin, 4500, 9500);

  // Detect CORS zeroed output when external stream blocks Web Audio readback
  if (overallRms < 0.0005 && vocalEnergy < 0.0005 && bassEnergy < 0.0005) {
    tracker.flatZeroFrames += 1;
    if (tracker.flatZeroFrames > 45) {
      tracker.isCorsBlocked = true;
    }
  } else {
    tracker.flatZeroFrames = 0;
    tracker.isCorsBlocked = false;
  }

  // Adaptive floor tracks quietest non-silent instrumental floor smoothly
  if (overallRms > 0.006) {
    if (vocalEnergy < tracker.noiseFloor) {
      tracker.noiseFloor = tracker.noiseFloor * 0.85 + vocalEnergy * 0.15;
    } else {
      tracker.noiseFloor = tracker.noiseFloor * 0.992 + Math.min(vocalEnergy, tracker.noiseFloor * 1.4) * 0.008;
    }
  }

  const th = getThresholds(sensitivity);
  const effectiveVocal = vocalEnergy * 0.65 + formantCore * 0.35;
  const vocalDominance = effectiveVocal / Math.max(0.02, bassEnergy * 0.8 + highShimmer * 0.25);

  const passesRms = overallRms >= th.rmsMin;
  const passesFloor = effectiveVocal >= Math.max(th.absVocalMin, tracker.noiseFloor * th.floorMultiplier);
  const passesDominance = vocalDominance >= th.vocalToBassRatio;
  const rawVocalDetected = passesRms && passesFloor && passesDominance;

  // Hysteresis: switch on immediately, wait ~5 frames (~80ms) before pausing so consonant gaps stay smooth
  let state: VocalActivityState;
  if (rawVocalDetected) {
    tracker.activeHoldFrames = 5;
    state = 'VOCAL_ACTIVE';
  } else if (tracker.activeHoldFrames > 0) {
    tracker.activeHoldFrames -= 1;
    state = 'VOCAL_ACTIVE';
  } else {
    state = 'SILENT_OR_INSTRUMENTAL';
  }
  tracker.lastState = state;

  return {
    state,
    vocalEnergy: effectiveVocal,
    bassEnergy,
    overallRms,
    vocalDominance,
  };
}

export function isTimeInsideVocalRegions(timeSec: number, regions: VocalRegion[], padSec = 0.12): boolean {
  if (!regions || regions.length === 0) return true;
  for (let i = 0; i < regions.length; i++) {
    const r = regions[i];
    if (timeSec >= r.startSec - padSec && timeSec <= r.endSec + padSec) {
      return true;
    }
  }
  return false;
}

export function snapTimestampToVocalRegion(timeSec: number, regions: VocalRegion[]): number {
  if (!regions || regions.length === 0) return timeSec;
  for (let i = 0; i < regions.length; i++) {
    const r = regions[i];
    if (timeSec >= r.startSec && timeSec <= r.endSec) return timeSec;
    if (r.startSec > timeSec) return r.startSec;
  }
  return regions[regions.length - 1].startSec;
}

/**
 * OfflineAudioContext PCM Vocal Envelope Scan:
 * Decodes an offline audio Blob, filters through a 300Hz-3400Hz vocal bandpass chain
 * alongside a 20-250Hz bass reference chain, and extracts crisp vocal-active regions.
 */
export async function scanOfflineAudioForVocalRegions(
  audioBlob: Blob,
  sensitivity: VocalSensitivity = 'auto'
): Promise<{ vocalRegions: VocalRegion[]; durationSec: number; vocalActiveSec: number }> {
  const AudioCtx =
    typeof window !== 'undefined'
      ? window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
      : undefined;
  const OfflineCtx =
    typeof window !== 'undefined'
      ? window.OfflineAudioContext ||
        (window as unknown as { webkitOfflineAudioContext: typeof OfflineAudioContext }).webkitOfflineAudioContext
      : undefined;

  if (!AudioCtx || !audioBlob) {
    return { vocalRegions: [], durationSec: 0, vocalActiveSec: 0 };
  }

  const arrayBuf = await audioBlob.arrayBuffer();
  const decodeCtx = new AudioCtx();
  let decoded: AudioBuffer;
  try {
    decoded = await decodeCtx.decodeAudioData(arrayBuf.slice(0));
  } finally {
    decodeCtx.close().catch(() => {});
  }

  const durationSec = decoded.duration || 0;
  if (durationSec < 2) {
    return { vocalRegions: [], durationSec, vocalActiveSec: 0 };
  }

  // Mix down to mono AudioBuffer at original or 22050Hz sample rate for fast OfflineAudioContext filtering
  const targetRate = Math.min(22050, decoded.sampleRate || 22050);
  const totalSamples = Math.max(1, Math.floor(durationSec * targetRate));

  let vocalSamples: Float32Array;
  let bassSamples: Float32Array;

  if (OfflineCtx) {
    try {
      const renderBand = async (mode: 'vocal' | 'bass'): Promise<Float32Array> => {
        const offline = new OfflineCtx(1, totalSamples, targetRate);
        const src = offline.createBufferSource();
        src.buffer = decoded;

        if (mode === 'vocal') {
          const hp = offline.createBiquadFilter();
          hp.type = 'highpass';
          hp.frequency.value = 300;
          hp.Q.value = 0.707;

          const lp = offline.createBiquadFilter();
          lp.type = 'lowpass';
          lp.frequency.value = 3400;
          lp.Q.value = 0.707;

          src.connect(hp);
          hp.connect(lp);
          lp.connect(offline.destination);
        } else {
          const lpBass = offline.createBiquadFilter();
          lpBass.type = 'lowpass';
          lpBass.frequency.value = 250;
          lpBass.Q.value = 0.707;
          src.connect(lpBass);
          lpBass.connect(offline.destination);
        }

        src.start(0);
        const rendered = await offline.startRendering();
        return rendered.getChannelData(0);
      };

      [vocalSamples, bassSamples] = await Promise.all([renderBand('vocal'), renderBand('bass')]);
    } catch {
      vocalSamples = extractMonoDownsample(decoded, targetRate);
      bassSamples = new Float32Array(vocalSamples.length);
    }
  } else {
    vocalSamples = extractMonoDownsample(decoded, targetRate);
    bassSamples = new Float32Array(vocalSamples.length);
  }

  // Analyze 60ms RMS frames across the rendered 300-3400Hz vocal track
  const winSec = 0.06;
  const winSamples = Math.max(64, Math.floor(targetRate * winSec));
  const frameCount = Math.floor(vocalSamples.length / winSamples);
  if (frameCount < 4) {
    return { vocalRegions: [{ startSec: 0, endSec: durationSec }], durationSec, vocalActiveSec: durationSec };
  }

  const vocalRmsArr = new Float32Array(frameCount);
  const bassRmsArr = new Float32Array(frameCount);
  const sortedRms: number[] = [];

  for (let f = 0; f < frameCount; f++) {
    const offset = f * winSamples;
    let vSum = 0;
    let bSum = 0;
    for (let j = 0; j < winSamples; j++) {
      const v = vocalSamples[offset + j] || 0;
      const b = bassSamples[offset + j] || 0;
      vSum += v * v;
      bSum += b * b;
    }
    const vRms = Math.sqrt(vSum / winSamples);
    const bRms = Math.sqrt(bSum / winSamples);
    vocalRmsArr[f] = vRms;
    bassRmsArr[f] = bRms;
    sortedRms.push(vRms);
  }

  sortedRms.sort((a, b) => a - b);
  const th = getThresholds(sensitivity);
  const peakRef = sortedRms[Math.floor(sortedRms.length * 0.92)] || 0.05;
  const noiseRef = sortedRms[Math.floor(sortedRms.length * 0.18)] || 0.002;
  const dynamicThreshold = Math.max(0.008, noiseRef * 1.45 + (peakRef - noiseRef) * th.offlineEnergyPercentile);

  const activeMask = new Uint8Array(frameCount);
  for (let f = 0; f < frameCount; f++) {
    const v = vocalRmsArr[f];
    const b = bassRmsArr[f];
    const notPureBassDrum = v >= b * (sensitivity === 'low' ? 0.42 : sensitivity === 'high' ? 0.18 : 0.28);
    if (v >= dynamicThreshold && notPureBassDrum) {
      activeMask[f] = 1;
    }
  }

  // Merge active frames into contiguous regions, bridging brief breath gaps <= 0.65s
  const rawRegions: VocalRegion[] = [];
  let inRegion = false;
  let startSec = 0;
  for (let f = 0; f < frameCount; f++) {
    const t = f * winSec;
    if (activeMask[f] === 1 && !inRegion) {
      inRegion = true;
      startSec = Math.max(0, t - 0.05);
    } else if (activeMask[f] === 0 && inRegion) {
      inRegion = false;
      rawRegions.push({ startSec, endSec: Math.min(durationSec, t + 0.06) });
    }
  }
  if (inRegion) {
    rawRegions.push({ startSec, endSec: durationSec });
  }

  // Bridge short pauses between sung words/phrases while preserving real instrumental solos (>= 0.72s)
  const bridged: VocalRegion[] = [];
  for (const reg of rawRegions) {
    const prev = bridged[bridged.length - 1];
    if (prev && reg.startSec - prev.endSec <= 0.68) {
      prev.endSec = Math.max(prev.endSec, reg.endSec);
    } else {
      bridged.push({ ...reg });
    }
  }

  const vocalRegions = bridged
    .filter((r) => r.endSec - r.startSec >= 0.3)
    .map((r) => ({
      startSec: Math.round(r.startSec * 100) / 100,
      endSec: Math.round(r.endSec * 100) / 100,
    }));

  // Safety guard: if an unusual instrumental/ambient file detected < 2 regions, cover main body
  const finalRegions =
    vocalRegions.length > 0
      ? vocalRegions
      : [{ startSec: Math.min(2, durationSec * 0.03), endSec: Math.max(durationSec - 1, durationSec * 0.96) }];

  const vocalActiveSec = finalRegions.reduce((sum, r) => sum + (r.endSec - r.startSec), 0);
  return {
    vocalRegions: finalRegions,
    durationSec,
    vocalActiveSec: Math.round(vocalActiveSec * 100) / 100,
  };
}

function extractMonoDownsample(decoded: AudioBuffer, targetRate: number): Float32Array {
  const ch0 = decoded.getChannelData(0);
  const ratio = Math.max(1, Math.floor((decoded.sampleRate || 44100) / targetRate));
  const out = new Float32Array(Math.floor(ch0.length / ratio));
  for (let i = 0; i < out.length; i++) {
    out[i] = ch0[i * ratio] || 0;
  }
  return out;
}
