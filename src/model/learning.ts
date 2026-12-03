// Individuelles Lernsystem: konservative, nachvollziehbare Anpassungen + Auswertungen.
// Zusammenhänge sind statistisch, keine nachgewiesenen Ursachen.
import type { Adjustment, ActivityType, Crash, Data, Settings } from '../types';
import type { EngineResult } from './engine';
import { RISK_KEYS, RISK_LABELS, symLabel, TRIGGERS, trigLabel } from '../catalog';
import { addDays, clamp, DAY, dayKey, dayStart, isNum, mean, median, pearson, quantile, round, uid } from '../util';
import { typeLoad } from './load';

export const validCrashes = (d: Data) => d.crashes.filter(c => c.status !== 'verworfen');

/** Symptomänderung am Folgetag (bzw. nach lagDays) relativ zum Normalniveau */
function nextDayDelta(r: EngineResult, key: string, lag: number) {
  const d = r.dayMap.get(key); if (!d) return undefined;
  const n = r.dayMap.get(dayKey(addDays(d.t, lag)));
  return n && isNum(n.symMean) && !n.future ? n.symMean - r.symBaseline : undefined;
}

export interface LearnResult { types: ActivityType[]; settings: Partial<Settings>; adjustments: Adjustment[] }

export function learn(data: Data, r: EngineResult): LearnResult {
  const s = data.settings; const locks = new Set(s.locks);
  const adj: Adjustment[] = []; const types: ActivityType[] = []; const patch: Partial<Settings> = {};
  const mk = (target: string, label: string, from: number, to: number, reason: string): Adjustment => ({ id: uid(), ts: Date.now(), target, label, from: round(from, 2), to: round(to, 2), reason, active: true });

  // 1) Belastungswerte der Aktivitäten
  for (const t of data.types) {
    if (locks.has('activity:' + t.id)) continue;
    const obs: number[] = [];
    for (const a of data.activities.filter(a => a.typeId === t.id)) {
      if (isNum(a.energyCost)) obs.push(a.energyCost);
      else if (isNum(a.symAfter) && isNum(a.symBefore)) obs.push(clamp(t.load + (a.symAfter - a.symBefore), 0, 10));
    }
    if (obs.length < 3) continue;
    const target = clamp(mean(obs) - t.load, -3, 3);
    const next = clamp(t.learnedOffset + 0.5 * (target - t.learnedOffset), -3, 3);
    if (Math.abs(next - t.learnedOffset) >= 0.3) {
      adj.push(mk('activity:' + t.id, `Belastung „${t.name}“`, t.load + t.learnedOffset, t.load + next, `${obs.length} Einträge mit Ø Energieverbrauch ${round(mean(obs), 1)} (Startwert ${t.load})`));
      types.push({ ...t, learnedOffset: round(next, 2) });
    }
  }

  // 2) Triggergewichte
  const past = r.days.filter(d => !d.future && isNum(nextDayDelta(r, d.key, s.lagDays)));
  const tw = { ...s.triggerWeights }; let twChanged = false;
  for (const tr of TRIGGERS) {
    if (locks.has('trigger:' + tr.key)) continue;
    const withT = past.filter(d => d.triggers.includes(tr.key)).map(d => nextDayDelta(r, d.key, s.lagDays) as number);
    const without = past.filter(d => !d.triggers.includes(tr.key)).map(d => nextDayDelta(r, d.key, s.lagDays) as number);
    if (withT.length < 4 || without.length < 4) continue;
    const eff = mean(withT) - mean(without);
    // entlastende Faktoren: weniger Folgetag-Symptome → stärkere Entlastung
    // Koffein wirkt sehr unterschiedlich: darf bis 0 sinken (= bei dir kein Trigger)
    const target = clamp(1 + (tr.protective ? -eff : eff) / 2, tr.key === 'koffein' ? 0 : 0.3, 2.5);
    const cur = tw[tr.key] ?? tr.w ?? 1; const next = cur + 0.5 * (target - cur);
    if (Math.abs(next - cur) >= 0.1) { adj.push(mk('trigger:' + tr.key, tr.protective ? `Entlastung „${tr.label}“` : `Gewicht Trigger „${tr.label}“`, cur, next, `Folgetag-Symptome ${eff >= 0 ? '+' : ''}${round(eff, 1)} an ${withT.length} Tagen mit vs. ${without.length} ohne`)); tw[tr.key] = round(next, 2); twChanged = true; }
  }
  if (twChanged) patch.triggerWeights = tw;

  // 3) Zeitverzögerung & PEM-Empfindlichkeit
  const series = r.days.filter(d => !d.future && d.t < dayStart(r.now));
  if (series.filter(d => isNum(d.symMean)).length >= 14) {
    let best = { lag: s.lagDays, c: -1 };
    for (const lag of [0, 1, 2, 3]) {
      const x: number[] = [], y: number[] = [];
      series.forEach(d => { const n = r.dayMap.get(dayKey(addDays(d.t, lag))); if (n && isNum(n.symMean) && !n.future) { x.push(d.lp / Math.max(10, d.capacity)); y.push(n.symMean); } });
      const c = pearson(x, y); if (isNum(c) && c > best.c) best = { lag, c };
    }
    if (!locks.has('lag') && best.lag !== s.lagDays && best.lag > 0 && best.c > 0.15) { adj.push(mk('lag', 'Verzögerung von Nachwirkungen (Tage)', s.lagDays, best.lag, `Stärkster Zusammenhang Belastung → Symptome nach ${best.lag} Tag(en) (r = ${round(best.c, 2)})`)); patch.lagDays = best.lag; }
    if (!locks.has('pem') && best.c > -1) {
      const target = clamp(0.4 + best.c, 0.2, 1.2); const next = s.pemSensitivity + 0.4 * (target - s.pemSensitivity);
      if (Math.abs(next - s.pemSensitivity) >= 0.05) { adj.push(mk('pem', 'Empfindlichkeit für verzögerte Nachwirkungen', s.pemSensitivity, next, `Korrelation Überlastung → spätere Symptome r = ${round(best.c, 2)}`)); patch.pemSensitivity = round(next, 2); }
    }
  }

  // 4) Basis-Belastbarkeit
  if (!locks.has('capacity')) {
    const good: number[] = [], bad: number[] = [];
    for (const d of series) {
      const n1 = nextDayDelta(r, d.key, 1), n2 = nextDayDelta(r, d.key, 2);
      const vals = [n1, n2].filter(isNum); if (!vals.length || d.lp <= 0) continue;
      (Math.max(...vals) <= 0.5 ? good : Math.max(...vals) >= 1.5 ? bad : []).push(d.lp / (d.capacity / s.baseCapacity));
    }
    if (good.length >= 7) {
      let target = quantile(good, 0.75);
      if (bad.length >= 3) target = Math.min(target, median(bad));
      target = clamp(target, 20, 150);
      const next = s.baseCapacity + 0.3 * (target - s.baseCapacity);
      if (Math.abs(next - s.baseCapacity) >= 2) { adj.push(mk('capacity', 'Basis-Belastbarkeit (interner Wert)', s.baseCapacity, next, `${good.length} gut vertragene Tage (75 %-Wert ${round(quantile(good, 0.75))} Punkte)${bad.length ? `, ${bad.length} Tage mit Verschlechterung danach` : ''}`)); patch.baseCapacity = round(next); }
    }
  }

  // 5) Gewichte der Risikofaktoren (erst ab 3 dokumentierten Crashs)
  const crashes = validCrashes(data);
  if (crashes.length >= 3) {
    const pre = new Set<string>(); crashes.forEach(c => { for (let i = 1; i <= 3; i++) pre.add(dayKey(addDays(dayStart(c.start), -i))); });
    const rw = { ...s.riskWeights }; let changed = false;
    for (const k of RISK_KEYS) {
      if (locks.has('risk:' + k)) continue;
      const a: number[] = [], b: number[] = [];
      for (const [key, rr] of r.retroRisk) { const c = rr.contributions.find(x => x.key === k); if (!c || c.max === 0) continue; (pre.has(key) ? a : b).push(c.points / c.max); }
      if (a.length < 3 || b.length < 10) continue;
      const diff = mean(a) - mean(b);
      const target = clamp(1 + diff * 1.5, 0.6, 1.6); const cur = rw[k] ?? 1; const next = cur + 0.3 * (target - cur);
      if (Math.abs(next - cur) >= 0.05) { adj.push(mk('risk:' + k, `Gewicht „${RISK_LABELS[k]}“`, cur, next, `Vor Crashs im Mittel ${round(mean(a) * 100)} % ausgeprägt, sonst ${round(mean(b) * 100)} %`)); rw[k] = round(next, 2); changed = true; }
    }
    if (changed) patch.riskWeights = rw;
  }
  return { types, settings: patch, adjustments: adj };
}

