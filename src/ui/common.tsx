import React, { useEffect, useRef, useState } from 'react';

export const COLORS: Record<string, string> = { green: 'var(--green)', yellow: 'var(--yellow)', orange: 'var(--orange)', red: 'var(--red)', grey: 'var(--grey)' };

export function Card({ title, right, children, className = '', onClick }: { title?: React.ReactNode; right?: React.ReactNode; children?: React.ReactNode; className?: string; onClick?: () => void }) {
  return (
    <section className={`card ${className}`} onClick={onClick}>
      {(title || right) && <div className="card-h"><h3>{title}</h3>{right}</div>}
      {children}
    </section>
  );
}

export function Btn({ children, onClick, kind = 'primary', small, disabled, type = 'button', full }: { children: React.ReactNode; onClick?: () => void; kind?: 'primary' | 'ghost' | 'danger' | 'soft'; small?: boolean; disabled?: boolean; type?: 'button' | 'submit'; full?: boolean }) {
  return <button type={type} className={`btn ${kind} ${small ? 'small' : ''} ${full ? 'full' : ''}`} onClick={onClick} disabled={disabled}>{children}</button>;
}

export function Chips<T extends string | number>({ options, value, onChange, multi, labels }: { options: T[]; value: T | T[] | undefined; onChange: (v: any) => void; multi?: boolean; labels?: Record<string, string> }) {
  const sel = (o: T) => (multi ? (value as T[] | undefined)?.includes(o) : value === o);
  return (
    <div className="chips">
      {options.map(o => (
        <button type="button" key={String(o)} className={`chip ${sel(o) ? 'on' : ''}`} onClick={() => {
          if (multi) { const arr = (value as T[]) || []; onChange(arr.includes(o) ? arr.filter(x => x !== o) : [...arr, o]); }
          else onChange(value === o ? undefined : o);
        }}>{labels?.[String(o)] ?? String(o)}</button>
      ))}
    </div>
  );
}

const scaleColor = (v: number) => (v <= 2 ? 'var(--green)' : v <= 4 ? 'var(--yellow)' : v <= 6 ? 'var(--orange)' : 'var(--red)');
/** 0–10-Skala zum Antippen. */
export function Scale({ label, value, onChange, max = 10, invert, hint }: { label: string; value?: number; onChange: (v?: number) => void; max?: number; invert?: boolean; hint?: string }) {
  return (
    <div className="scale">
      <div className="scale-l"><span>{label}</span><b>{value ?? '–'}</b></div>
      <div className="scale-row">
        {Array.from({ length: max + 1 }, (_, i) => (
          <button type="button" key={i} aria-label={`${label} ${i}`} className={value === i ? 'on' : ''}
            style={value === i ? { background: scaleColor(invert ? max - i : i), color: '#111' } : undefined}
            onClick={() => onChange(value === i ? undefined : i)}>{i}</button>
        ))}
      </div>
      {hint && <div className="muted tiny">{hint}</div>}
    </div>
  );
}

export function Num({ label, value, onChange, unit, step = 1, min, max, placeholder }: { label: string; value?: number; onChange: (v?: number) => void; unit?: string; step?: number; min?: number; max?: number; placeholder?: string }) {
  return (
    <label className="field num">
      <span>{label}</span>
      <div className="num-row">
        <input inputMode="decimal" type="number" step={step} min={min} max={max} placeholder={placeholder} value={value ?? ''}
          onChange={e => onChange(e.target.value === '' ? undefined : Number(e.target.value.replace(',', '.')))} />
        {unit && <em>{unit}</em>}
      </div>
    </label>
  );
}

export function Text({ label, value, onChange, area, placeholder }: { label: string; value?: string; onChange: (v: string) => void; area?: boolean; placeholder?: string }) {
  return (
    <label className="field">
      <span>{label}</span>
      {area ? <textarea rows={3} value={value || ''} placeholder={placeholder} onChange={e => onChange(e.target.value)} />
        : <input value={value || ''} placeholder={placeholder} onChange={e => onChange(e.target.value)} />}
    </label>
  );
}

export function Select<T extends string>({ label, value, options, onChange, labels }: { label: string; value: T; options: T[]; onChange: (v: T) => void; labels?: Record<string, string> }) {
  return (
    <label className="field">
      <span>{label}</span>
      <select value={value} onChange={e => onChange(e.target.value as T)}>
        {options.map(o => <option key={o} value={o}>{labels?.[o] ?? o}</option>)}
      </select>
    </label>
  );
}

export function Toggle({ label, value, onChange, hint }: { label: string; value: boolean; onChange: (v: boolean) => void; hint?: string }) {
  return (
    <label className="toggle">
      <div><span>{label}</span>{hint && <div className="muted tiny">{hint}</div>}</div>
      <input type="checkbox" checked={value} onChange={e => onChange(e.target.checked)} />
      <i />
    </label>
  );
}

