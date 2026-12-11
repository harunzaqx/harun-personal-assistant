import React, { useEffect, useRef, useState } from 'react';
import { Trophy } from 'lucide-react';
import { useVault } from '../context/VaultContext';
import { SoundFX } from '../utils/soundfx';

export type GameId =
  | 'penalty'
  | 'snake'
  | '2048'
  | 'breaker'
  | 'memory'
  | 'jet'
  | 'defender'
  | 'typing'
  | 'pong'
  | 'strategy';

const GAME_CATALOG: Array<{ id: GameId; name: string; desc: string }> = [
  { id: 'penalty', name: 'Penalty Shootout', desc: 'Aim & curve past the keeper' },
  { id: 'snake', name: 'Neon Snake', desc: 'Swipe or arrow keys to grow' },
  { id: '2048', name: '2048 Prism', desc: 'Slide & merge to 2048' },
  { id: 'breaker', name: 'Neon Brick Breaker', desc: 'Deflect energy ball & shatter bricks' },
  { id: 'memory', name: 'Memory Matrix & Reflex', desc: 'Repeat glowing neural patterns' },
  { id: 'jet', name: 'Gravity Jet', desc: 'Tap to boost through cyber gates' },
  { id: 'defender', name: 'Starfighter Defender', desc: 'Blast incoming asteroid waves' },
  { id: 'typing', name: 'Speed Typing & Scramble', desc: 'Beat WPM & vocabulary targets' },
  { id: 'pong', name: 'Neon Pong vs AI', desc: 'Outscore smart adaptive AI' },
  { id: 'strategy', name: 'Tic-Tac-Toe & Connect-4', desc: 'Classic strategy vs tactical bot' },
];

