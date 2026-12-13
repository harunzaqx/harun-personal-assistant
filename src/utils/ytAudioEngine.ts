import { isValidYouTubeVideoId } from './streamingEngine';

export interface Stage3Callbacks {
  onPlaying?: (currentTime: number, duration: number) => void;
  onPaused?: () => void;
  onEnded?: () => void;
  onTimeUpdate?: (currentTime: number, duration: number) => void;
  onError?: (reason: string) => void;
}

interface YTPlayerInstance {
  loadVideoById: (opts: { videoId: string; startSeconds?: number } | string) => void;
  playVideo: () => void;
  pauseVideo: () => void;
  stopVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead?: boolean) => void;
  setVolume: (volume: number) => void;
  mute: () => void;
  unMute: () => void;
  setPlaybackRate: (suggestedRate: number) => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  getPlayerState: () => number;
  destroy: () => void;
}

interface YTNamespace {
  Player: new (
    el: HTMLElement | string,
    opts: {
      width?: number;
      height?: number;
      host?: string;
      videoId?: string;
      playerVars?: Record<string, string | number>;
      events?: {
        onReady?: () => void;
        onStateChange?: (ev: { data: number }) => void;
        onError?: (ev: { data: number }) => void;
      };
    }
  ) => YTPlayerInstance;
  PlayerState?: {
    UNSTARTED: -1;
    ENDED: 0;
    PLAYING: 1;
    PAUSED: 2;
    BUFFERING: 3;
    CUED: 5;
  };
}

declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

const YT_NOCOOKIE_ORIGIN = 'https://www.youtube-nocookie.com';
const YT_ALLOWED_ORIGINS = new Set(['https://www.youtube-nocookie.com', 'https://www.youtube.com']);

let ytApiLoadPromise: Promise<boolean> | null = null;

export function loadYouTubeIframeApi(timeoutMs = 2500): Promise<boolean> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.resolve(false);
  }
  if (window.YT?.Player) {
    return Promise.resolve(true);
  }
  if (ytApiLoadPromise) return ytApiLoadPromise;

  ytApiLoadPromise = new Promise<boolean>((resolve) => {
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      resolve(ok);
    };

    const prevReady = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      try {
        prevReady?.();
      } catch {
        // ignore previous hook error
      }
      if (window.YT?.Player) finish(true);
    };

    const existingScript = document.querySelector('script[src*="youtube.com/iframe_api"]');
    if (!existingScript) {
      const script = document.createElement('script');
      script.src = 'https://www.youtube.com/iframe_api';
      script.async = true;
      script.onerror = () => finish(false);
      document.head.appendChild(script);
    }

    const poll = setInterval(() => {
      if (window.YT?.Player) {
        clearInterval(poll);
        finish(true);
      }
    }, 100);

    setTimeout(() => {
      clearInterval(poll);
      finish(Boolean(window.YT?.Player));
    }, timeoutMs);
  });

  return ytApiLoadPromise;
}

export class Stage3YouTubeAudioController {
  private hostEl: HTMLElement | null = null;
  private ytPlayer: YTPlayerInstance | null = null;
  private rawIframe: HTMLIFrameElement | null = null;
  private callbacks: Stage3Callbacks = {};
  private active = false;
  private ready = false;
  private playing = false;
  private currentVideoId = '';
  private volumePct = 85;
  private muted = false;
  private playbackRate = 1;
  private knownTime = 0;
  private knownDuration = 0;
  private lastClockMs = 0;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private messageHandler: ((ev: MessageEvent) => void) | null = null;
  private loadSeq = 0;

  public attachHost(el: HTMLElement | null): void {
    this.hostEl = el;
  }

  public setCallbacks(cb: Stage3Callbacks): void {
    this.callbacks = cb;
  }

  public isActive(): boolean {
    return this.active;
  }

  public isPlaying(): boolean {
    return this.active && this.playing;
  }