// Ein gemeinsamer Verlaufseintrag für alle offenen Blätter: Android-Zurück schließt das oberste Blatt.
const sheetStack: { close: () => void }[] = [];
let sheetPushed = false, skipPop = false;
function syncHistory() {
  if (sheetStack.length && !sheetPushed) { history.pushState({ sheet: true }, ''); sheetPushed = true; }
  else if (!sheetStack.length && sheetPushed) { sheetPushed = false; skipPop = true; history.back(); }
}
if (typeof window !== 'undefined') window.addEventListener('popstate', () => {
  if (skipPop) { skipPop = false; return; }
  if (!sheetPushed) return;
  sheetPushed = false; sheetStack[sheetStack.length - 1]?.close();
  setTimeout(syncHistory, 0);
});

/** Unteres Blatt. Android-Zurück schließt es. */
export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: React.ReactNode }) {
  const closeRef = useRef(onClose); closeRef.current = onClose;
  useEffect(() => {
    if (!open) return;
    const entry = { close: () => closeRef.current() };
    sheetStack.push(entry); setTimeout(syncHistory, 0);
    document.body.classList.add('noscroll');
    return () => { const i = sheetStack.indexOf(entry); if (i >= 0) sheetStack.splice(i, 1); if (!sheetStack.length) document.body.classList.remove('noscroll'); setTimeout(syncHistory, 0); };
  }, [open]);
  if (!open) return null;
  return (
    <div className="sheet-bg" onClick={onClose}>
      <div className="sheet" role="dialog" aria-label={title} onClick={e => e.stopPropagation()}>
        <div className="sheet-h"><h2>{title}</h2><button className="x" aria-label="Schließen" onClick={onClose}>✕</button></div>
        <div className="sheet-b">{children}</div>
      </div>
    </div>
  );
}

export function Ring({ value, max = 100, color, label, sub, size = 120 }: { value: number | null; max?: number; color: string; label: string; sub?: string; size?: number }) {
  const r = size / 2 - 9; const c = 2 * Math.PI * r; const f = value === null ? 0 : Math.max(0, Math.min(1, value / max));
  return (
    <div className="ring" style={{ width: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`${label}: ${value === null ? 'keine Daten' : Math.round(value)}`}>
        <circle cx={size / 2} cy={size / 2} r={r} stroke="var(--track)" strokeWidth="10" fill="none" />
        <circle cx={size / 2} cy={size / 2} r={r} stroke={COLORS[color] || color} strokeWidth="10" fill="none" strokeLinecap="round"
          strokeDasharray={`${c * f} ${c}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} style={{ transition: 'stroke-dasharray .6s ease' }} />
        <text x="50%" y="48%" textAnchor="middle" dominantBaseline="middle" className="ring-v">{value === null ? '–' : Math.round(value)}</text>
        {sub && <text x="50%" y="66%" textAnchor="middle" className="ring-s">{sub}</text>}
      </svg>
      <div className="ring-l">{label}</div>
    </div>
  );
}

export function Bar({ value, max = 100, color }: { value: number; max?: number; color: string }) {
  return <div className="bar"><i style={{ width: `${Math.max(0, Math.min(100, (value / max) * 100))}%`, background: COLORS[color] || color }} /></div>;
}

export function Dot({ color }: { color: string }) { return <i className="dot" style={{ background: COLORS[color] || color }} />; }

export function Empty({ children }: { children: React.ReactNode }) { return <div className="empty">{children}</div>; }

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { key: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  return <div className="tabs">{tabs.map(t => <button key={t.key} className={value === t.key ? 'on' : ''} onClick={() => onChange(t.key)}>{t.label}</button>)}</div>;
}

export function Details({ summary, children, open }: { summary: string; children: React.ReactNode; open?: boolean }) {
  const [o, setO] = useState(!!open);
  return <div className={`details ${o ? 'open' : ''}`}><button type="button" className="details-s" onClick={() => setO(!o)}><span>{summary}</span><span>{o ? '−' : '+'}</span></button>{o && <div className="details-b">{children}</div>}</div>;
}

export function Toast({ msg }: { msg: string | null }) { return msg ? <div className="toast" role="status">{msg}</div> : null; }

export const I: Record<string, React.ReactNode> = {
  home: <svg viewBox="0 0 24 24"><path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" /></svg>,
  act: <svg viewBox="0 0 24 24"><path d="M13 2L4 14h7l-1 8 9-12h-7z" /></svg>,
  sym: <svg viewBox="0 0 24 24"><path d="M12 21s-8-5.2-8-11a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 10c0 5.8-8 11-8 11z" /></svg>,
  cal: <svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></svg>,
  prog: <svg viewBox="0 0 24 24"><path d="M3 17l5-5 4 3 8-8M15 7h5v5" /></svg>,
  ana: <svg viewBox="0 0 24 24"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></svg>,
  set: <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></svg>,
  plus: <svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14" /></svg>,
};
