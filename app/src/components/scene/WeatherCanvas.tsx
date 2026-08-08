/**
 * 天气粒子层（spec.md R7.8.5）：rain 雨丝 / snow 雪 / fog 雾漂移 / storm 暴雨。
 * Canvas 实现，性能友好（粒子数随面积缩放、dpr 上限 1.5），reducedMotion 或设置关闭时不渲染。
 */
import { memo, useEffect, useRef } from 'react';
import type { WeatherKind } from './weather';

interface Particle {
  x: number;
  y: number;
  v: number; // 下落/漂移速度
  drift: number; // 横向漂移
  size: number;
  phase: number;
}

function WeatherCanvasInner({ weather }: { weather: WeatherKind }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let raf = 0;
    let running = true;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    let w = 0;
    let h = 0;
    let particles: Particle[] = [];
    let fogBlobs: { x: number; y: number; r: number; v: number; op: number }[] = [];

    const targetCount = () => {
      const area = (window.innerWidth * window.innerHeight) / (1280 * 720);
      if (weather === 'storm') return Math.round(200 * area);
      if (weather === 'rain') return Math.round(130 * area);
      if (weather === 'snow') return Math.round(100 * area);
      return 0;
    };

    const spawn = (randomY: boolean): Particle => ({
      x: Math.random() * w,
      y: randomY ? Math.random() * h : -20,
      v:
        weather === 'storm'
          ? 16 + Math.random() * 10
          : weather === 'rain'
            ? 11 + Math.random() * 7
            : 0.6 + Math.random() * 1.2,
      drift:
        weather === 'snow'
          ? (Math.random() - 0.5) * 0.8
          : weather === 'storm'
            ? 2.2 + Math.random() * 1.4
            : 1.1 + Math.random() * 0.8,
      size:
        weather === 'snow'
          ? 1.4 + Math.random() * 2.4
          : 0.8 + Math.random() * 0.8,
      phase: Math.random() * Math.PI * 2,
    });

    const resize = () => {
      w = window.innerWidth;
      h = window.innerHeight;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (weather === 'fog') {
        fogBlobs = Array.from({ length: 6 }, (_, i) => ({
          x: Math.random() * w,
          y: h * (0.25 + Math.random() * 0.6),
          r: 220 + Math.random() * 300,
          v: (0.14 + Math.random() * 0.22) * (i % 2 === 0 ? 1 : -1),
          op: 0.05 + Math.random() * 0.05,
        }));
      } else {
        const n = targetCount();
        particles = Array.from({ length: n }, () => spawn(true));
      }
    };

    const tick = () => {
      if (!running) return;
      ctx.clearRect(0, 0, w, h);

      if (weather === 'fog') {
        for (const b of fogBlobs) {
          b.x += b.v;
          if (b.x - b.r > w) b.x = -b.r;
          if (b.x + b.r < 0) b.x = w + b.r;
          const g = ctx.createRadialGradient(b.x, b.y, 0, b.x, b.y, b.r);
          g.addColorStop(0, `rgba(168,180,196,${b.op})`);
          g.addColorStop(1, 'rgba(168,180,196,0)');
          ctx.fillStyle = g;
          ctx.fillRect(b.x - b.r, b.y - b.r, b.r * 2, b.r * 2);
        }
      } else if (weather === 'snow') {
        ctx.fillStyle = 'rgba(226,232,240,0.75)';
        const t = performance.now() / 1000;
        for (const p of particles) {
          p.y += p.v;
          p.x += p.drift + Math.sin(t + p.phase) * 0.5;
          if (p.y > h + 10) Object.assign(p, spawn(false));
          if (p.x > w + 10) p.x = -10;
          if (p.x < -10) p.x = w + 10;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
          ctx.fill();
        }
      } else {
        // rain / storm：雨丝
        ctx.strokeStyle = weather === 'storm' ? 'rgba(168,188,210,0.4)' : 'rgba(158,178,200,0.32)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (const p of particles) {
          p.y += p.v;
          p.x += p.drift;
          if (p.y > h + 20) Object.assign(p, spawn(false));
          if (p.x > w + 20) p.x = -20;
          const len = p.v * 1.6;
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(p.x - p.drift * 1.6, p.y - len);
        }
        ctx.stroke();
      }
      raf = requestAnimationFrame(tick);
    };

    resize();
    window.addEventListener('resize', resize);
    raf = requestAnimationFrame(tick);
    return () => {
      running = false;
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
    };
  }, [weather]);

  return (
    <canvas
      ref={canvasRef}
      style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }}
      aria-hidden
    />
  );
}

const WeatherCanvas = memo(WeatherCanvasInner);
export default WeatherCanvas;
