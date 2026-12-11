import React, { useEffect, useRef } from 'react';
import { SettingsState } from '../types/vault';

export const LiveWallpaper: React.FC<{ settings: SettingsState }> = ({ settings }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (settings.wallpaperId === 'custom' && settings.customWallpaperUrl) return;
    if (settings.performanceMode === 'low-data' || settings.wallpaperId === 'minimal-void') return;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let lastDraw = 0;
    const frameInterval = settings.performanceMode === '60fps' ? 16 : 40;

    const resize = () => {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
    };
    resize();
    window.addEventListener('resize', resize);

    const stars = Array.from({ length: 42 }, () => ({
      x: Math.random() * window.innerWidth,
      y: Math.random() * window.innerHeight,
      r: Math.random() * 1.6 + 0.5,
      s: Math.random() * 0.25 + 0.08,
    }));

    const render = (ts: number) => {
      rafId = requestAnimationFrame(render);
      if (document.hidden) return;
      if (ts - lastDraw < frameInterval) return;
      lastDraw = ts;

      ctx.fillStyle = '#06080F';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      const c1 =
        settings.wallpaperId === 'gold-nebula'
          ? 'rgba(245, 176, 65, 0.11)'
          : settings.wallpaperId === 'emerald-matrix'
          ? 'rgba(16, 185, 129, 0.11)'
          : 'rgba(0, 240, 255, 0.09)';

      const g = ctx.createRadialGradient(
        canvas.width * 0.25 + Math.sin(ts * 0.0003) * 60,
        canvas.height * 0.22,
        20,
        canvas.width * 0.25,
        canvas.height * 0.22,
        canvas.width * 0.5
      );
      g.addColorStop(0, c1);
      g.addColorStop(1, 'rgba(6,8,15,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      if (settings.wallpaperId === 'cyber-grid') {
        ctx.strokeStyle = 'rgba(0, 240, 255, 0.04)';
        ctx.lineWidth = 1;
        for (let x = 0; x < canvas.width; x += 64) {
          ctx.beginPath();
          ctx.moveTo(x, 0);
          ctx.lineTo(x, canvas.height);
          ctx.stroke();
        }
        for (let y = 0; y < canvas.height; y += 64) {
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.lineTo(canvas.width, y);
          ctx.stroke();
        }
      }

      ctx.fillStyle = settings.wallpaperId === 'gold-nebula' ? '#F5B041' : '#00F0FF';
      for (const st of stars) {
        st.y -= st.s;
        if (st.y < 0) st.y = canvas.height;
        ctx.globalAlpha = 0.4;
        ctx.beginPath();
        ctx.arc(st.x, st.y, st.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    };
    rafId = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, [settings.customWallpaperUrl, settings.performanceMode, settings.wallpaperId]);

  if (settings.wallpaperId === 'custom' && settings.customWallpaperUrl) {
    return (
      <div
        className="fixed inset-0 pointer-events-none bg-cover bg-center opacity-30"
        style={{ backgroundImage: `url(${settings.customWallpaperUrl})` }}
      />
    );
  }

  return <canvas ref={canvasRef} className="fixed inset-0 w-full h-full pointer-events-none" />;
};
