// Automatische Crash-Erkennung (Dokumentationshilfe, keine Diagnose).
import type { Crash, CrashCategory, Data, Dims } from '../types';
import type { EngineResult } from './engine';
import { addDays, DAY, dayKey, dayStart, HOUR, isNum, median, round, uid } from '../util';

export const CATEGORY_LABEL: Record<CrashCategory, string> = {
  'akut-orthostatisch': 'Akute orthostatische Symptomverschlechterung',
  mehrtaegig: 'Mehrtägige POTS-Verschlechterung',
  'moegliche-PEM': 'Mögliche zeitverzögerte Belastungsintoleranz (PEM)',
  unklar: 'Unklare Verschlechterung',
};

/** Tagesmittel ≥ max(5, Normalniveau + 2,5) oder Synkope ⇒ Crash-Tag. Aufeinanderfolgende Tage werden zusammengefasst. */
export function detectCrashes(data: Data, r: EngineResult): { create: Crash[]; update: Crash[]; remove: string[] } {
  const create: Crash[] = []; const update: Crash[] = [];
  const pendingAuto = data.crashes.filter(c => c.auto && c.status === 'erkannt' && c.start >= r.start + DAY); // nur innerhalb des Rechenfensters
  // Erst erkennen, wenn dein persönliches Normalniveau bekannt ist (≥ 5 Tage mit Check-ins) – sonst Fehlalarme
  if (!r.symBaselineKnown) return { create, update, remove: [] }; // ohne Normalniveau nichts neu erkennen, aber auch nichts löschen
  const matched = new Set<string>();
  const base = r.symBaseline;
  const thr = Math.max(5, base + 2.5);
  const past = r.days.filter(d => !d.future && d.checkins > 0);
  const flagged = past.filter(d => (isNum(d.symMean) && (d.symMean >= thr || (isNum(d.symMax) && d.symMax >= thr + 1.5))) || d.sync > 0 || (isNum(d.capacityRated) && d.capacityRated <= 1));
  // Episoden bilden (Lücke ≤ 1 Tag ohne Daten zählt durchgehend)
  const episodes: { from: number; to: number; days: typeof flagged }[] = [];
  for (const d of flagged) {
    const last = episodes[episodes.length - 1];
    if (last && d.t - last.to <= 2 * DAY && !past.some(p => p.t > last.to && p.t < d.t && !flagged.includes(p))) { last.to = d.t; last.days.push(d); }
    else episodes.push({ from: d.t, to: d.t, days: [d] });
  }
  const today = dayStart(r.now);
  for (const ep of episodes) {
    const overlap = data.crashes.find(c => c.start < ep.to + DAY && (c.end ?? c.start + DAY) > ep.from - DAY / 2);
    const sev = round(Math.max(...ep.days.map(d => d.symMax ?? d.symMean ?? 5)));
    const ongoing = ep.to >= today - DAY;
    // Rückkehr zum Ausgangsniveau
    let ret: number | undefined;
    if (!ongoing) { const after = past.find(p => p.t > ep.to && isNum(p.symMean) && p.symMean <= base + 0.5); ret = after?.t; }
    const cat = categorize(r, ep.from, ep.to);
    const symptomsTop = topSymptoms(ep.days.map(d => d.symptoms));
    if (overlap) {
      matched.add(overlap.id);
      // nur eigene automatische Einträge aktualisieren, manuelle/verworfene nie anfassen
      if (overlap.auto && overlap.status === 'erkannt') {
        const end = ongoing ? undefined : ep.to + DAY - 1;
        if (overlap.end !== end || overlap.severity !== sev) update.push({ ...overlap, end, severity: sev, baselineReturn: ret, recoveryDays: ret ? round((ret - ep.from) / DAY) : undefined });
      }
      continue;
    }
    const prevDays = r.days.filter(d => d.t >= ep.from - 7 * DAY && d.t < ep.from);
    const trig = [...new Set(prevDays.slice(-3).flatMap(d => d.triggers))];
    create.push({
      id: uid(), start: ep.from + 8 * HOUR, end: ongoing ? undefined : ep.to + DAY - 1, severity: sev,
      onset: ep.days.length === 1 ? 'ploetzlich' : 'unbekannt', symptoms: symptomsTop, bedbound: false,
      triggers: trig, category: cat, auto: true, status: 'erkannt', baselineReturn: ret,
      recoveryDays: ret ? round((ret - ep.from) / DAY) : undefined, note: 'Automatisch erkannt anhand deiner Check-in-Werte. Bitte prüfen, bestätigen oder verwerfen.',
    });
  }
  // unbestätigte automatische Einträge, die nicht mehr erkannt werden, wieder entfernen
  const remove = pendingAuto.filter(c => !matched.has(c.id)).map(c => c.id);
  return { create, update, remove };
}

function topSymptoms(list: Record<string, number>[]) {
  const agg: Record<string, number[]> = {};
  list.forEach(s => Object.entries(s).forEach(([k, v]) => (agg[k] ||= []).push(v)));
  return Object.entries(agg).map(([k, v]) => [k, v.reduce((a, b) => a + b, 0) / v.length] as const).filter(([, v]) => v >= 5).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k]) => k);
}

export function categorize(r: EngineResult, from: number, to: number): CrashCategory {
  const len = Math.round((to - from) / DAY) + 1;
  const sameDay = r.dayMap.get(dayKey(from));
  const prev1 = r.dayMap.get(dayKey(addDays(from, -1)));
  const prev2 = r.dayMap.get(dayKey(addDays(from, -2)));
  const highPrev = [prev1, prev2].some(d => d && d.lp > d.capacity * 1.1);
  const highSame = sameDay && sameDay.lpDims.ortho > 0.45 * sameDay.capacity && sameDay.lp > 0.6 * sameDay.capacity;
  if (highPrev && !(sameDay && sameDay.lp > sameDay.capacity)) return 'moegliche-PEM';
  if (len >= 3) return 'mehrtaegig';
  if (highSame) return 'akut-orthostatisch';
  return 'unklar';
}

/** Retrospektive der 7 Tage vor einem Crash */
export function retrospective(r: EngineResult, c: Crash) {
  const out = [] as { key: string; t: number; lp: number; capacity: number; energy: number; lpDims: Dims; sym?: number; triggers: string[]; risk?: number }[];
  for (let i = 7; i >= 1; i--) {
    const k = dayKey(addDays(dayStart(c.start), -i)); const d = r.dayMap.get(k);
    if (d) out.push({ key: k, t: d.t, lp: d.lp, capacity: d.capacity, energy: d.eMorning, lpDims: d.lpDims, sym: d.symMean, triggers: d.triggers, risk: r.retroRisk.get(k)?.index });
  }
  const over = out.filter(d => d.lp > d.capacity * 1.05).length;
  const trig = Object.entries(out.flatMap(d => d.triggers).reduce((a, k) => { a[k] = (a[k] || 0) + 1; return a; }, {} as Record<string, number>)).sort((a, b) => b[1] - a[1]);
  const syms = out.map(d => d.sym).filter(isNum);
  const symTrend = syms.length >= 3 ? syms[syms.length - 1] - syms[0] : undefined;
  const riskMax = Math.max(0, ...out.map(d => d.risk ?? 0));
  const lpMed = median(out.map(d => d.lp));
  return { days: out, over, trig, symTrend, riskMax, lpMed };
}
