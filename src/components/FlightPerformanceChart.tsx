import { useEffect, useRef } from 'react';
import {
  ENGINE_SETTINGS,
  getCurveMultiplierAt,
  type EngineId,
  type EngineSnapshot,
} from '../lib/flightEngines';

interface FlightPerformanceChartProps {
  engine: EngineId;
  snapshot: EngineSnapshot;
}

function clamp(v: number, a: number, b: number): number {
  return Math.min(b, Math.max(a, v));
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function FlightPerformanceChart({ engine, snapshot }: FlightPerformanceChartProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const setting = ENGINE_SETTINGS[engine];
  const isLastCompleted = snapshot.phase === 'WAITING' && snapshot.history.length > 0;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const box = canvas.getBoundingClientRect();
    const w = Math.max(box.width, 240);
    const h = Math.max(box.height, 210);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const targetW = Math.round(w * dpr);
    const targetH = Math.round(h * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const rgb = setting.rgb;
    const colorAt = (alpha: number) => `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${alpha})`;

    const pad = { l: 56, r: 24, t: 24, b: 30 };
    const pw = w - pad.l - pad.r;
    const ph = h - pad.t - pad.b;

    const show = isLastCompleted ? snapshot.history[0] : snapshot.r;
    const duration = Math.max(0.15, show.flightMs / 1000);
    const elapsed =
      snapshot.phase === 'FLYING'
        ? Math.max(0, (snapshot.now - snapshot.r.flightStart) / 1000)
        : duration;
    const progress = Math.max(0.03, Math.min(duration, elapsed));
    const maxScale = Math.max(5, Math.ceil(show.target + 1));

    const yFor = (m: number) => pad.t + ph * (1 - (Math.max(1, m) - 1) / (maxScale - 1));
    const timeMax = Math.max(12, duration);
    const xFor = (t: number) => pad.l + (t / timeMax) * pw;
    const baseline = pad.t + ph;

    ctx.font = '12px Manrope, system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 1;

    for (let i = 0; i <= 4; i++) {
      const m = 1 + ((maxScale - 1) * i) / 4;
      const y = yFor(m);
      ctx.beginPath();
      ctx.moveTo(pad.l, y);
      ctx.lineTo(w - pad.r, y);
      ctx.strokeStyle = 'rgba(180,174,201,0.13)';
      ctx.setLineDash([4, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#aaa6c2';
      ctx.textAlign = 'left';
      ctx.fillText(`${m.toFixed(1)}×`, 6, y);
    }

    for (let i = 0; i <= 5; i++) {
      const t = (timeMax * i) / 5;
      const x = pad.l + (pw * i) / 5;
      ctx.strokeStyle = 'rgba(255,255,255,0.22)';
      ctx.beginPath();
      ctx.moveTo(x, baseline);
      ctx.lineTo(x, baseline + 4);
      ctx.stroke();
      ctx.fillStyle = '#9695ad';
      ctx.textAlign = 'center';
      ctx.fillText(`${Math.round(t)}s`, x, baseline + 18);
    }
    ctx.textAlign = 'left';

    const samples = 96;
    const pts: Array<[number, number]> = [];
    for (let i = 0; i <= samples; i++) {
      const t = (progress * i) / samples;
      const val = getCurveMultiplierAt(engine, show, t, duration);
      pts.push([xFor(t), yFor(val)]);
    }

    const grad = ctx.createLinearGradient(0, pad.t, 0, baseline);
    grad.addColorStop(0, colorAt(0.42));
    grad.addColorStop(0.8, colorAt(0.11));
    grad.addColorStop(1, colorAt(0.015));

    ctx.beginPath();
    ctx.moveTo(pts[0][0], baseline);
    ctx.lineTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) {
      ctx.lineTo(pts[i][0], pts[i][1]);
    }
    ctx.lineTo(pts[pts.length - 1][0], baseline);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    const drawPath = () => {
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) {
        ctx.lineTo(pts[i][0], pts[i][1]);
      }
    };

    ctx.shadowColor = colorAt(0.88);
    ctx.shadowBlur = 16;
    drawPath();
    ctx.strokeStyle = colorAt(0.6);
    ctx.lineWidth = 4.5;
    ctx.stroke();

    ctx.shadowBlur = 0;
    drawPath();
    ctx.strokeStyle = colorAt(1);
    ctx.lineWidth = 2.5;
    ctx.stroke();

    const last = pts[pts.length - 1];
    ctx.beginPath();
    ctx.arc(last[0], last[1], 5, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.shadowColor = colorAt(1);
    ctx.shadowBlur = 14;
    ctx.fill();
    ctx.shadowBlur = 0;

    const currentMult = getCurveMultiplierAt(engine, show, progress, duration);
    const label = `${currentMult.toFixed(2)}×`;
    ctx.font = '700 13px Outfit, system-ui, sans-serif';
    const tw = ctx.measureText(label).width;
    const lx = clamp(last[0] - tw / 2 - 12, pad.l, w - pad.r - tw - 24);
    const ly = clamp(last[1] - 42, pad.t - 2, baseline - 34);
    ctx.fillStyle = '#2d1527';
    ctx.strokeStyle = colorAt(0.95);
    ctx.lineWidth = 1;
    roundRect(ctx, lx, ly, tw + 24, 28, 8);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#fff4f8';
    ctx.fillText(label, lx + 12, ly + 15);
  }, [engine, isLastCompleted, setting.rgb, snapshot]);

  return (
    <section
      className="rounded-2xl border border-white/14 bg-gradient-to-br from-[#231424]/90 via-[#141526]/95 to-[#110f23]/95 p-4 sm:p-5 flex flex-col min-h-[260px]"
      aria-label="Flight performance chart"
    >
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-bold tracking-tight text-white">
            Flight Performance
          </h2>
          <p className="text-xs font-medium text-[#aca9c5] mt-0.5 tracking-wide">
            {setting.label} · {isLastCompleted ? 'Last completed round' : 'Live round'}
          </p>
        </div>
        <span className="text-xs font-mono tabular-nums text-[#aca9c5] whitespace-nowrap shrink-0">
          Round #{String(snapshot.r.index + 1).padStart(4, '0')}
        </span>
      </div>

      <div className="relative flex-1 min-h-[195px] mt-2">
        <canvas
          ref={canvasRef}
          data-testid="flight-canvas"
          role="img"
          aria-label={`${setting.name} local flight multiplier curve`}
          className="w-full h-full block"
        />
      </div>
    </section>
  );
}
