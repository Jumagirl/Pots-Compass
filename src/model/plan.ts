// Tagesplanung in Akku-Prozent: Einträge eines Tages, Verbrauch, Entlastungsideen.
import type { ActivityEntry, CalEvent, Data } from '../types';
import { FOOD, FOOD_CAT } from '../catalog';
import { costPct, entryCost, eventCounts, eventSegments, Segment, unconfirmed } from './load';
import { run, EngineResult } from './engine';
import { addDays, dayKey, dayStart, DAY, fmtMin, HOUR, keyToTime, relDay, round, wd } from '../util';

export interface PlanItem {
  kind: 'a' | 'e'; id: string; t: number; end: number; title: string; sub: string; cost: number;
  planned: boolean; open: boolean; medical: boolean; food: boolean; drink: boolean; status: string;
  act?: ActivityEntry; ev?: CalEvent;
}

/** Ab hier gilt ein Tag als knapp (Abend-Akku in %). */
export const KNAPP = 30;
/** Verzögerte Nachwirkung früherer Tage an einem Tag in Akku-Prozent (aus der Simulation). */
export function afterEffect(r: EngineResult, k: string) {
  // je Einheit: körperlich 1,6 · orthostatisch 0,8 · kognitiv 1,0 · emotional 0,6, gewichtet wie der Gesamtakku
  const f = 0.3 * 1.6 + 0.3 * 0.8 + 0.25 * 1.0 + 0.15 * 0.6;
  return r.hours.filter(h => h && dayKey(h.t) === k).reduce((a, h) => a + h.deferred * f, 0);
}

/** Akku-Farbe für einen Restwert in Prozent. */
export function akkuColor(v: number, grey = false) { if (grey) return 'grey'; return v >= 45 ? 'green' : v >= 30 ? 'yellow' : v >= 15 ? 'orange' : 'red'; }
export const pct = (v: number) => `${Math.max(0, Math.round(v))} %`;
export const RISK_WORD: Record<string, string> = { green: 'niedrig', yellow: 'erhöht', orange: 'deutlich erhöht', red: 'hoch', grey: 'unklar' };

export const eventEnd = (e: CalEvent, data: Data) => { const s = eventSegments(e, data.types); return s.length ? s[s.length - 1].end : e.start + e.durationMin * 60000; };

/** Alle Einträge eines Tages (Termine + Aktivitäten inkl. geplanter), nach Zeit sortiert. */
export function dayItems(data: Data, k: string, now: number): PlanItem[] {
  const w = data.settings.triggerWeights;
  const out: PlanItem[] = [];
  for (const a of data.activities) {
    if (dayKey(a.start) !== k) continue;
    const t = data.types.find(x => x.id === a.typeId);
    const food = t?.category === FOOD_CAT; const drink = !!t?.tags?.includes('getraenk') || a.typeId === 'alkohol';
    const open = unconfirmed(a, now);
    const end = a.start + a.durationMin * 60000;
    const info = FOOD.find(f => f.id === a.typeId);
    const status = a.planned ? (open ? 'nicht bestätigt' : a.confirmed ? 'gemacht' : end > now ? 'geplant' : 'geplant') : 'erfasst';
    out.push({
      kind: 'a', id: a.id, t: a.start, end, title: food && info && a.name === t?.name ? info.short : a.name, cost: entryCost(a, data.types, w), planned: !!a.planned, open, medical: false, food, drink, status, act: a,
      sub: food ? (info ? info.effect : 'Essen & Trinken') : `${fmtMin(a.durationMin)} · ${a.position}`,
    });
  }
  for (const e of data.events) {
    if (dayKey(e.start) !== k || !eventCounts(e)) continue;
    const end = eventEnd(e, data);
    const open = e.status === 'geplant' && end <= now;
    out.push({
      kind: 'e', id: e.id, t: e.start, end, title: e.title, cost: costPct(eventSegments(e, data.types)), planned: true, open, medical: e.medical, food: false, drink: false, ev: e,
      status: e.status === 'erledigt' ? 'gemacht' : open ? 'nicht bestätigt' : 'Termin',
      sub: [e.travelMin ? 'inkl. Hin- und Rückweg' : 'Termin', e.source === 'google' ? 'Google Kalender' : '', e.medical ? 'medizinisch' : ''].filter(Boolean).join(' · '),
    });
  }
  return out.sort((a, b) => a.t - b.t);
}

/** Geschätzter Verbrauch des üblichen Alltags (nicht einzeln Eingetragenes) an einem Tag. */
export function routineCost(r: EngineResult, k: string) {
  return costPct(r.segments.filter(g => g.source === 'routine' && dayKey(g.start) === k));
}

