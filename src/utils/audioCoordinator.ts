export type AudioFocusSource = 'music' | 'video' | 'beat' | 'voice';

const AUDIO_FOCUS_EVENT = 'harun:audio-focus';

export function requestAudioFocus(source: AudioFocusSource): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<{ source: AudioFocusSource }>(AUDIO_FOCUS_EVENT, { detail: { source } }));
}

export function subscribeAudioFocus(
  mySource: AudioFocusSource,
  onYield: (winner: AudioFocusSource) => void
): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = (ev: Event) => {
    const custom = ev as CustomEvent<{ source: AudioFocusSource }>;
    if (custom.detail?.source && custom.detail.source !== mySource) {
      onYield(custom.detail.source);
    }
  };
  window.addEventListener(AUDIO_FOCUS_EVENT, handler);
  return () => window.removeEventListener(AUDIO_FOCUS_EVENT, handler);
}