  public getCurrentTime(): number {
    if (!this.active) return 0;
    if (this.ytPlayer && this.ready) {
      try {
        const t = this.ytPlayer.getCurrentTime();
        if (Number.isFinite(t) && t >= 0) {
          this.knownTime = t;
          this.lastClockMs = performance.now();
          return t;
        }
      } catch {
        // use interpolated clock below
      }
    }
    if (this.playing && this.lastClockMs > 0) {
      const elapsed = Math.max(0, (performance.now() - this.lastClockMs) / 1000) * this.playbackRate;
      const next = this.knownTime + elapsed;
      return this.knownDuration > 0 ? Math.min(this.knownDuration, next) : next;
    }
    return this.knownTime;
  }

  public getDuration(): number {
    if (!this.active) return 0;
    if (this.ytPlayer && this.ready) {
      try {
        const d = this.ytPlayer.getDuration();
        if (Number.isFinite(d) && d > 0) {
          this.knownDuration = d;
          return d;
        }
      } catch {
        // use cached duration
      }
    }
    return this.knownDuration;
  }

  private applyAudioSettings(): void {
    if (this.ytPlayer && this.ready) {
      try {
        this.ytPlayer.setVolume(this.volumePct);
        if (this.muted) this.ytPlayer.mute();
        else this.ytPlayer.unMute();
        this.ytPlayer.setPlaybackRate(this.playbackRate);
      } catch {
        // ignore setting timing errors
      }
      return;
    }
    if (this.rawIframe?.contentWindow) {
      this.postCommand('setVolume', [this.volumePct]);
      this.postCommand(this.muted ? 'mute' : 'unMute');
      this.postCommand('setPlaybackRate', [this.playbackRate]);
    }
  }

  private postCommand(func: string, args: Array<string | number | boolean> = []): void {
    const win = this.rawIframe?.contentWindow;
    if (!win) return;
    try {
      win.postMessage(
        JSON.stringify({
          event: 'command',
          func,
          args,
        }),
        YT_NOCOOKIE_ORIGIN
      );
    } catch {
      // ignore cross-origin post errors
    }
  }

  private startPolling(): void {
    this.stopPolling();
    this.pollTimer = setInterval(() => {
      if (!this.active) return;
      const t = this.getCurrentTime();
      const d = this.getDuration();
      this.callbacks.onTimeUpdate?.(t, d);
    }, 220);
  }

