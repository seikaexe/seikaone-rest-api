import { useRef, useState, type PointerEvent } from 'react';

interface Point { hour: string; requests: number; errors: number }

// Grafik SVG tanpa dependensi: area untuk request, garis untuk error.
// Sentuh atau arahkan kursor ke grafik untuk melihat data tepat di jam itu.
export function TrafficChart({ data, tz = 'UTC' }: { data: Point[]; tz?: string }) {
  const W = 320, H = 150, L = 28, R = 6, T = 8, B = 20;
  const wrap = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState<number | null>(null);
  const max = Math.max(4, ...data.map((d) => d.requests));
  const top = Math.ceil(max / 4) * 4;
  const x = (i: number) => L + (i * (W - L - R)) / Math.max(1, data.length - 1);
  const y = (v: number) => T + (1 - v / top) * (H - T - B);
  const line = (key: 'requests' | 'errors') => data.map((d, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(d[key]).toFixed(1)}`).join(' ');
  const area = `${line('requests')} L${x(data.length - 1).toFixed(1)},${y(0)} L${x(0)},${y(0)} Z`;
  const total = data.reduce((s, d) => s + d.requests, 0);

  const pick = (e: PointerEvent) => {
    const rect = wrap.current?.getBoundingClientRect();
    if (!rect || !rect.width || data.length === 0) return;
    const vx = ((e.clientX - rect.left) / rect.width) * W; // koordinat dalam viewBox
    const i = Math.round(((vx - L) / (W - L - R)) * Math.max(1, data.length - 1));
    setActive(Math.min(data.length - 1, Math.max(0, i)));
  };
  const leave = (e: PointerEvent) => { if (e.pointerType === 'mouse') setActive(null); }; // di layar sentuh, data tetap tampil setelah jari diangkat

  const d = active == null ? null : data[active];
  const leftPct = active == null ? 0 : (x(active) / W) * 100;
  const tipSide = leftPct > 62 ? 'is-left' : leftPct < 38 ? 'is-right' : 'is-mid';

  return (
    <div className="chart-wrap" ref={wrap} onPointerMove={pick} onPointerDown={pick} onPointerLeave={leave}>
      <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Grafik request 24 jam terakhir, total ${total}`} preserveAspectRatio="none">
        {[0, 1, 2, 3, 4].map((i) => {
          const v = (top / 4) * i;
          return (
            <g key={i}>
              <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} className="chart-grid" />
              <text x={L - 4} y={y(v) + 3} textAnchor="end" className="chart-tick">{Math.round(v)}</text>
            </g>
          );
        })}
        {data.map((p, i) => (i % 4 === 0 ? <text key={p.hour} x={x(i)} y={H - 6} textAnchor="middle" className="chart-tick">{p.hour}</text> : null))}
        <path d={area} className="chart-area" />
        <path d={line('requests')} className="chart-line" fill="none" />
        <path d={line('errors')} className="chart-err" fill="none" />
      </svg>
      {d && active != null && (
        <>
          <span className="chart-guide" style={{ left: `${leftPct}%` }} />
          <span className="chart-dot" style={{ left: `${leftPct}%`, top: `${(y(d.requests) / H) * 100}%` }} />
          {d.errors > 0 && <span className="chart-dot is-err" style={{ left: `${leftPct}%`, top: `${(y(d.errors) / H) * 100}%` }} />}
          <div className={`chart-tip ${tipSide}`} style={{ left: `${leftPct}%` }} role="status">
            <strong>{d.hour} {tz}</strong>
            <span><i className="dot dot-req" /> Request <b>{d.requests.toLocaleString('id-ID')}</b></span>
            <span><i className="dot dot-err" /> Error <b>{d.errors.toLocaleString('id-ID')}</b></span>
          </div>
        </>
      )}
    </div>
  );
}
