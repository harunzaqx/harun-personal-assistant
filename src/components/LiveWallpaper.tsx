import React, { useEffect, useRef, useState } from 'react';
import { SettingsState, WallpaperId } from '../types/vault';
import { resolveEffectiveWallpaperId } from '../utils/wallpapers';
import { sanitizeImageUrl } from '../utils/sanitize';
import { getMediaBlobUrlFromIDB } from '../utils/offlineMediaCache';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  phase: number;
  colorIdx: number;
  char?: string;
}

interface ShootingStar {
  x: number;
  y: number;
  vx: number;
  vy: number;
  len: number;
  life: number;
  maxLife: number;
}

const MATRIX_GLYPHS = '01HARUNሀሁሂሃሄህሆአኢዑኤዕኦጸ';

export const LiveWallpaper: React.FC<{ settings: SettingsState }> = ({ settings }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [timeSyncTick, setTimeSyncTick] = useState(0);

  useEffect(() => {
    if (!settings.wallpaperAutoTimeSync) return;
    const id = window.setInterval(() => setTimeSyncTick((n) => n + 1), 60_000);
    return () => window.clearInterval(id);
  }, [settings.wallpaperAutoTimeSync]);

  const effectiveId: WallpaperId = resolveEffectiveWallpaperId(settings);
  const speed = Math.max(0.25, Math.min(2, settings.wallpaperSpeed ?? 1));
  const intensity = Math.max(0.1, Math.min(1, (settings.wallpaperIntensity ?? 70) / 100));
  const dimOpacity = Math.max(0, Math.min(0.85, (settings.wallpaperDim ?? 25) / 100));
  const blurPx = Math.max(0, Math.min(16, settings.wallpaperBlurPx ?? 0));

  useEffect(() => {
    if (effectiveId === 'custom' && settings.customWallpaperUrl) return;
    if (settings.performanceMode === 'low-data' || effectiveId === 'minimal-void') return;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let lastDraw = 0;
    const frameInterval = settings.performanceMode === '60fps' ? 16 : 38;
    const isMobile = typeof window !== 'undefined' && window.innerWidth < 768;
    const countScale = (isMobile ? 0.52 : 1) * (0.4 + intensity * 0.8);

    const resize = () => {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
    };
    resize();
    window.addEventListener('resize', resize);

    const particleCount = Math.max(16, Math.round(58 * countScale));
    const particles: Particle[] = Array.from({ length: particleCount }, (_, idx) => ({
      x: Math.random() * canvas.width,
      y: Math.random() * canvas.height,
      vx: (Math.random() - 0.5) * 0.45,
      vy: (Math.random() - 0.5) * 0.45,
      r: Math.random() * 2.2 + 0.8,
      phase: Math.random() * Math.PI * 2,
      colorIdx: idx % 3,
      char: MATRIX_GLYPHS[idx % MATRIX_GLYPHS.length],
    }));

    const cols = Math.max(12, Math.floor(canvas.width / (isMobile ? 28 : 22)));
    const drops: number[] = Array.from({ length: cols }, () => Math.random() * canvas.height);

    const meteors: ShootingStar[] = [];

    const ripples = Array.from({ length: 5 }, (_, idx) => ({
      x: canvas.width * (0.2 + (idx * 0.16) % 0.7),
      y: canvas.height * (0.25 + (idx * 0.21) % 0.55),
      r: idx * 75,
      maxR: Math.max(220, Math.min(canvas.width, canvas.height) * 0.55),
    }));

    const render = (ts: number) => {
      rafId = requestAnimationFrame(render);
      if (document.hidden) return;
      if (ts - lastDraw < frameInterval) return;
      const dt = lastDraw ? Math.min(0.06, (ts - lastDraw) / 1000) : 0.016;
      lastDraw = ts;

      const t = ts * 0.001 * speed;
      const w = canvas.width;
      const h = canvas.height;

      ctx.fillStyle = '#06080F';
      ctx.fillRect(0, 0, w, h);

      const paletteColor = (alpha: number, alt = false) => {
        if (effectiveId === 'gold-nebula' || effectiveId === 'liquid-gold-silk' || effectiveId === 'solar-eclipse') {
          return alt ? `rgba(217, 119, 6, ${alpha})` : `rgba(245, 176, 65, ${alpha})`;
        }
        if (effectiveId === 'emerald-matrix' || effectiveId === 'matrix-data-rain') {
          return alt ? `rgba(0, 240, 255, ${alpha})` : `rgba(16, 185, 129, ${alpha})`;
        }
        if (effectiveId === 'celestial-crescent' || effectiveId === 'sacred-mandala' || effectiveId === 'rift-valley-sky') {
          return alt ? `rgba(0, 240, 255, ${alpha})` : `rgba(245, 176, 65, ${alpha})`;
        }
        return alt ? `rgba(245, 176, 65, ${alpha})` : `rgba(0, 240, 255, ${alpha})`;
      };

      switch (effectiveId) {
        case 'obsidian-aurora':
        case 'liquid-gold-silk': {
          const ribbons = effectiveId === 'obsidian-aurora' ? 3 : 4;
          for (let i = 0; i < ribbons; i++) {
            const grad = ctx.createLinearGradient(0, 0, w, h);
            if (effectiveId === 'obsidian-aurora') {
              grad.addColorStop(0, `rgba(0, 240, 255, ${0.09 * intensity})`);
              grad.addColorStop(0.5, `rgba(16, 185, 129, ${0.08 * intensity})`);
              grad.addColorStop(1, `rgba(245, 176, 65, ${0.04 * intensity})`);
            } else {
              grad.addColorStop(0, `rgba(245, 176, 65, ${0.12 * intensity})`);
              grad.addColorStop(0.55, `rgba(217, 119, 6, ${0.07 * intensity})`);
              grad.addColorStop(1, `rgba(0, 240, 255, ${0.03 * intensity})`);
            }
            ctx.beginPath();
            const baseY = h * (0.28 + i * 0.18);
            ctx.moveTo(0, baseY);
            for (let x = 0; x <= w; x += 64) {
              const wave = Math.sin(x * 0.004 + t * (0.7 + i * 0.2) + i) * 55 * intensity;
              const wave2 = Math.cos(x * 0.002 - t * 0.5) * 30;
              ctx.lineTo(x, baseY + wave + wave2);
            }
            ctx.lineTo(w, h);
            ctx.lineTo(0, h);
            ctx.closePath();
            ctx.fillStyle = grad;
            ctx.fill();
          }
          break;
        }

        case 'cyber-grid': {
          const horizon = h * 0.36;
          const skyGrad = ctx.createLinearGradient(0, 0, 0, horizon);
          skyGrad.addColorStop(0, '#050812');
          skyGrad.addColorStop(1, `rgba(0, 240, 255, ${0.1 * intensity})`);
          ctx.fillStyle = skyGrad;
          ctx.fillRect(0, 0, w, horizon);

          ctx.strokeStyle = `rgba(0, 240, 255, ${0.18 * intensity})`;
          ctx.lineWidth = 1;
          // Perspective vertical rays
          const center = w * 0.5;
          for (let i = -10; i <= 10; i++) {
            ctx.beginPath();
            ctx.moveTo(center + i * (w * 0.03), horizon);
            ctx.lineTo(center + i * (w * 0.18), h);
            ctx.stroke();
          }
          // Animated horizontal depth lines
          const scrollOffset = (t * 0.45) % 1;
          for (let i = 0; i < 14; i++) {
            const prog = (i + scrollOffset) / 14;
            const y = horizon + Math.pow(prog, 2.1) * (h - horizon);
            ctx.globalAlpha = Math.min(1, prog * 0.9) * intensity;
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(w, y);
            ctx.stroke();
          }
          ctx.globalAlpha = 1;
          break;
        }

        case 'rift-valley-sky': {
          const sky = ctx.createLinearGradient(0, 0, 0, h);
          sky.addColorStop(0, '#060812');
          sky.addColorStop(0.55, `rgba(14, 165, 233, ${0.1 * intensity})`);
          sky.addColorStop(0.85, `rgba(245, 176, 65, ${0.14 * intensity})`);
          sky.addColorStop(1, '#06080F');
          ctx.fillStyle = sky;
          ctx.fillRect(0, 0, w, h);

          // Layered Rift Valley mountains silhouette
          const layers = [
            { y: 0.72, amp: 48, col: '#0B1222' },
            { y: 0.8, amp: 36, col: '#090F1A' },
            { y: 0.88, amp: 24, col: '#060910' },
          ];
          layers.forEach((layer, idx) => {
            ctx.beginPath();
            ctx.moveTo(0, h);
            for (let x = 0; x <= w; x += 36) {
              const ridge =
                Math.sin(x * 0.0045 + idx * 1.9) * layer.amp +
                Math.cos(x * 0.011 + idx) * (layer.amp * 0.4);
              ctx.lineTo(x, h * layer.y + ridge);
            }
            ctx.lineTo(w, h);
            ctx.closePath();
            ctx.fillStyle = layer.col;
            ctx.fill();
          });
          break;
        }

        case 'celestial-crescent': {
          // Soft glow crescent moon + twinkling stars
          const cx = w * 0.76 + Math.sin(t * 0.2) * 14;
          const cy = h * 0.24 + Math.cos(t * 0.2) * 10;
          const moonGlow = ctx.createRadialGradient(cx, cy, 10, cx, cy, 160 * intensity + 40);
          moonGlow.addColorStop(0, `rgba(245, 176, 65, ${0.22 * intensity})`);
          moonGlow.addColorStop(1, 'rgba(6, 8, 15, 0)');
          ctx.fillStyle = moonGlow;
          ctx.fillRect(0, 0, w, h);

          ctx.save();
          ctx.globalAlpha = 0.78 * intensity;
          ctx.fillStyle = '#F5B041';
          ctx.beginPath();
          ctx.arc(cx, cy, 38, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#06080F';
          ctx.beginPath();
          ctx.arc(cx + 15, cy - 8, 34, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
          break;
        }

        case 'solar-eclipse': {
          const cx = w * 0.5;
          const cy = h * 0.42;
          const baseR = Math.min(w, h) * 0.14;
          const corona = ctx.createRadialGradient(cx, cy, baseR * 0.9, cx, cy, baseR * 3.1);
          corona.addColorStop(0, `rgba(245, 176, 65, ${0.55 * intensity})`);
          corona.addColorStop(0.28, `rgba(0, 240, 255, ${0.18 * intensity})`);
          corona.addColorStop(1, 'rgba(6, 8, 15, 0)');
          ctx.fillStyle = corona;
          ctx.beginPath();
          ctx.arc(cx, cy, baseR * 3.1, 0, Math.PI * 2);
          ctx.fill();

          ctx.strokeStyle = `rgba(245, 176, 65, ${0.6 * intensity})`;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(cx, cy, baseR + Math.sin(t * 1.5) * 3, 0, Math.PI * 2);
          ctx.stroke();

          ctx.fillStyle = '#04060B';
          ctx.beginPath();
          ctx.arc(cx, cy, baseR * 0.96, 0, Math.PI * 2);
          ctx.fill();
          break;
        }

        case 'sacred-mandala': {
          const cx = w * 0.5;
          const cy = h * 0.5;
          const maxR = Math.min(w, h) * 0.38;
          ctx.save();
          ctx.translate(cx, cy);
          ctx.strokeStyle = `rgba(245, 176, 65, ${0.14 * intensity})`;
          ctx.lineWidth = 1;
          for (let ring = 1; ring <= 4; ring++) {
            ctx.save();
            ctx.rotate(t * (ring % 2 === 0 ? 0.12 : -0.1));
            const r = (maxR * ring) / 4;
            const sides = 8;
            ctx.beginPath();
            for (let s = 0; s <= sides; s++) {
              const a = (s * Math.PI * 2) / sides;
              const px = Math.cos(a) * r;
              const py = Math.sin(a) * r;
              if (s === 0) ctx.moveTo(px, py);
              else ctx.lineTo(px, py);
            }
            ctx.stroke();
            ctx.beginPath();
            ctx.strokeStyle = `rgba(0, 240, 255, ${0.1 * intensity})`;
            ctx.arc(0, 0, r * 0.85, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
          }
          ctx.restore();
          break;
        }

        case 'zen-ripples': {
          ctx.lineWidth = 1.25;
          ripples.forEach((rp, idx) => {
            rp.r += dt * 42 * speed;
            if (rp.r > rp.maxR) {
              rp.r = 4;
              rp.x = w * (0.15 + Math.random() * 0.7);
              rp.y = h * (0.15 + Math.random() * 0.7);
            }
            const alpha = Math.max(0, 1 - rp.r / rp.maxR) * 0.35 * intensity;
            ctx.strokeStyle = idx % 2 === 0 ? `rgba(0, 240, 255, ${alpha})` : `rgba(16, 185, 129, ${alpha})`;
            ctx.beginPath();
            ctx.arc(rp.x, rp.y, rp.r, 0, Math.PI * 2);
            ctx.stroke();
          });
          break;
        }

        case 'matrix-data-rain':
        case 'emerald-matrix': {
          const fontSize = isMobile ? 15 : 13;
          ctx.font = `${fontSize}px monospace`;
          const stepW = w / Math.max(1, drops.length);
          for (let i = 0; i < drops.length; i++) {
            const x = i * stepW;
            const y = drops[i];
            const ch = MATRIX_GLYPHS[(i + Math.floor(t * 8)) % MATRIX_GLYPHS.length];
            ctx.fillStyle =
              i % 5 === 0
                ? `rgba(0, 240, 255, ${0.42 * intensity})`
                : `rgba(16, 185, 129, ${0.36 * intensity})`;
            ctx.fillText(ch, x, y);
            drops[i] += dt * (75 + (i % 6) * 18) * speed;
            if (drops[i] > h + 20) drops[i] = -Math.random() * 140;
          }
          break;
        }

        case 'nebula-shooting-stars': {
          const glow = ctx.createRadialGradient(w * 0.3, h * 0.3, 10, w * 0.3, h * 0.3, w * 0.65);
          glow.addColorStop(0, `rgba(0, 240, 255, ${0.14 * intensity})`);
          glow.addColorStop(0.5, `rgba(245, 176, 65, ${0.06 * intensity})`);
          glow.addColorStop(1, 'rgba(6, 8, 15, 0)');
          ctx.fillStyle = glow;
          ctx.fillRect(0, 0, w, h);

          if (meteors.length < 4 && Math.random() < 0.03 * speed) {
            meteors.push({
              x: Math.random() * w * 0.8,
              y: Math.random() * h * 0.4,
              vx: 420 + Math.random() * 240,
              vy: 180 + Math.random() * 130,
              len: 85 + Math.random() * 60,
              life: 0,
              maxLife: 1.1,
            });
          }
          for (let i = meteors.length - 1; i >= 0; i--) {
            const m = meteors[i];
            m.x += m.vx * dt * speed;
            m.y += m.vy * dt * speed;
            m.life += dt * speed;
            const alpha = Math.max(0, 1 - m.life / m.maxLife) * intensity;
            const g = ctx.createLinearGradient(m.x, m.y, m.x - m.len, m.y - m.len * 0.4);
            g.addColorStop(0, `rgba(0, 240, 255, ${alpha})`);
            g.addColorStop(1, 'rgba(0, 240, 255, 0)');
            ctx.strokeStyle = g;
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(m.x, m.y);
            ctx.lineTo(m.x - m.len, m.y - m.len * 0.4);
            ctx.stroke();
            if (m.life >= m.maxLife) meteors.splice(i, 1);
          }
          break;
        }

        default: {
          // Ambient nebula wash for gold-nebula, shashemene-night, ocean-bioluminescence, etc.
          const g = ctx.createRadialGradient(
            w * 0.28 + Math.sin(t * 0.35) * 70,
            h * 0.25 + Math.cos(t * 0.25) * 45,
            24,
            w * 0.35,
            h * 0.3,
            w * 0.62
          );
          g.addColorStop(0, paletteColor(0.14 * intensity, false));
          g.addColorStop(0.55, paletteColor(0.06 * intensity, true));
          g.addColorStop(1, 'rgba(6, 8, 15, 0)');
          ctx.fillStyle = g;
          ctx.fillRect(0, 0, w, h);
          break;
        }
      }

      // Overlay particles / constellations / bokeh / fireflies depending on scene
      if (effectiveId === 'neural-constellation') {
        const linkDist = isMobile ? 105 : 140;
        for (let i = 0; i < particles.length; i++) {
          const a = particles[i];
          a.x = (a.x + a.vx * dt * 60 * speed + w) % w;
          a.y = (a.y + a.vy * dt * 60 * speed + h) % h;
          ctx.fillStyle = `rgba(0, 240, 255, ${0.65 * intensity})`;
          ctx.beginPath();
          ctx.arc(a.x, a.y, a.r, 0, Math.PI * 2);
          ctx.fill();
          for (let j = i + 1; j < particles.length; j++) {
            const b = particles[j];
            const dx = a.x - b.x;
            const dy = a.y - b.y;
            const d = Math.hypot(dx, dy);
            if (d < linkDist) {
              ctx.strokeStyle = `rgba(0, 240, 255, ${(1 - d / linkDist) * 0.28 * intensity})`;
              ctx.lineWidth = 0.8;
              ctx.beginPath();
              ctx.moveTo(a.x, a.y);
              ctx.lineTo(b.x, b.y);
              ctx.stroke();
            }
          }
        }
      } else if (effectiveId === 'cyberpunk-bokeh' || effectiveId === 'ocean-bioluminescence') {
        for (const p of particles) {
          p.y -= (0.25 + p.r * 0.08) * dt * 50 * speed;
          p.x += Math.sin(t + p.phase) * 0.25 * speed;
          if (p.y < -30) p.y = h + 30;
          const rad = (effectiveId === 'cyberpunk-bokeh' ? p.r * 9 : p.r * 5) + 4;
          const bg = ctx.createRadialGradient(p.x, p.y, 1, p.x, p.y, rad);
          const col =
            p.colorIdx === 0
              ? `rgba(0, 240, 255, ${0.22 * intensity})`
              : p.colorIdx === 1
                ? `rgba(16, 185, 129, ${0.2 * intensity})`
                : `rgba(245, 176, 65, ${0.18 * intensity})`;
          bg.addColorStop(0, col);
          bg.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = bg;
          ctx.beginPath();
          ctx.arc(p.x, p.y, rad, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (effectiveId === 'midnight-fireflies') {
        for (const p of particles) {
          p.x = (p.x + Math.cos(t * 0.8 + p.phase) * 0.45 * speed + w) % w;
          p.y = (p.y + Math.sin(t * 0.7 + p.phase) * 0.45 * speed + h) % h;
          const pulse = (Math.sin(t * 2.2 + p.phase) + 1) * 0.5;
          const r = p.r * 4.5 + 3;
          const fg = ctx.createRadialGradient(p.x, p.y, 0.5, p.x, p.y, r);
          fg.addColorStop(0, `rgba(245, 176, 65, ${0.65 * pulse * intensity})`);
          fg.addColorStop(1, 'rgba(245, 176, 65, 0)');
          ctx.fillStyle = fg;
          ctx.beginPath();
          ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (effectiveId !== 'matrix-data-rain') {
        // Gentle drifting starfield accent across all other scenes
        for (const p of particles) {
          p.y -= (0.14 + p.r * 0.05) * dt * 45 * speed;
          if (p.y < 0) p.y = h;
          const twinkle = 0.3 + 0.5 * ((Math.sin(t * 1.8 + p.phase) + 1) * 0.5);
          ctx.fillStyle = paletteColor(twinkle * intensity, p.colorIdx === 1);
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    };

    rafId = requestAnimationFrame(render);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, [effectiveId, intensity, settings.customWallpaperUrl, settings.performanceMode, speed, timeSyncTick]);

  const safeCustomWallpaper = sanitizeImageUrl(settings.customWallpaperUrl);
  const [offlineWallUrl, setOfflineWallUrl] = useState('');

  useEffect(() => {
    let cancelled = false;
    let createdUrl = '';
    if (effectiveId === 'custom' && safeCustomWallpaper.startsWith('https://')) {
      getMediaBlobUrlFromIDB('custom_wallpaper').then((url) => {
        if (!url) return;
        if (cancelled) {
          URL.revokeObjectURL(url);
          return;
        }
        createdUrl = url;
        setOfflineWallUrl(url);
      });
    } else {
      setOfflineWallUrl('');
    }
    return () => {
      cancelled = true;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [effectiveId, safeCustomWallpaper]);

  const effectiveWallpaperBg =
    typeof navigator !== 'undefined' && navigator.onLine === false && offlineWallUrl
      ? offlineWallUrl
      : safeCustomWallpaper || offlineWallUrl;

  return (
    <>
      {effectiveId === 'custom' && effectiveWallpaperBg ? (
        <div
          id="liveWallpaperCanvas"
          className="fixed inset-0 z-0 pointer-events-none bg-cover bg-center transition-all duration-500"
          style={{
            backgroundImage: `url("${effectiveWallpaperBg.replace(/"/g, '%22')}")`,
            opacity: Math.max(0.15, Math.min(0.8, 1 - dimOpacity * 0.7)),
            filter: blurPx > 0 ? `blur(${blurPx}px)` : undefined,
          }}
        />
      ) : (
        <canvas
          id="liveWallpaperCanvas"
          ref={canvasRef}
          className="fixed inset-0 z-0 w-full h-full pointer-events-none"
          style={blurPx > 0 ? { filter: `blur(${blurPx}px)` } : undefined}
        />
      )}
      {dimOpacity > 0 && effectiveId !== 'minimal-void' && (
        <div
          aria-hidden="true"
          className="fixed inset-0 z-0 pointer-events-none bg-[#06080F]"
          style={{ opacity: dimOpacity * 0.65 }}
        />
      )}
    </>
  );
};