export const ArcadeStudio: React.FC = () => {
  const { vault, updateVault } = useVault();
  const [activeGame, setActiveGame] = useState<GameId>('penalty');
  const [score, setScore] = useState(0);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const awardTrophy = (gameId: string, achievedScore: number) => {
    if (!vault) return;
    const trophyKey = `${gameId}_master`;
    if (achievedScore >= 5 && !vault.trophyIds.includes(trophyKey)) {
      SoundFX.chime();
      updateVault((prev) => ({
        ...prev,
        trophyIds: [...prev.trophyIds, trophyKey],
        mirror: { ...prev.mirror, xp: prev.mirror.xp + 25 },
      }));
    }
  };

  // Interactive Canvas loop for Canvas-based games
  const [snakeDir, setSnakeDir] = useState<{ x: number; y: number }>({ x: 1, y: 0 });
  const snakeDirRef = useRef(snakeDir);
  snakeDirRef.current = snakeDir;

  const paddleXRef = useRef(160);
  const jetThrustRef = useRef(false);
  const defenderXRef = useRef(180);
  const bulletsRef = useRef<Array<{ x: number; y: number }>>([]);
  const penaltyKickRef = useRef<((target: 'left' | 'center' | 'right') => void) | null>(null);

  useEffect(() => {
    setScore(0);
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let intervalId: ReturnType<typeof setInterval> | null = null;

    if (activeGame === 'snake') {
      let snake = [{ x: 8, y: 8 }];
      let food = { x: 12, y: 8 };
      let pts = 0;
      const step = () => {
        const head = {
          x: (snake[0].x + snakeDirRef.current.x + 20) % 20,
          y: (snake[0].y + snakeDirRef.current.y + 15) % 15,
        };
        if (snake.some((s) => s.x === head.x && s.y === head.y)) {
          snake = [{ x: 8, y: 8 }];
          pts = 0;
          setScore(0);
        } else {
          snake.unshift(head);
          if (head.x === food.x && head.y === food.y) {
            pts += 1;
            setScore(pts);
            awardTrophy('snake', pts);
            SoundFX.chime();
            food = { x: Math.floor(Math.random() * 20), y: Math.floor(Math.random() * 15) };
          } else {
            snake.pop();
          }
        }
        ctx.fillStyle = '#06080F';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.fillStyle = '#F5B041';
        ctx.fillRect(food.x * 20 + 2, food.y * 20 + 2, 16, 16);
        snake.forEach((s, i) => {
          ctx.fillStyle = i === 0 ? '#00F0FF' : '#0EA5E9';
          ctx.fillRect(s.x * 20 + 1, s.y * 20 + 1, 18, 18);
        });
      };
      intervalId = setInterval(step, 130);
    } else if (activeGame === 'breaker' || activeGame === 'pong') {
      let bx = 200, by = 180, bvx = 3, bvy = -3;
      let pts = 0;
      let aiX = 160;
      const bricks: Array<{ x: number; y: number; alive: boolean }> = [];
      for (let r = 0; r < 3; r++) {
        for (let c = 0; c < 8; c++) bricks.push({ x: 12 + c * 48, y: 20 + r * 22, alive: true });
      }
      const loop = () => {
        if (document.hidden) {
          rafId = requestAnimationFrame(loop);
          return;
        }
        ctx.fillStyle = '#06080F';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        bx += bvx;
        by += bvy;
        if (bx < 8 || bx > canvas.width - 8) bvx *= -1;
        if (activeGame === 'breaker') {
          if (by < 8) bvy *= -1;
          for (const br of bricks) {
            if (br.alive && bx > br.x && bx < br.x + 42 && by > br.y && by < br.y + 16) {
              br.alive = false;
              bvy *= -1;
              pts += 1;
              setScore(pts);
              awardTrophy('breaker', pts);
              SoundFX.click();
            }
          }
          bricks.forEach((br) => {
            if (!br.alive) return;
            ctx.fillStyle = '#F5B041';
            ctx.fillRect(br.x, br.y, 42, 14);
          });
        } else {
          // Pong AI paddle at top
          aiX += (bx - (aiX + 40)) * 0.08;
          ctx.fillStyle = '#F5B041';
          ctx.fillRect(aiX, 12, 80, 10);
          if (by < 26 && bx > aiX && bx < aiX + 80) bvy = Math.abs(bvy);
          if (by < 0) {
            pts += 1;
            setScore(pts);
            awardTrophy('pong', pts);
            bx = 200; by = 150; bvy = 3;
          }
        }
        // Player paddle
        ctx.fillStyle = '#00F0FF';
        ctx.fillRect(paddleXRef.current, canvas.height - 20, 80, 10);
        if (by > canvas.height - 24 && bx > paddleXRef.current && bx < paddleXRef.current + 80) {
          bvy = -Math.abs(bvy);
          SoundFX.click();
        }
        if (by > canvas.height) {
          bx = 200; by = 150; bvy = -3;
        }
        ctx.beginPath();
        ctx.arc(bx, by, 7, 0, Math.PI * 2);
        ctx.fillStyle = '#FFFFFF';
        ctx.fill();
        rafId = requestAnimationFrame(loop);
      };
      loop();
    } else if (activeGame === 'jet') {
      let jy = 140, jv = 0, pts = 0;
      const gates = [{ x: 380, gapY: 110 }];
      const loop = () => {
        if (document.hidden) {
          rafId = requestAnimationFrame(loop);
          return;
        }
        ctx.fillStyle = '#06080F';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        jv += jetThrustRef.current ? -0.55 : 0.32;
        jy = Math.max(12, Math.min(canvas.height - 16, jy + jv));
        for (const g of gates) {
          g.x -= 2.6;
          ctx.fillStyle = '#F5B041';
          ctx.fillRect(g.x, 0, 24, g.gapY - 45);
          ctx.fillRect(g.x, g.gapY + 45, 24, canvas.height);
          if (g.x < 70 && g.x + 24 > 50 && (jy < g.gapY - 45 || jy > g.gapY + 45)) {
            jy = 140; jv = 0; pts = 0; setScore(0); g.x = 400;
          }
          if (g.x < -24) {
            g.x = 400;
            g.gapY = 70 + Math.random() * 140;
            pts += 1;
            setScore(pts);
            awardTrophy('jet', pts);
          }
        }
        ctx.fillStyle = '#00F0FF';
        ctx.fillRect(50, jy - 8, 22, 16);
        rafId = requestAnimationFrame(loop);
      };
      loop();
    } else if (activeGame === 'defender') {
      let pts = 0;
      const rocks = Array.from({ length: 5 }, (_, i) => ({ x: 40 + i * 75, y: -i * 60 }));
      const loop = () => {
        if (document.hidden) {
          rafId = requestAnimationFrame(loop);
          return;
        }
        ctx.fillStyle = '#06080F';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        bulletsRef.current = bulletsRef.current.filter((b) => b.y > 0);
        bulletsRef.current.forEach((b) => {
          b.y -= 6;
          ctx.fillStyle = '#00F0FF';
          ctx.fillRect(b.x - 2, b.y, 4, 10);
        });
        rocks.forEach((r) => {
          r.y += 1.6;
          if (r.y > canvas.height) {
            r.y = -20;
            r.x = 20 + Math.random() * 360;
          }
          for (const b of bulletsRef.current) {
            if (Math.abs(b.x - r.x) < 16 && Math.abs(b.y - r.y) < 16) {
              r.y = -20;
              r.x = 20 + Math.random() * 360;
              b.y = -99;
              pts += 1;
              setScore(pts);
              awardTrophy('defender', pts);
              SoundFX.click();
            }
          }
          ctx.beginPath();
          ctx.arc(r.x, r.y, 12, 0, Math.PI * 2);
          ctx.fillStyle = '#F5B041';
          ctx.fill();
        });
        // Ship
        ctx.beginPath();
        ctx.moveTo(defenderXRef.current, canvas.height - 32);
        ctx.lineTo(defenderXRef.current - 14, canvas.height - 10);
        ctx.lineTo(defenderXRef.current + 14, canvas.height - 10);
        ctx.closePath();
        ctx.fillStyle = '#00F0FF';
        ctx.fill();
        rafId = requestAnimationFrame(loop);
      };
      loop();
    } else if (activeGame === 'penalty') {
      let keeperPos: 'left' | 'center' | 'right' = 'center';
      let ballX = 200, ballY = 250;
      let status = 'Pick Left, Center, or Right to shoot!';
      let pts = 0;

      const drawPitch = () => {
        ctx.fillStyle = '#062018';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 3;
        ctx.strokeRect(70, 24, 260, 85);
        const kx = keeperPos === 'left' ? 110 : keeperPos === 'right' ? 290 : 200;
        ctx.fillStyle = '#F5B041';
        ctx.fillRect(kx - 16, 75, 32, 34);
        ctx.beginPath();
        ctx.arc(ballX, ballY, 10, 0, Math.PI * 2);
        ctx.fillStyle = '#FFFFFF';
        ctx.fill();
        ctx.fillStyle = '#00F0FF';
        ctx.font = 'bold 13px Plus Jakarta Sans';
        ctx.textAlign = 'center';
        ctx.fillText(status, 200, 155);
      };
      drawPitch();

      penaltyKickRef.current = (target) => {
        const opts: Array<'left' | 'center' | 'right'> = ['left', 'center', 'right'];
        keeperPos = opts[Math.floor(Math.random() * 3)];
        ballX = target === 'left' ? 110 : target === 'right' ? 290 : 200;
        ballY = 65;
        if (target !== keeperPos) {
          pts += 1;
          status = 'GOAL! Keep shooting!';
          SoundFX.chime();
          awardTrophy('penalty', pts);
        } else {
          status = 'SAVED by Keeper!';
          SoundFX.lock();
        }
        setScore(pts);
        drawPitch();
        setTimeout(() => {
          ballX = 200;
          ballY = 250;
          drawPitch();
        }, 700);
      };
    }

    return () => {
      cancelAnimationFrame(rafId);
      if (intervalId) clearInterval(intervalId);
    };
  }, [activeGame]);

  // Keyboard support for Snake / Breaker / Pong / Defender
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (activeGame === 'snake') {
        if (e.key === 'ArrowUp') setSnakeDir({ x: 0, y: -1 });
        if (e.key === 'ArrowDown') setSnakeDir({ x: 0, y: 1 });
        if (e.key === 'ArrowLeft') setSnakeDir({ x: -1, y: 0 });
        if (e.key === 'ArrowRight') setSnakeDir({ x: 1, y: 0 });
      } else if (activeGame === 'breaker' || activeGame === 'pong') {
        if (e.key === 'ArrowLeft') paddleXRef.current = Math.max(0, paddleXRef.current - 24);
        if (e.key === 'ArrowRight') paddleXRef.current = Math.min(320, paddleXRef.current + 24);
      } else if (activeGame === 'defender') {
        if (e.key === 'ArrowLeft') defenderXRef.current = Math.max(20, defenderXRef.current - 20);
        if (e.key === 'ArrowRight') defenderXRef.current = Math.min(380, defenderXRef.current + 20);
        if (e.key === ' ') bulletsRef.current.push({ x: defenderXRef.current, y: 260 });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeGame]);

  // 2048 State
  const [grid2048, setGrid2048] = useState<number[]>([2, 0, 2, 0, 0, 4, 0, 0, 0, 0, 0, 0, 0, 0, 2, 0]);
  const slide2048 = (dir: 'up' | 'down' | 'left' | 'right') => {
    SoundFX.click();
    const g = [...grid2048];
    const compress = (line: number[]) => {
      const f = line.filter((n) => n !== 0);
      for (let i = 0; i < f.length - 1; i++) {
        if (f[i] === f[i + 1]) {
          f[i] *= 2;
          setScore((s) => s + f[i]);
          f.splice(i + 1, 1);
        }
      }
      while (f.length < 4) f.push(0);
      return f;
    };
    for (let i = 0; i < 4; i++) {
      if (dir === 'left' || dir === 'right') {
        let row = g.slice(i * 4, i * 4 + 4);
        if (dir === 'right') row.reverse();
        row = compress(row);
        if (dir === 'right') row.reverse();
        for (let c = 0; c < 4; c++) g[i * 4 + c] = row[c];
      } else {
        let col = [g[i], g[i + 4], g[i + 8], g[i + 12]];
        if (dir === 'down') col.reverse();
        col = compress(col);
        if (dir === 'down') col.reverse();
        for (let r = 0; r < 4; r++) g[i + r * 4] = col[r];
      }
    }
    const empties = g.map((v, idx) => (v === 0 ? idx : -1)).filter((v) => v >= 0);
    if (empties.length > 0) {
      g[empties[Math.floor(Math.random() * empties.length)]] = Math.random() > 0.2 ? 2 : 4;
    }
    setGrid2048(g);
  };

  // Memory Matrix State
  const [memSeq, setMemSeq] = useState<number[]>([2, 5, 7]);
  const [memInput, setMemInput] = useState<number[]>([]);
  const [memFlash, setMemFlash] = useState<number | null>(null);
  const playMemDemo = () => {
    setMemInput([]);
    memSeq.forEach((cell, idx) => {
      setTimeout(() => {
        setMemFlash(cell);
        SoundFX.click();
        setTimeout(() => setMemFlash(null), 320);
      }, idx * 500);
    });
  };

  // Speed Typing Arena
  const typingWords = ['obsidian', 'shashemene', 'discipline', 'algorithm', 'alhamdulillah', 'persistence', 'sovereign'];
  const [targetWord, setTargetWord] = useState(typingWords[0]);
  const [typedWord, setTypedWord] = useState('');

  // Tic-Tac-Toe
  const [ttt, setTtt] = useState<Array<string | null>>(Array(9).fill(null));
  const playTtt = (idx: number) => {
    if (ttt[idx]) return;
    SoundFX.click();
    const next = [...ttt];
    next[idx] = 'X';
    const empty = next.map((v, i) => (v === null ? i : -1)).filter((i) => i >= 0);
    if (empty.length > 0) {
      next[empty[Math.floor(Math.random() * empty.length)]] = 'O';
    }
    setTtt(next);
  };

  const isCanvasGame = ['penalty', 'snake', 'breaker', 'jet', 'defender', 'pong'].includes(activeGame);

  return (
    <div className="space-y-4">
      {/* Trophy Room Strip */}
      <div className="glass-panel rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Trophy className="w-5 h-5 text-[#F5B041]" />
          <div>
            <div className="text-sm font-bold text-white">Arcade Trophy Room</div>
            <div className="text-xs text-slate-400">
              {vault?.trophyIds.length || 0} / 10 Master Trophies Unlocked · Current Score: <span className="font-mono text-[#00F0FF]">{score}</span>
            </div>
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {GAME_CATALOG.map((g) => {
            const unlocked = vault?.trophyIds.includes(`${g.id}_master`);
            return (
              <button
                key={g.id}
                type="button"
                onClick={() => { SoundFX.click(); setActiveGame(g.id); }}
                className={`min-h-[38px] px-3 rounded-xl text-xs font-semibold cursor-pointer transition ${
                  activeGame === g.id
                    ? 'bg-[#00F0FF] text-slate-950'
                    : unlocked
                    ? 'bg-[#F5B041]/20 text-[#F5B041] border border-[#F5B041]/40'
                    : 'bg-white/5 text-slate-300 hover:bg-white/10'
                }`}
              >
                {g.name}
              </button>
            );
          })}
        </div>
      </div>

      {/* Game Stage */}
      <div className="glass-panel rounded-2xl p-5 flex flex-col items-center gap-4">
        <div className="text-center">
          <h3 className="font-display font-bold text-white">{GAME_CATALOG.find((g) => g.id === activeGame)?.name}</h3>
          <p className="text-xs text-slate-400">{GAME_CATALOG.find((g) => g.id === activeGame)?.desc}</p>
        </div>

        {isCanvasGame && (
          <>
            <canvas
              ref={canvasRef}
              width={400}
              height={300}
              onPointerMove={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                const x = ((e.clientX - rect.left) / rect.width) * 400;
                paddleXRef.current = Math.max(0, Math.min(320, x - 40));
                defenderXRef.current = Math.max(20, Math.min(380, x));
              }}
              onPointerDown={() => {
                jetThrustRef.current = true;
                if (activeGame === 'defender') bulletsRef.current.push({ x: defenderXRef.current, y: 260 });
              }}
              onPointerUp={() => { jetThrustRef.current = false; }}
              className="w-full max-w-[420px] rounded-2xl border border-white/15 bg-[#06080F] touch-none cursor-crosshair"
            />
            {activeGame === 'penalty' && (
              <div className="flex gap-2">
                {(['left', 'center', 'right'] as const).map((dir) => (
                  <button
                    key={dir}
                    type="button"
                    onClick={() => penaltyKickRef.current?.(dir)}
                    className="min-h-[44px] px-5 rounded-xl bg-[#00F0FF] text-slate-950 font-bold text-xs capitalize cursor-pointer"
                  >
                    Shoot {dir}
                  </button>
                ))}
              </div>
            )}
            {activeGame === 'snake' && (
              <div className="grid grid-cols-3 gap-2 w-40">
                <div />
                <button type="button" onClick={() => setSnakeDir({ x: 0, y: -1 })} className="min-h-[44px] rounded-xl bg-white/10 text-white font-bold cursor-pointer">↑</button>
                <div />
                <button type="button" onClick={() => setSnakeDir({ x: -1, y: 0 })} className="min-h-[44px] rounded-xl bg-white/10 text-white font-bold cursor-pointer">←</button>
                <button type="button" onClick={() => setSnakeDir({ x: 0, y: 1 })} className="min-h-[44px] rounded-xl bg-white/10 text-white font-bold cursor-pointer">↓</button>
                <button type="button" onClick={() => setSnakeDir({ x: 1, y: 0 })} className="min-h-[44px] rounded-xl bg-white/10 text-white font-bold cursor-pointer">→</button>
              </div>
            )}
          </>
        )}

        {activeGame === '2048' && (
          <div className="space-y-3">
            <div className="grid grid-cols-4 gap-2 bg-black/50 p-3 rounded-2xl border border-white/10">
              {grid2048.map((val, idx) => (
                <div
                  key={idx}
                  className={`w-16 h-16 rounded-xl flex items-center justify-center font-mono font-bold text-lg ${
                    val === 0 ? 'bg-white/5 text-transparent' : val >= 64 ? 'bg-[#F5B041] text-slate-950' : 'bg-[#00F0FF]/25 text-white'
                  }`}
                >
                  {val}
                </div>
              ))}
            </div>
            <div className="grid grid-cols-4 gap-2">
              {(['left', 'up', 'down', 'right'] as const).map((d) => (
                <button key={d} type="button" onClick={() => slide2048(d)} className="min-h-[44px] rounded-xl bg-white/10 text-xs font-bold capitalize cursor-pointer">
                  {d}
                </button>
              ))}
            </div>
          </div>
        )}

        {activeGame === 'memory' && (
          <div className="space-y-3 text-center">
            <button type="button" onClick={playMemDemo} className="min-h-[44px] px-5 rounded-xl bg-[#F5B041] text-slate-950 font-bold text-xs cursor-pointer">
              Play Pattern ({memSeq.length} steps)
            </button>
            <div className="grid grid-cols-3 gap-2.5 w-60 mx-auto">
              {Array.from({ length: 9 }, (_, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => {
                    SoundFX.click();
                    const nextIn = [...memInput, i];
                    setMemInput(nextIn);
                    const idx = nextIn.length - 1;
                    if (nextIn[idx] !== memSeq[idx]) {
                      setMemInput([]);
                      setScore(0);
                    } else if (nextIn.length === memSeq.length) {
                      const nextScore = memSeq.length;
                      setScore(nextScore);
                      awardTrophy('memory', nextScore);
                      setMemSeq((s) => [...s, Math.floor(Math.random() * 9)]);
                      setMemInput([]);
                    }
                  }}
                  className={`h-16 rounded-xl border border-white/15 font-mono font-bold cursor-pointer transition ${
                    memFlash === i ? 'bg-[#00F0FF] text-slate-950 scale-105' : 'bg-white/5 hover:bg-white/15 text-white'
                  }`}
                >
                  {i + 1}
                </button>
              ))}
            </div>
          </div>
        )}

        {activeGame === 'typing' && (
          <div className="w-full max-w-md space-y-3 text-center">
            <div className="text-2xl font-mono font-bold text-[#00F0FF] tracking-wider">{targetWord}</div>
            <input
              type="text"
              value={typedWord}
              onChange={(e) => {
                const v = e.target.value;
                setTypedWord(v);
                if (v.trim() === targetWord) {
                  SoundFX.chime();
                  setScore((s) => {
                    const ns = s + 1;
                    awardTrophy('typing', ns);
                    return ns;
                  });
                  setTypedWord('');
                  setTargetWord(typingWords[Math.floor(Math.random() * typingWords.length)]);
                }
              }}
              placeholder="Type the word above fast..."
              className="w-full min-h-[44px] px-4 rounded-xl bg-black/50 border border-white/15 text-center font-mono text-white"
            />
          </div>
        )}

        {activeGame === 'strategy' && (
          <div className="space-y-3 text-center">
            <div className="grid grid-cols-3 gap-2 w-56 mx-auto">
              {ttt.map((cell, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => playTtt(i)}
                  className="h-16 rounded-xl bg-white/5 border border-white/15 font-display text-2xl font-bold text-white cursor-pointer hover:bg-white/10"
                >
                  <span className={cell === 'X' ? 'text-[#00F0FF]' : 'text-[#F5B041]'}>{cell}</span>
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setTtt(Array(9).fill(null))}
              className="min-h-[40px] px-4 rounded-xl bg-white/10 text-xs font-semibold text-white cursor-pointer"
            >
              Reset Board
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
