export type AudioMixMode = 'full' | 'vocal' | 'instrumental';

export interface AudioSeparatorEngine {
  input: GainNode;
  output: GainNode;
  setModeAndStrength: (mode: AudioMixMode, strengthPct: number) => void;
  dispose: () => void;
}

/**
 * Real-Time Zero-Latency Web Audio Vocal & Instrumental Mix Separator
 *
 * - Full Mix: untouched stereo passthrough
 * - Vocal Only: Mid-Channel Center Extractor (L + R) * 0.5 -> Butterworth 250Hz-3800Hz Bandpass -> +4dB @ 2200Hz Presence Boost
 * - Instrumental Only: ChannelSplitter(2) + Gain(-1) + ChannelMerger(2) L-R Phase Cancellation (>180Hz) + Mono Bass Retention (<180Hz)
 */
export function createAudioSeparatorEngine(ctx: AudioContext): AudioSeparatorEngine {
  const input = ctx.createGain();
  const output = ctx.createGain();
  input.gain.value = 1;
  output.gain.value = 1;

  // 1. Dry / Full Mix Branch
  const dryGain = ctx.createGain();
  dryGain.gain.value = 1;
  input.connect(dryGain);
  dryGain.connect(output);

  // Shared Stereo Channel Splitter
  const splitter = ctx.createChannelSplitter(2);
  input.connect(splitter);

  // Mid-Channel Center Extractor: (L + R) * 0.5
  const midLeftGain = ctx.createGain();
  const midRightGain = ctx.createGain();
  midLeftGain.gain.value = 0.5;
  midRightGain.gain.value = 0.5;
  const midSum = ctx.createGain();
  midSum.gain.value = 1;

  splitter.connect(midLeftGain, 0);
  splitter.connect(midRightGain, 1);
  midLeftGain.connect(midSum);
  midRightGain.connect(midSum);

  // 2. Vocal Only Branch (250Hz HP + 3800Hz LP Butterworth + +4dB 2200Hz Presence)
  const vocalHP = ctx.createBiquadFilter();
  vocalHP.type = 'highpass';
  vocalHP.frequency.value = 250;
  vocalHP.Q.value = 0.7071;

  const vocalLP = ctx.createBiquadFilter();
  vocalLP.type = 'lowpass';
  vocalLP.frequency.value = 3800;
  vocalLP.Q.value = 0.7071;

  const vocalPresence = ctx.createBiquadFilter();
  vocalPresence.type = 'peaking';
  vocalPresence.frequency.value = 2200;
  vocalPresence.Q.value = 1.1;
  vocalPresence.gain.value = 4;

  const vocalMerger = ctx.createChannelMerger(2);
  const vocalGain = ctx.createGain();
  vocalGain.gain.value = 0;

  midSum.connect(vocalHP);
  vocalHP.connect(vocalLP);
  vocalLP.connect(vocalPresence);
  vocalPresence.connect(vocalMerger, 0, 0);
  vocalPresence.connect(vocalMerger, 0, 1);
  vocalMerger.connect(vocalGain);
  vocalGain.connect(output);

  // 3. Instrumental Only Branch: Stereo L-R Phase Cancellation (>180Hz) + Mono Bass (<180Hz)
  const invertRight = ctx.createGain();
  invertRight.gain.value = -1;
  const diffSideSum = ctx.createGain();
  diffSideSum.gain.value = 1;

  splitter.connect(diffSideSum, 0);
  splitter.connect(invertRight, 1);
  invertRight.connect(diffSideSum);

  const instSideHP = ctx.createBiquadFilter();
  instSideHP.type = 'highpass';
  instSideHP.frequency.value = 180;
  instSideHP.Q.value = 0.7071;

  const instSideLevel = ctx.createGain();
  instSideLevel.gain.value = 0.92;

  const instBassLP = ctx.createBiquadFilter();
  instBassLP.type = 'lowpass';
  instBassLP.frequency.value = 180;
  instBassLP.Q.value = 0.7071;

  const instBassLevel = ctx.createGain();
  instBassLevel.gain.value = 0.88;

  const instMerger = ctx.createChannelMerger(2);
  const instGain = ctx.createGain();
  instGain.gain.value = 0;

  diffSideSum.connect(instSideHP);
  instSideHP.connect(instSideLevel);
  instSideLevel.connect(instMerger, 0, 0);
  instSideLevel.connect(instMerger, 0, 1);

  midSum.connect(instBassLP);
  instBassLP.connect(instBassLevel);
  instBassLevel.connect(instMerger, 0, 0);
  instBassLevel.connect(instMerger, 0, 1);

  instMerger.connect(instGain);
  instGain.connect(output);

  const setModeAndStrength = (mode: AudioMixMode, strengthPct: number) => {
    const clamped = Math.max(0, Math.min(100, Number.isFinite(strengthPct) ? strengthPct : 85));
    const wet = clamped / 100;
    const now = ctx.currentTime;
    const tc = 0.025;

    let targetDry = 1;
    let targetVocal = 0;
    let targetInst = 0;

    if (mode === 'vocal') {
      targetDry = 1 - wet;
      targetVocal = wet * 1.15;
      targetInst = 0;
    } else if (mode === 'instrumental') {
      targetDry = 1 - wet;
      targetVocal = 0;
      targetInst = wet;
    }

    dryGain.gain.setTargetAtTime(targetDry, now, tc);
    vocalGain.gain.setTargetAtTime(targetVocal, now, tc);
    instGain.gain.setTargetAtTime(targetInst, now, tc);
  };

  const dispose = () => {
    try {
      input.disconnect();
      output.disconnect();
      dryGain.disconnect();
      splitter.disconnect();
      midLeftGain.disconnect();
      midRightGain.disconnect();
      midSum.disconnect();
      vocalHP.disconnect();
      vocalLP.disconnect();
      vocalPresence.disconnect();
      vocalMerger.disconnect();
      vocalGain.disconnect();
      invertRight.disconnect();
      diffSideSum.disconnect();
      instSideHP.disconnect();
      instSideLevel.disconnect();
      instBassLP.disconnect();
      instBassLevel.disconnect();
      instMerger.disconnect();
      instGain.disconnect();
    } catch {
      // ignore disconnect errors during teardown
    }
  };

  return {
    input,
    output,
    setModeAndStrength,
    dispose,
  };
}