/** Anpassung rückgängig machen und sperren, damit sie nicht automatisch wiederkommt. */
export function revertPatch(data: Data, a: Adjustment): { type?: ActivityType; settings?: Partial<Settings> } {
  const [kind, key] = a.target.split(':');
  const s = data.settings; const locks = [...new Set([...s.locks, a.target])];
  if (kind === 'activity') { const t = data.types.find(x => x.id === key); if (t) return { type: { ...t, learnedOffset: round(a.from - t.load, 2) }, settings: { locks } }; }
  if (kind === 'trigger') return { settings: { triggerWeights: { ...s.triggerWeights, [key]: a.from }, locks } };
  if (kind === 'risk') return { settings: { riskWeights: { ...s.riskWeights, [key]: a.from }, locks } };
  if (kind === 'capacity') return { settings: { baseCapacity: a.from, locks } };
  if (kind === 'pem') return { settings: { pemSensitivity: a.from, locks } };
  if (kind === 'lag') return { settings: { lagDays: a.from, locks } };
  return { settings: { locks } };
}

// ---------------- Auswertungen ----------------
export interface Insights {
  activityEffects: { name: string; n: number; delta: number; recovery?: number }[];
  triggerEffects: { key: string; label: string; n: number; delta: number; weight: number }[];
  combos: { a: string; b: string; n: number; delta: number }[];
  preCrash: { key: string; label: string; delta: number }[];
  crashStats: { count: number; avgDays?: number; avgRecovery?: number; perMonth: { label: string; n: number }[] };
  lag?: { lag: number; r: number }[];
  timeOfDay: { label: string; morning?: number; evening?: number }[];
  rest: { position: string; n: number; delta: number }[];
  position: { position: string; n: number; delta: number }[];
  sleep: { x: number; y: number }[];
  cycle: { phase: string; n: number; mean: number }[];
  enoughData: boolean;
}

