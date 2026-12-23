interface RadialProgressProps {
  percent: number;
  size?: number;
  stroke?: number;
  tone?: 'primary' | 'success';
}

export function RadialProgress({
  percent,
  size = 52,
  stroke = 4.5,
  tone = 'primary',
}: RadialProgressProps) {
  const clamped = Math.max(0, Math.min(100, Math.round(percent)));
  const r = (size - stroke) / 2;
  const circ = 2 * Math.PI * r;
  const offset = circ - (clamped / 100) * circ;

  return (
    <div className={`radial-ring ${tone}`} style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <circle className="radial-track" cx={size / 2} cy={size / 2} r={r} strokeWidth={stroke} />
        <circle
          className="radial-arc"
          cx={size / 2}
          cy={size / 2}
          r={r}
          strokeWidth={stroke}
          strokeDasharray={circ}
          strokeDashoffset={offset}
        />
      </svg>
      <span className="radial-label tabular">{clamped}%</span>
    </div>
  );
}