/** Bis jetzt verbrauchter Akku heute (anteilig für laufende Einträge). */
export function usedToday(r: EngineResult, now: number) {
  const t0 = dayStart(now); let s = 0;
  for (const g of r.segments) {
    if (g.source.startsWith('x:') || g.end <= t0 || g.start >= now) continue;
    const dur = Math.max(60000, g.end - g.start); const ov = Math.min(g.end, now) - Math.max(g.start, t0);
    s += costPct([g]) * Math.max(0, ov) / dur;
  }
  return s;
}

export interface Idea { text: string; gain: number; key: string }
/** Ersparnis einer Änderung: simuliert; ist der Akku in der Simulation schon leer (Untergrenze 0), zählt der direkte Verbrauch. */
const saving = (sim: number, cost: number, evening: number) => (evening < 12 && sim < cost * 0.6 ? Math.max(sim, cost) : sim);

/**
 * Entlastungsideen für einen Tag: jede Idee wird mit dem Modell durchgerechnet (Abend-Akku mit vs. ohne Änderung).
 * Medizinisch notwendige Termine werden nie zum Verschieben vorgeschlagen.
 */
export function reliefIdeas(data: Data, now: number, k: string, horizon: number, base?: EngineResult): Idea[] {
  const opt = { horizon, noRetro: true };
  const b = base ?? run(data, now, opt);
  const eve = (res: EngineResult) => res.dayMap.get(k)?.eEvening ?? 0;
  const e0 = eve(b);
  const later = b.forecast.filter(f => f.key > k).map(f => ({ key: f.key, t: f.t, ev: b.dayMap.get(f.key)?.eEvening ?? 0 }));
  const bestLater = (cost: number) => later.filter(x => x.ev - cost >= 35).sort((x, y) => y.ev - x.ev)[0];
  const ideas: Idea[] = [];
  const items = dayItems(data, k, now).filter(i => i.end > now && !i.food && i.cost >= 3);
  for (const it of items) {
    if (it.kind === 'e' && it.ev) {
      if (it.medical) {
        const rest: Segment = { start: it.end, end: it.end + HOUR, lp: 0, shares: { phys: 0.25, ortho: 0.25, cog: 0.25, emo: 0.25 }, intensity: 0, position: 'liegend', restRate: 2.5, source: 'x:rest', label: 'Liegepause', tags: ['ruhe'] };
        const g = eve(run(data, now, { ...opt, extraSegments: [rest] })) - e0;
        if (g >= 2) ideas.push({ key: 'rest:' + it.id, gain: g, text: `Nach „${it.title}“ 1 Std. hinlegen → etwa +${round(g)} %` });
        continue;
      }
      const res = run(data, now, { ...opt, removedEvents: new Set([it.id]) });
      const g = saving(eve(res) - e0, it.cost, e0); if (g < 2) continue;
      const tgt = bestLater(it.cost);
      const what = it.ev.kind === 'Einkauf' ? `„${it.title}“ liefern lassen oder verschieben` : tgt ? `„${it.title}“ auf ${WD_LONG[new Date(tgt.t).getDay()]} schieben (dort ca. ${pct(tgt.ev)})` : `„${it.title}“ verschieben oder kürzer halten`;
      ideas.push({ key: 'ev:' + it.id, gain: g, text: `${what} → spart etwa ${pct(g)}` });
    } else if (it.act && it.planned) {
      const res = run(data, now, { ...opt, removedActivities: new Set([it.id]) });
      const g = saving(eve(res) - e0, it.cost, e0); if (g < 2) continue;
      const tgt = bestLater(it.cost);
      ideas.push({ key: 'a:' + it.id, gain: g, text: `${tgt ? `„${it.title}“ auf ${WD_LONG[new Date(tgt.t).getDay()]} schieben (dort ca. ${pct(tgt.ev)})` : `„${it.title}“ verschieben oder kürzer halten`} → spart etwa ${pct(g)}` });
    }
  }
  // ruhiger Vortag (nur wenn der Vortag noch vor uns liegt)
  const prev = dayKey(addDays(keyToTime(k), -1));
  if (keyToTime(prev) >= dayStart(now) && keyToTime(prev) + 20 * HOUR > now) {
    const g = eve(run(data, now, { ...opt, restDays: new Set([prev]) })) - e0;
    if (g >= 2) ideas.push({ key: 'restday', gain: g, text: `${relDay(keyToTime(prev), now)} besonders ruhig angehen → etwa +${round(g)} %` });
  }
  return ideas.sort((a, b2) => b2.gain - a.gain).slice(0, 3);
}