export function insights(data: Data, r: EngineResult): Insights {
  const s = data.settings; const lag = s.lagDays;
  const past = r.days.filter(d => !d.future);
  const typeName = new Map(data.types.map(t => [t.id, t.name]));
  // Aktivitäten → Folgetag
  const byType = new Map<string, number[]>(); const recByType = new Map<string, number[]>();
  const actsByDay = new Map<string, Set<string>>();
  for (const a of data.activities) {
    const k = dayKey(a.start); (actsByDay.get(k) || actsByDay.set(k, new Set()).get(k)!).add(a.typeId);
    const dd = nextDayDelta(r, k, lag); if (isNum(dd)) (byType.get(a.typeId) || byType.set(a.typeId, []).get(a.typeId)!).push(dd);
    if (isNum(a.recoveryMin)) (recByType.get(a.typeId) || recByType.set(a.typeId, []).get(a.typeId)!).push(a.recoveryMin);
  }
  const activityEffects = [...new Set([...byType.keys(), ...recByType.keys()])].map(id => ({ name: typeName.get(id) || id, n: byType.get(id)?.length || 0, delta: byType.get(id)?.length ? round(mean(byType.get(id)!), 2) : 0, recovery: recByType.get(id)?.length ? round(median(recByType.get(id)!)) : undefined })).filter(x => x.n >= 2 || x.recovery !== undefined).sort((a, b) => b.delta - a.delta);
  const triggerEffects = TRIGGERS.map(t => {
    const w = past.filter(d => d.triggers.includes(t.key)).map(d => nextDayDelta(r, d.key, lag)).filter(isNum);
    const wo = past.filter(d => !d.triggers.includes(t.key)).map(d => nextDayDelta(r, d.key, lag)).filter(isNum);
    return { key: t.key, label: t.label, n: w.length, delta: w.length && wo.length ? round(mean(w) - mean(wo), 2) : 0, weight: s.triggerWeights[t.key] ?? 1 };
  }).filter(x => x.n >= 2).sort((a, b) => b.delta - a.delta);
  // Kombinationen
  const pairs = new Map<string, number[]>();
  for (const [k, set] of actsByDay) {
    const dd = nextDayDelta(r, k, lag); if (!isNum(dd)) continue;
    const ids = [...set].filter(id => { const t = data.types.find(x => x.id === id); return t && typeLoad(t) >= 4; }).sort();
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) { const key = ids[i] + '|' + ids[j]; (pairs.get(key) || pairs.set(key, []).get(key)!).push(dd); }
  }
  const combos = [...pairs.entries()].filter(([, v]) => v.length >= 2).map(([k, v]) => { const [a, b] = k.split('|'); return { a: typeName.get(a) || a, b: typeName.get(b) || b, n: v.length, delta: round(mean(v), 2) }; }).filter(x => x.delta > 0.5).sort((a, b) => b.delta - a.delta).slice(0, 6);
  // Symptome vor Crashs
  const crashes = validCrashes(data);
  const preAgg: Record<string, number[]> = {}; const allAgg: Record<string, number[]> = {};
  for (const d of past) Object.entries(d.symptoms).forEach(([k, v]) => (allAgg[k] ||= []).push(v));
  for (const c of crashes) for (let i = 1; i <= 3; i++) { const d = r.dayMap.get(dayKey(addDays(dayStart(c.start), -i))); if (d) Object.entries(d.symptoms).forEach(([k, v]) => (preAgg[k] ||= []).push(v)); }
  const preCrash = Object.entries(preAgg).filter(([k, v]) => v.length >= 2 && allAgg[k]?.length >= 5).map(([k, v]) => ({ key: k, label: symLabel(k), delta: round(mean(v) - mean(allAgg[k]), 2) })).filter(x => x.delta > 0.3).sort((a, b) => b.delta - a.delta).slice(0, 6);
  // Crash-Statistik
  const durs = crashes.filter(c => c.end).map(c => Math.max(1, Math.ceil(((c.end as number) - c.start) / DAY - 0.05)));
  const recs = crashes.map(c => c.recoveryDays ?? (c.baselineReturn ? (c.baselineReturn - c.start) / DAY : undefined)).filter(isNum);
  const pm = new Map<string, number>();
  for (let i = 5; i >= 0; i--) { const d = new Date(r.now); d.setDate(1); d.setMonth(d.getMonth() - i); pm.set(`${d.getMonth() + 1}/${String(d.getFullYear()).slice(2)}`, 0); }
  crashes.forEach(c => { const d = new Date(c.start); const k = `${d.getMonth() + 1}/${String(d.getFullYear()).slice(2)}`; if (pm.has(k)) pm.set(k, (pm.get(k) || 0) + 1); });
  // Verzögerung
  let lagRes: { lag: number; r: number }[] | undefined;
  const series = past.filter(d => d.t < dayStart(r.now));
  if (series.filter(d => isNum(d.symMean)).length >= 10) {
    lagRes = [0, 1, 2, 3].map(l => { const x: number[] = [], y: number[] = []; series.forEach(d => { const n = r.dayMap.get(dayKey(addDays(d.t, l))); if (n && isNum(n.symMean) && !n.future) { x.push(d.lp / Math.max(10, d.capacity)); y.push(n.symMean); } }); return { lag: l, r: round(pearson(x, y) || 0, 2) }; });
  }
  // Tageszeit
  const tod = s.coreSymptoms.map(k => {
    const m = data.checkins.filter(c => new Date(c.ts).getHours() < 13 && isNum(c.symptoms[k])).map(c => c.symptoms[k]);
    const e = data.checkins.filter(c => new Date(c.ts).getHours() >= 16 && isNum(c.symptoms[k])).map(c => c.symptoms[k]);
    return { label: symLabel(k), morning: m.length ? round(mean(m), 1) : undefined, evening: e.length ? round(mean(e), 1) : undefined };
  });
  // Ruhe & Körperposition
  const posAgg = new Map<string, number[]>(); const restAgg = new Map<string, number[]>();
  for (const a of data.activities) {
    if (!isNum(a.symAfter) || !isNum(a.symBefore)) continue;
    const d = a.symAfter - a.symBefore; (posAgg.get(a.position) || posAgg.set(a.position, []).get(a.position)!).push(d);
    const t = data.types.find(x => x.id === a.typeId);
    if (t && typeLoad(t) <= 1) (restAgg.get(a.position) || restAgg.set(a.position, []).get(a.position)!).push(d);
  }
  const toArr = (m: Map<string, number[]>) => [...m.entries()].map(([position, v]) => ({ position, n: v.length, delta: round(mean(v), 2) }));
  // Schlaf
  const sleep = past.filter(d => isNum(d.sleepHours) && isNum(d.symMean)).map(d => ({ x: d.sleepHours as number, y: round(d.symMean as number, 1) }));
  // Zyklus
  const cycle: { phase: string; n: number; mean: number }[] = [];
  if (s.cycleTracking) {
    const starts: number[] = []; let prev = false;
    for (const d of past) { if (d.period && !prev) starts.push(d.t); prev = !!d.period; }
    const phases: Record<string, number[]> = { 'Periode (Tag 1–5)': [], 'Tag 6–13': [], 'Tag 14–21': [], 'Tag 22+': [] };
    for (const d of past) {
      if (!isNum(d.symMean)) continue; const st = starts.filter(x => x <= d.t).pop(); if (st === undefined) continue;
      const cd = Math.round((d.t - st) / DAY) + 1; if (cd > 40) continue;
      (cd <= 5 ? phases['Periode (Tag 1–5)'] : cd <= 13 ? phases['Tag 6–13'] : cd <= 21 ? phases['Tag 14–21'] : phases['Tag 22+']).push(d.symMean);
    }
    Object.entries(phases).forEach(([phase, v]) => v.length && cycle.push({ phase, n: v.length, mean: round(mean(v), 2) }));
  }
  return {
    activityEffects, triggerEffects, combos, preCrash,
    crashStats: { count: crashes.length, avgDays: durs.length ? round(mean(durs), 1) : undefined, avgRecovery: recs.length ? round(mean(recs), 1) : undefined, perMonth: [...pm.entries()].map(([label, n]) => ({ label, n })) },
    lag: lagRes, timeOfDay: tod, rest: toArr(restAgg), position: toArr(posAgg), sleep, cycle,
    enoughData: past.filter(d => isNum(d.symMean)).length >= 14,
  };
}

