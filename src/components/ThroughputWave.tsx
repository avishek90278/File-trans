import { useEffect, useRef } from 'react';
import { Activity, ShieldCheck } from 'lucide-react';
import { formatBytes } from '../utils/format.ts';

interface ThroughputWaveProps {
  speedHistory: number[];
  activeSpeed: number;
  peakSpeed: number;
  e2eeEnabled: boolean;
  compressionEnabled: boolean;
  transportLabel: string;
}

export function ThroughputWave({
  speedHistory,
  activeSpeed,
  peakSpeed,
  e2eeEnabled,
  compressionEnabled,
  transportLabel,
}: ThroughputWaveProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = canvas.clientWidth || 280;
    const height = canvas.clientHeight || 86;
    if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const isLight = document.documentElement.getAttribute('data-theme') === 'light';
    const accent = isLight ? '#0284c7' : '#38bdf8';
    const accentSoft = isLight ? 'rgba(2, 132, 199, 0.2)' : 'rgba(56, 189, 248, 0.26)';
    const gridColor = isLight ? 'rgba(15, 23, 42, 0.08)' : 'rgba(255, 255, 255, 0.06)';

    // Subtle horizontal grid lines
    ctx.strokeStyle = gridColor;
    ctx.lineWidth = 1;
    for (let i = 1; i <= 3; i++) {
      const y = (height / 4) * i;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }

    const maxVal = Math.max(1024 * 1024, ...speedHistory) * 1.15;
    const padTop = 10;
    const padBottom = 10;
    const padRight = 8;
    const usableH = height - padTop - padBottom;
    const usableW = Math.max(1, width - padRight);
    const stepX = usableW / Math.max(1, speedHistory.length - 1);

    const pts = speedHistory.map((v, idx) => ({
      x: idx * stepX,
      y: height - padBottom - Math.min(1, v / maxVal) * usableH,
    }));

    if (pts.length >= 2) {
      // Smooth cubic curve fill
      ctx.beginPath();
      ctx.moveTo(pts[0].x, height);
      ctx.lineTo(pts[0].x, pts[0].y);
      for (let i = 0; i < pts.length - 1; i++) {
        const cx = (pts[i].x + pts[i + 1].x) / 2;
        ctx.bezierCurveTo(cx, pts[i].y, cx, pts[i + 1].y, pts[i + 1].x, pts[i + 1].y);
      }
      ctx.lineTo(pts[pts.length - 1].x, height);
      ctx.closePath();

      const grad = ctx.createLinearGradient(0, padTop, 0, height);
      grad.addColorStop(0, accentSoft);
      grad.addColorStop(1, 'rgba(56, 189, 248, 0)');
      ctx.fillStyle = grad;
      ctx.fill();

      // Stroke curve
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 0; i < pts.length - 1; i++) {
        const cx = (pts[i].x + pts[i + 1].x) / 2;
        ctx.bezierCurveTo(cx, pts[i].y, cx, pts[i + 1].y, pts[i + 1].x, pts[i + 1].y);
      }
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2;
      ctx.stroke();

      // Glowing live tip node
      const tip = pts[pts.length - 1];
      ctx.beginPath();
      ctx.arc(tip.x, tip.y, 4, 0, Math.PI * 2);
      ctx.fillStyle = accent;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(tip.x, tip.y, 8, 0, Math.PI * 2);
      ctx.fillStyle = accentSoft;
      ctx.fill();
    }
  }, [speedHistory]);

  return (
    <div className="telemetry-panel">
      <div className="telemetry-head">
        <div>
          <div className="telemetry-kicker">LIVE TELEMETRY</div>
          <div className="telemetry-speed tabular">
            {activeSpeed > 0 ? `${formatBytes(activeSpeed)}/s` : 'Standby'}
          </div>
        </div>
        <div className="telemetry-peak tabular">
          <Activity size={13} />
          <span>Peak {formatBytes(peakSpeed)}/s</span>
        </div>
      </div>

      <canvas ref={canvasRef} className="wave-canvas" aria-label="Real-time throughput graph" />

      <div className="telemetry-chips">
        <span className={`chip-mini ${e2eeEnabled ? 'active' : ''}`}>
          <ShieldCheck size={11} /> {e2eeEnabled ? 'AES-256-GCM' : 'DTLS Only'}
        </span>
        <span className={`chip-mini ${compressionEnabled ? 'active' : ''}`}>
          {compressionEnabled ? 'GZIP ON' : 'RAW'}
        </span>
        <span className="chip-mini mono">{transportLabel}</span>
      </div>
    </div>
  );
}