/** Hinweise für das Dashboard: knappe Tage und der beste Tag für Zusätzliches. */
export function akkuHints(data: Data, r: EngineResult, now: number): { text: string; day?: string; level: 'hinweis' | 'info' }[] {
  const out: { text: string; day?: string; level: 'hinweis' | 'info' }[] = [];
  if (r.risk.quality < 0.3) return out;
  const days = r.forecast.slice(1).map(f => ({ f, ev: r.dayMap.get(f.key)?.eEvening ?? 0 }));
  for (const { f, ev } of days) {
    if (ev >= KNAPP) continue;
    const big = dayItems(data, f.key, now).filter(i => !i.food && i.cost >= 5).map(i => i.title);
    if (!big.length) continue;
    const names = big.length === 1 ? big[0] : big.slice(0, -1).join(', ') + ' und ' + big[big.length - 1];
    out.push({ level: 'hinweis', day: f.key, text: `${f.key === dayKey(addDays(dayStart(now), 1)) ? 'Morgen' : WD_LONG[new Date(f.t).getDay()]} wird knapp. ${names} ${big.length > 1 ? 'brauchen zusammen' : 'braucht'} mehr, als dein Akku voraussichtlich hergibt. Tippe auf den Tag für Ideen.` });
    if (out.length >= 2) break;
  }
  const best = [...days].sort((a, b) => b.ev - a.ev)[0];
  if (best && best.ev >= 50) out.push({ level: 'info', day: best.f.key, text: `${WD_LONG[new Date(best.f.t).getDay()]} ist voraussichtlich dein bester Tag für Zusätzliches.` });
  return out;
}
const WD_LONG = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];

const PREF = ['duschen-warm', 'kochen', 'aufraeumen', 'foehnen', 'einkaufen'];
const ORDER = (id: string) => { const i = PREF.indexOf(id); return i < 0 ? 99 : i; };
/** Was reicht heute noch? Greift auf Favoriten mit spürbarem Verbrauch zurück. */
export function stillPossible(data: Data, budget: number): string {
  if (budget <= 0) return 'Dein Akku ist für heute ziemlich leer – Ruhe hat jetzt Vorrang.';
  const cands = data.types.filter(t => t.category !== FOOD_CAT && (t.favorite || ['duschen-warm', 'kochen', 'aufraeumen', 'einkaufen'].includes(t.id)))
    .map(t => ({ t, c: entryCost({ id: 'x', typeId: t.id, name: t.name, start: 0, durationMin: t.defaultMin, position: t.position }, data.types, data.settings.triggerWeights) }))
    .filter(x => x.c >= 4).sort((a, b) => ORDER(a.t.id) - ORDER(b.t.id) || b.c - a.c);
  const pick: typeof cands = []; let left = budget;
  for (const x of cands) if (x.c <= left && pick.length < 2) { pick.push(x); left -= x.c; }
  const nm = (x: typeof cands[number]) => `„${x.t.name.replace(/ \(.*\)$/, '')}“ (≈ ${Math.round(x.c)} %)`;
  if (pick.length === 2) return `Das reicht heute noch für ${nm(pick[0])} und ${nm(pick[1])}. Danach lieber ruhig.`;
  if (pick.length === 1) return `Das reicht heute noch für ${nm(pick[0])}. Danach lieber ruhig.`;
  return 'Heute lieber nur noch Leichtes, zum Beispiel im Liegen oder Sitzen.';
}

/** Getränke und Essen eines Tages zusammengefasst. */
export function foodSummary(data: Data, k: string) {
  const acts = data.activities.filter(a => dayKey(a.start) === k && data.types.find(t => t.id === a.typeId)?.category === FOOD_CAT);
  const by = new Map<string, { id: string; n: number; l: number }>();
  let liters = 0;
  for (const a of acts) {
    const x = by.get(a.typeId) || { id: a.typeId, n: 0, l: 0 }; x.n += a.count || 1; x.l += a.amountL || 0; by.set(a.typeId, x);
    if (a.typeId !== 'alkohol') liters += a.amountL || 0;
  }
  const ck = data.checkins.filter(c => dayKey(c.ts) === k && typeof c.fluidsL === 'number').map(c => c.fluidsL as number);
  return { items: [...by.values()], liters: Math.max(liters, ...ck, 0), loggedL: liters, entries: acts };
}
export { dayKey };