// ---------------- Statistische Wahrscheinlichkeit ----------------
export interface ProbResult { available: boolean; reason: string; prob?: number; brier?: number; baseBrier?: number; n?: number; crashes?: number }

/** Logistische Regression: Crash-Beginn in den nächsten 3 Tagen ~ Risikoindex, 72h-Belastung, Symptomabweichung.
 *  Wird nur angezeigt, wenn ≥ 60 Tage mit Check-ins und ≥ 3 Crashs vorliegen UND das Modell auf späteren Daten besser ist als die Grundrate. */
export function probability(data: Data, r: EngineResult): ProbResult {
  const crashes = validCrashes(data);
  const daysWithData = r.days.filter(d => !d.future && d.checkins > 0).length;
  if (daysWithData < 60 || crashes.length < 3) return { available: false, reason: `Für eine statistische Wahrscheinlichkeit braucht es mindestens 60 Tage mit Check-ins und 3 dokumentierte Crashs (aktuell ${daysWithData} Tage, ${crashes.length} Crashs). Bis dahin siehst du nur den heuristischen Risikoindex.` };
  const starts = crashes.map(c => dayStart(c.start));
  const rows: { x: number[]; y: number }[] = [];
  const feat = (key: string) => { const rr = r.retroRisk.get(key); const d = r.dayMap.get(key); if (!rr || !d) return null; const c72 = rr.contributions.find(c => c.key === 'last72'); const cs = rr.contributions.find(c => c.key === 'symptome'); return [rr.index / 100, (c72?.points || 0) / 15, (cs?.points || 0) / 20]; };
  for (const d of r.days) {
    if (d.future || d.t > dayStart(r.now) - 3 * DAY) continue;
    if (crashes.some(c => d.t >= dayStart(c.start) && d.t <= (c.end ?? c.start))) continue; // während eines Crashs nicht
    const x = feat(d.key); if (!x) continue;
    const y = starts.some(st => st > d.t && st <= d.t + 3 * DAY) ? 1 : 0;
    rows.push({ x, y });
  }
  const n = rows.length; if (n < 40) return { available: false, reason: 'Noch zu wenige auswertbare Tage.' };
  const split = Math.floor(n * 0.7); const train = rows.slice(0, split), test = rows.slice(split);
  if (!train.some(x => x.y) || !test.some(x => x.y)) return { available: false, reason: 'Die Crashs liegen noch zu ungleichmäßig verteilt, um die Vorhersage zu prüfen.' };
  const fit = (rs: typeof rows) => { let w = [0, 0, 0, 0]; const lr = 0.3, l2 = 0.05; for (let it = 0; it < 800; it++) { const g = [0, 0, 0, 0]; for (const { x, y } of rs) { const z = w[0] + w[1] * x[0] + w[2] * x[1] + w[3] * x[2]; const p = 1 / (1 + Math.exp(-z)); const e = p - y; g[0] += e; g[1] += e * x[0]; g[2] += e * x[1]; g[3] += e * x[2]; } w = w.map((v, i) => v - lr * (g[i] / rs.length + (i ? l2 * v : 0))); } return w; };
  const pr = (w: number[], x: number[]) => 1 / (1 + Math.exp(-(w[0] + w[1] * x[0] + w[2] * x[1] + w[3] * x[2])));
  const w = fit(train);
  const base = mean(train.map(x => x.y));
  const brier = mean(test.map(({ x, y }) => (pr(w, x) - y) ** 2)); const baseBrier = mean(test.map(({ y }) => (base - y) ** 2));
  if (!(brier < baseBrier)) return { available: false, reason: `Das statistische Modell war auf deinen späteren Daten nicht besser als die einfache Grundrate (Brier ${round(brier, 3)} vs. ${round(baseBrier, 3)}). Es wird deshalb noch nicht angezeigt.`, brier, baseBrier, n, crashes: crashes.length };
  const wAll = fit(rows); const today = feat(dayKey(r.now)) || [r.risk.index / 100, 0, 0];
  return { available: true, reason: 'Experimentelle Schätzung aus deinen eigenen Verlaufsdaten. Statistischer Zusammenhang, keine Ursache und keine Garantie.', prob: pr(wAll, today), brier, baseBrier, n, crashes: crashes.length };
}

export const crashesOf = (data: Data): Crash[] => validCrashes(data).sort((a, b) => b.start - a.start);
export { trigLabel };