  private stopPolling(): void {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  private ensureMessageListener(): void {
    if (this.messageHandler || typeof window === 'undefined') return;
    this.messageHandler = (ev: MessageEvent) => {
      if (!this.active || !this.rawIframe || !YT_ALLOWED_ORIGINS.has(ev.origin)) return;
      let payload: unknown = ev.data;
      if (typeof payload === 'string') {
        try {
          payload = JSON.parse(payload);
        } catch {
          return;
        }
      }
      if (!payload || typeof payload !== 'object') return;
      const msg = payload as {
        event?: string;
        info?: { currentTime?: number; duration?: number; playerState?: number };
      };
      if (msg.event === 'infoDelivery' && msg.info) {
        if (typeof msg.info.duration === 'number' && Number.isFinite(msg.info.duration) && msg.info.duration > 0) {
          this.knownDuration = msg.info.duration;
        }
        if (typeof msg.info.currentTime === 'number' && Number.isFinite(msg.info.currentTime)) {
          this.knownTime = Math.max(0, msg.info.currentTime);
          this.lastClockMs = performance.now();
          this.callbacks.onTimeUpdate?.(this.knownTime, this.knownDuration);
        }
        if (typeof msg.info.playerState === 'number') {
          this.handlePlayerState(msg.info.playerState);
        }
      }
    };
    window.addEventListener('message', this.messageHandler);
  }

  private removeMessageListener(): void {
    if (this.messageHandler && typeof window !== 'undefined') {
      window.removeEventListener('message', this.messageHandler);
      this.messageHandler = null;
    }
  }

  private handlePlayerState(state: number): void {
    if (!this.active) return;
    // 0 = ENDED, 1 = PLAYING, 2 = PAUSED
    if (state === 1) {
      this.playing = true;
      this.lastClockMs = performance.now();
      this.callbacks.onPlaying?.(this.getCurrentTime(), this.getDuration());
    } else if (state === 2) {
      this.playing = false;
      this.callbacks.onPaused?.();
    } else if (state === 0) {
      this.playing = false;
      this.callbacks.onEnded?.();
    }
  }

  public async loadAndPlay(
    videoId: string,
    opts?: {
      startSeconds?: number;
      estimatedDuration?: number;
      volume?: number;
      muted?: boolean;
      playbackRate?: number;
    }
  ): Promise<boolean> {
    if (!isValidYouTubeVideoId(videoId) || !this.hostEl) {
      return false;
    }

    const seq = ++this.loadSeq;
    const startSec = Math.max(0, opts?.startSeconds || 0);
    if (typeof opts?.volume === 'number') this.volumePct = Math.round(Math.max(0, Math.min(1, opts.volume)) * 100);
    if (typeof opts?.muted === 'boolean') this.muted = opts.muted;
    if (typeof opts?.playbackRate === 'number') this.playbackRate = opts.playbackRate;

    this.active = true;
    this.currentVideoId = videoId;
    this.knownTime = startSec;
    this.knownDuration = Math.max(0, opts?.estimatedDuration || 0);
    this.lastClockMs = performance.now();

    // Try fast reuse of mounted YT.Player
    if (this.ytPlayer && this.ready) {
      try {
        this.applyAudioSettings();
        this.ytPlayer.loadVideoById({ videoId, startSeconds: startSec });
        this.ytPlayer.playVideo();
        this.playing = true;
        this.startPolling();
        this.callbacks.onPlaying?.(startSec, this.knownDuration);
        return true;
      } catch {
        this.destroyPlayers();
      }
    }

    const apiReady = await loadYouTubeIframeApi(2500);
    if (seq !== this.loadSeq || !this.active || !this.hostEl) return false;

    this.destroyPlayers();

    if (apiReady && window.YT?.Player) {
      const mountNode = document.createElement('div');
      this.hostEl.innerHTML = '';
      this.hostEl.appendChild(mountNode);

      try {
        this.ready = false;
        this.ytPlayer = new window.YT.Player(mountNode, {
          width: 200,
          height: 112,
          host: YT_NOCOOKIE_ORIGIN,
          videoId,
          playerVars: {
            autoplay: 1,
            controls: 0,
            disablekb: 1,
            enablejsapi: 1,
            fs: 0,
            iv_load_policy: 3,
            modestbranding: 1,
            playsinline: 1,
            rel: 0,
            start: Math.floor(startSec),
            origin: window.location.origin,
          },
          events: {
            onReady: () => {
              if (!this.active || seq !== this.loadSeq) return;
              this.ready = true;
              this.applyAudioSettings();
              if (startSec > 0.5) {
                try {
                  this.ytPlayer?.seekTo(startSec, true);
                } catch {
                  // ignore
                }
              }
              try {
                this.ytPlayer?.playVideo();
              } catch {
                // ignore
              }
              this.playing = true;
              this.lastClockMs = performance.now();
              this.startPolling();
              this.callbacks.onPlaying?.(startSec, this.getDuration());
            },
            onStateChange: (ev) => {
              if (seq !== this.loadSeq) return;
              this.handlePlayerState(ev.data);
            },
            onError: (ev) => {
              if (seq !== this.loadSeq || !this.active) return;
              this.callbacks.onError?.(`Stream engine code ${ev.data}`);
            },
          },
        });
        this.playing = true;
        this.startPolling();
        this.callbacks.onPlaying?.(startSec, this.knownDuration);
        return true;
      } catch {
        this.destroyPlayers();
      }
    }

    // Fallback Path: Direct nocookie iframe + strict-origin postMessage JS API
    this.ensureMessageListener();
    const iframe = document.createElement('iframe');
    const originParam = encodeURIComponent(window.location.origin);
    const startParam = startSec > 0.5 ? `&start=${Math.floor(startSec)}` : '';
    iframe.src = `${YT_NOCOOKIE_ORIGIN}/embed/${encodeURIComponent(
      videoId
    )}?autoplay=1&enablejsapi=1&playsinline=1&rel=0&controls=0&origin=${originParam}${startParam}`;
    iframe.allow = 'autoplay; encrypted-media';
    iframe.title = 'Background Audio Stream Engine';
    iframe.className = 'w-full h-full border-0';
    iframe.onload = () => {
      if (!this.active || seq !== this.loadSeq) return;
      this.ready = true;
      try {
        iframe.contentWindow?.postMessage(JSON.stringify({ event: 'listening', id: 1 }), YT_NOCOOKIE_ORIGIN);
      } catch {
        // ignore
      }
      this.applyAudioSettings();
      this.postCommand('playVideo');
    };
    this.hostEl.innerHTML = '';
    this.hostEl.appendChild(iframe);
    this.rawIframe = iframe;
    this.ready = false;
    this.playing = true;
    this.lastClockMs = performance.now();
    this.startPolling();
    this.callbacks.onPlaying?.(startSec, this.knownDuration);
    return true;
  }

  public play(): void {
    if (!this.active) return;
    if (this.ytPlayer && this.ready) {
      try {
        this.ytPlayer.playVideo();
      } catch {
        // ignore
      }
    } else if (this.rawIframe) {
      this.postCommand('playVideo');
    }
    this.playing = true;
    this.lastClockMs = performance.now();
    this.callbacks.onPlaying?.(this.getCurrentTime(), this.getDuration());
  }

  public pause(): void {
    if (!this.active) return;
    this.knownTime = this.getCurrentTime();
    this.playing = false;
    if (this.ytPlayer && this.ready) {
      try {
        this.ytPlayer.pauseVideo();
      } catch {
        // ignore
      }
    } else if (this.rawIframe) {
      this.postCommand('pauseVideo');
    }
    this.callbacks.onPaused?.();
  }

  public seekTo(seconds: number): void {
    if (!this.active) return;
    const dur = this.getDuration();
    const clamped = Math.max(0, dur > 0 ? Math.min(dur, seconds) : seconds);
    this.knownTime = clamped;
    this.lastClockMs = performance.now();
    if (this.ytPlayer && this.ready) {
      try {
        this.ytPlayer.seekTo(clamped, true);
      } catch {
        // ignore
      }
    } else if (this.rawIframe) {
      this.postCommand('seekTo', [clamped, true]);
    }
    this.callbacks.onTimeUpdate?.(clamped, dur);
  }

  public setVolume(v: number): void {
    this.volumePct = Math.round(Math.max(0, Math.min(1, v)) * 100);
    if (!this.active) return;
    if (this.ytPlayer && this.ready) {
      try {
        this.ytPlayer.setVolume(this.volumePct);
      } catch {
        // ignore
      }
    } else if (this.rawIframe) {
      this.postCommand('setVolume', [this.volumePct]);
    }
  }

  public setMuted(m: boolean): void {
    this.muted = m;
    if (!this.active) return;
    if (this.ytPlayer && this.ready) {
      try {
        if (m) this.ytPlayer.mute();
        else this.ytPlayer.unMute();
      } catch {
        // ignore
      }
    } else if (this.rawIframe) {
      this.postCommand(m ? 'mute' : 'unMute');
    }
  }

  public setPlaybackRate(rate: number): void {
    this.playbackRate = rate;
    if (!this.active) return;
    if (this.ytPlayer && this.ready) {
      try {
        this.ytPlayer.setPlaybackRate(rate);
      } catch {
        // ignore
      }
    } else if (this.rawIframe) {
      this.postCommand('setPlaybackRate', [rate]);
    }
  }

  private destroyPlayers(): void {
    if (this.ytPlayer) {
      try {
        this.ytPlayer.stopVideo();
        this.ytPlayer.destroy();
      } catch {
        // ignore
      }
      this.ytPlayer = null;
    }
    if (this.rawIframe) {
      try {
        this.rawIframe.src = 'about:blank';
        this.rawIframe.remove();
      } catch {
        // ignore
      }
      this.rawIframe = null;
    }
    if (this.hostEl) {
      this.hostEl.innerHTML = '';
    }
    this.ready = false;
  }

  public stop(): void {
    this.loadSeq += 1;
    this.active = false;
    this.playing = false;
    this.currentVideoId = '';
    this.knownTime = 0;
    this.knownDuration = 0;
    this.stopPolling();
    this.destroyPlayers();
  }

  public dispose(): void {
    this.stop();
    this.removeMessageListener();
    this.hostEl = null;
  }
}
