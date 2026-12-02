// Schlanke SVG-Diagramme (ohne externe Bibliothek, offline-fähig).
import React, { useState } from 'react';

export interface Series { name: string; color: string; values: (number | null | undefined)[]; dashed?: boolean; band?: ([number, number] | null)[]; width?: number }

export function LineChart({ labels, series, height = 170, yMin = 0, yMax, zones, unit = '', markers }: {
  labels: string[]; series: Series[]; height?: number; yMin?: number; yMax?: number; unit?: string;
  zones?: { from: number; to: number; color: string }[]; markers?: { i: number; label: string }[];
}) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 340, H = height, pl = 30, pr = 8, pt = 10, pb = 22;
  const all = series.flatMap(s => [...s.values, ...(s.band || []).flatMap(b => (b ? b : []))]).filter((v): v is number => typeof v === 'number' && !Number.isNaN(v));
  const max = yMax ?? Math.max(10, ...all) * 1.08; const min = yMin;
  const n = Math.max(1, labels.length - 1);
  const x = (i: number) => pl + (i / n) * (W - pl - pr);
  const y = (v: number) => pt + (1 - (v - min) / (max - min || 1)) * (H - pt - pb);
  const path = (vals: (number | null | undefined)[]) => {
    let d = ''; let pen = false;
    vals.forEach((v, i) => { if (typeof v !== 'number' || Number.isNaN(v)) { pen = false; return; } d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`; pen = true; });
    return d;
  };
  const ticks = [min, min + (max - min) / 2, max].map(v => Math.round(v));
  const step = Math.ceil(labels.length / 6);
  return (
    <div className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={series.map(s => s.name).join(', ')}
        onMouseLeave={() => setHover(null)}
        onPointerMove={e => { const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect(); const px = ((e.clientX - r.left) / r.width) * W; setHover(Math.max(0, Math.min(labels.length - 1, Math.round(((px - pl) / (W - pl - pr)) * n)))); }}>
        {zones?.map((z, i) => <rect key={i} x={pl} width={W - pl - pr} y={y(Math.min(max, z.to))} height={Math.max(0, y(z.from) - y(Math.min(max, z.to)))} fill={z.color} opacity={0.07} />)}
        {ticks.map((t, i) => <g key={i}><line x1={pl} x2={W - pr} y1={y(t)} y2={y(t)} className="grid" /><text x={pl - 4} y={y(t) + 3} textAnchor="end" className="axis">{t}</text></g>)}
        {labels.map((l, i) => (i % step === 0 || i === labels.length - 1) && <text key={i} x={x(i)} y={H - 6} textAnchor="middle" className="axis">{l}</text>)}
        {series.map((s, si) => s.band && (
          <path key={'b' + si} fill={s.color} opacity={0.12} d={(() => {
            const pts = s.band!.map((b, i) => (b ? [i, b] as const : null)).filter(Boolean) as (readonly [number, [number, number]])[];
            if (pts.length < 2) return '';
            return 'M' + pts.map(([i, b]) => `${x(i)},${y(Math.min(max, b[1]))}`).join('L') + 'L' + [...pts].reverse().map(([i, b]) => `${x(i)},${y(Math.max(min, b[0]))}`).join('L') + 'Z';
          })()} />
        ))}
        {series.map((s, si) => <path key={si} d={path(s.values)} fill="none" stroke={s.color} strokeWidth={s.width ?? 2.2} strokeDasharray={s.dashed ? '5 4' : undefined} strokeLinejoin="round" strokeLinecap="round" />)}
        {series.map((s, si) => s.values.map((v, i) => typeof v === 'number' && (s.values.length < 20 || hover === i) && <circle key={si + '-' + i} cx={x(i)} cy={y(v)} r={hover === i ? 3.5 : 2.2} fill={s.color} />))}
        {markers?.map((m, i) => <g key={'m' + i}><line x1={x(m.i)} x2={x(m.i)} y1={pt} y2={H - pb} stroke="var(--red)" strokeDasharray="2 3" /><text x={x(m.i)} y={pt + 8} textAnchor="middle" className="axis" fill="var(--red)">{m.label}</text></g>)}
        {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={pt} y2={H - pb} stroke="var(--muted)" strokeWidth={0.6} />}
      </svg>
      <div className="legend">
        {hover !== null ? <span className="muted">{labels[hover]}: </span> : null}
        {series.map(s => <span key={s.name}><i style={{ background: s.color }} className={s.dashed ? 'dash' : ''} />{s.name}{hover !== null && typeof s.values[hover] === 'number' ? ` ${Math.round(s.values[hover] as number * 10) / 10}${unit}` : ''}</span>)}
      </div>
    </div>
  );
}

export function BarChart({ labels, values, colors, height = 150, refLine, refLabel, unit = '', compare }: {
  labels: string[]; values: number[]; colors?: string[]; height?: number; refLine?: number; refLabel?: string; unit?: string; compare?: number[];
}) {
  const W = 340, H = height, pl = 30, pr = 6, pt = 10, pb = 22;
  const max = Math.max(1, refLine || 0, ...values, ...(compare || [])) * 1.1;
  const bw = (W - pl - pr) / Math.max(1, values.length);
  const y = (v: number) => pt + (1 - v / max) * (H - pt - pb);
  const step = Math.ceil(labels.length / 8);
  return (
    <div className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Balkendiagramm">
        {[0, max / 2, max].map((t, i) => <g key={i}><line x1={pl} x2={W - pr} y1={y(t)} y2={y(t)} className="grid" /><text x={pl - 4} y={y(t) + 3} textAnchor="end" className="axis">{Math.round(t)}</text></g>)}
        {values.map((v, i) => (
          <g key={i}>
            {compare && <rect x={pl + i * bw + bw * 0.12} y={y(compare[i] || 0)} width={bw * 0.76} height={Math.max(0, H - pb - y(compare[i] || 0))} rx={3} fill="none" stroke="var(--muted)" strokeDasharray="3 2" />}
            <rect x={pl + i * bw + bw * 0.18} y={y(v)} width={bw * 0.64} height={Math.max(0, H - pb - y(v))} rx={3} fill={colors?.[i] || 'var(--accent)'}><title>{`${labels[i]}: ${Math.round(v * 10) / 10}${unit}`}</title></rect>
            {(i % step === 0) && <text x={pl + i * bw + bw / 2} y={H - 6} textAnchor="middle" className="axis">{labels[i]}</text>}
          </g>
        ))}
        {refLine !== undefined && <g><line x1={pl} x2={W - pr} y1={y(refLine)} y2={y(refLine)} stroke="var(--orange)" strokeDasharray="4 3" /><text x={W - pr} y={y(refLine) - 3} textAnchor="end" className="axis" fill="var(--orange)">{refLabel}</text></g>}
      </svg>
    </div>
  );
}

export function HBars({ items, unit = '', signed }: { items: { label: string; value: number; color?: string; note?: string }[]; unit?: string; signed?: boolean }) {
  const max = Math.max(0.1, ...items.map(i => Math.abs(i.value)));
  return (
    <div className="hbars">
      {items.map(it => (
        <div key={it.label} className="hbar">
          <div className="hbar-l"><span>{it.label}</span><b>{signed && it.value > 0 ? '+' : ''}{Math.round(it.value * 10) / 10}{unit}</b></div>
          <div className="bar"><i style={{ width: `${(Math.abs(it.value) / max) * 100}%`, background: it.color || (signed ? (it.value > 0 ? 'var(--orange)' : 'var(--green)') : 'var(--accent)') }} /></div>
          {it.note && <div className="muted tiny">{it.note}</div>}
        </div>
      ))}
    </div>
  );
}

export function Scatter({ points, xLabel, yLabel, height = 160 }: { points: { x: number; y: number }[]; xLabel: string; yLabel: string; height?: number }) {
  const W = 340, H = height, pl = 30, pr = 8, pt = 10, pb = 26;
  if (!points.length) return null;
  const xs = points.map(p => p.x), ys = points.map(p => p.y);
  const x0 = Math.min(...xs), x1 = Math.max(...xs) || 1, y1 = Math.max(10, ...ys);
  const x = (v: number) => pl + ((v - x0) / ((x1 - x0) || 1)) * (W - pl - pr);
  const y = (v: number) => pt + (1 - v / y1) * (H - pt - pb);
  return (
    <div className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${yLabel} nach ${xLabel}`}>
        {[0, y1 / 2, y1].map((t, i) => <g key={i}><line x1={pl} x2={W - pr} y1={y(t)} y2={y(t)} className="grid" /><text x={pl - 4} y={y(t) + 3} textAnchor="end" className="axis">{Math.round(t)}</text></g>)}
        {points.map((p, i) => <circle key={i} cx={x(p.x)} cy={y(p.y)} r={3.5} fill="var(--accent)" opacity={0.7} />)}
        <text x={pl} y={H - 6} className="axis">{Math.round(x0 * 10) / 10}</text>
        <text x={W - pr} y={H - 6} textAnchor="end" className="axis">{Math.round(x1 * 10) / 10}</text>
        <text x={(W + pl) / 2} y={H - 6} textAnchor="middle" className="axis">{xLabel}</text>
      </svg>
      <div className="legend"><span className="muted">y: {yLabel}</span></div>
    </div>
  );
}
