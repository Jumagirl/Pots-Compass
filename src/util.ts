export const HOUR = 3600_000;
export const DAY = 24 * HOUR;

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
export const clamp = (v: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
export const round = (v: number, d = 0) => { const f = 10 ** d; return Math.round(v * f) / f; };

export function dayStart(t: number) { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); }
export function dayKey(t: number) {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export function keyToTime(k: string) { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d).getTime(); }
export function addDays(t: number, n: number) { const d = new Date(t); d.setDate(d.getDate() + n); return d.getTime(); }
export function hourStart(t: number) { const d = new Date(t); d.setMinutes(0, 0, 0); return d.getTime(); }

const WD = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
const WDL = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
const MON = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
export const wd = (t: number) => WD[new Date(t).getDay()];
export const wdLong = (t: number) => WDL[new Date(t).getDay()];
export const monthName = (m: number) => MON[m];
export const fmtDate = (t: number) => { const d = new Date(t); return `${d.getDate()}.${d.getMonth() + 1}.`; };
export const fmtDateY = (t: number) => { const d = new Date(t); return `${d.getDate()}.${d.getMonth() + 1}.${d.getFullYear()}`; };
export const fmtTime = (t: number) => { const d = new Date(t); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
export const fmtDT = (t: number) => `${wd(t)} ${fmtDate(t)} ${fmtTime(t)}`;
export function relDay(t: number, now = Date.now()) {
  const diff = Math.round((dayStart(t) - dayStart(now)) / DAY);
  if (diff === 0) return 'Heute';
  if (diff === 1) return 'Morgen';
  if (diff === -1) return 'Gestern';
  if (diff === 2) return 'Übermorgen';
  return `${wd(t)} ${fmtDate(t)}`;
}
export function fmtMin(m: number) {
  if (m < 60) return `${Math.round(m)} min`;
  const h = Math.floor(m / 60), r = Math.round(m % 60);
  return r ? `${h} h ${r} min` : `${h} h`;
}
// für <input type="datetime-local">
export function toLocalInput(t: number) {
  const d = new Date(t - new Date(t).getTimezoneOffset() * 60000);
  return d.toISOString().slice(0, 16);
}
export function fromLocalInput(s: string) { return new Date(s).getTime(); }

export const mean = (a: number[]) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : NaN);
export function median(a: number[]) {
  if (!a.length) return NaN;
  const s = [...a].sort((x, y) => x - y); const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
export function quantile(a: number[], q: number) {
  if (!a.length) return NaN;
  const s = [...a].sort((x, y) => x - y); const p = (s.length - 1) * q; const lo = Math.floor(p), hi = Math.ceil(p);
  return s[lo] + (s[hi] - s[lo]) * (p - lo);
}
export function pearson(x: number[], y: number[]) {
  const n = Math.min(x.length, y.length); if (n < 3) return NaN;
  const mx = mean(x.slice(0, n)), my = mean(y.slice(0, n));
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) { const a = x[i] - mx, b = y[i] - my; sxy += a * b; sxx += a * a; syy += b * b; }
  return sxx && syy ? sxy / Math.sqrt(sxx * syy) : NaN;
}
export const isNum = (v: unknown): v is number => typeof v === 'number' && !Number.isNaN(v);
