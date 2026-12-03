// Kernmodell: stündliche Simulation der geschätzten Energiereserve, Tageszusammenfassungen,
// heuristischer Crash-Risikoindex und 7-Tage-Prognose. Alle Formeln sind in MODELL.md dokumentiert.
import type { CheckIn, Data, Dims, DimKey } from '../types';
import { activitySegments, DIM_W, eventCounts, eventSegments, K_DRAIN, Segment, sharesOf, unconfirmed } from './load';
import { RISK_KEYS, RISK_LABELS, TRIGGERS, trigLabel } from '../catalog';
import { addDays, clamp, DAY, dayKey, dayStart, HOUR, isNum, mean, median, round } from '../util';

export const DIMS: DimKey[] = ['phys', 'ortho', 'cog', 'emo'];
export const DIM_LABEL: Record<DimKey, string> = { phys: 'Körperlich', ortho: 'Orthostatisch', cog: 'Kognitiv', emo: 'Emotional' };
// DIM_W und K_DRAIN (Belastungspunkte → Energieabzug je Dimension) stehen in load.ts
export { DIM_W };
const START_E = 65;
const R_SLEEP = 4.5, R_BED = 1.5, R_IDLE = 0.6;

export const overallOf = (e: Dims) => DIM_W.phys * e.phys + DIM_W.ortho * e.ortho + DIM_W.cog * e.cog + DIM_W.emo * e.emo;

export function checkinCore(c: CheckIn, core: string[]): number | undefined {
  const vals = core.map(k => c.symptoms[k]).filter(isNum);
  if (vals.length) return mean(vals);
  const all = Object.values(c.symptoms).filter(isNum);
  return all.length ? mean(all) : undefined;
}

export interface HourState { t: number; e: Dims; overall: number; lp: number; rec: number; deferred: number; future: boolean }
export interface DaySummary {
  key: string; t: number; lp: number; lpDims: Dims; eMorning: number; eEvening: number; eMin: number; eMorningDims: Dims;
  symMean?: number; symMax?: number; fatigue?: number; capacityRated?: number; sleepHours?: number; sleepQuality?: number;
  presync: number; sync: number; triggers: string[]; checkins: number; activities: number; capacity: number;
  future: boolean; hasData: boolean; hrStandDelta?: number; spo2?: number; period?: boolean; symptoms: Record<string, number>;
}
export interface Contribution { key: string; label: string; points: number; max: number; text: string; missing?: boolean }
export interface RiskResult {
  t: number; index: number; contributions: Contribution[]; quality: number; qualityLabel: string;
  uncertainty: number; color: string; future: boolean; daysAhead: number;
}
export interface ForecastDay { key: string; t: number; eMorning: number; eMin: number; lp: number; capacity: number; risk: RiskResult; events: string[] }
export interface EngineResult {
  start: number; now: number; hours: HourState[]; days: DaySummary[]; dayMap: Map<string, DaySummary>;
  current: { e: Dims; overall: number; capacityToday: number; usedToday: number; load: Record<string, number>; regen: { label: string; color: string; text: string } };
  risk: RiskResult; riskYesterday?: RiskResult; riskDelta: { label: string; diff: number }[];
  forecast: ForecastDay[]; symBaseline: number; symBaselineKnown: boolean; routineLP: number; typicalMorning: number;
  retroRisk: Map<string, RiskResult>; segments: Segment[]; activeTriggers: string[];
}

export interface SimOptions { extraSegments?: Segment[]; removedEvents?: Set<string>; removedActivities?: Set<string>; restDays?: Set<string>; horizon?: number; noRetro?: boolean }

function emptyDims(v = 0): Dims { return { phys: v, ortho: v, cog: v, emo: v }; }

export function qualityLabel(q: number) { return q < 0.3 ? 'unzureichend' : q < 0.55 ? 'gering' : q < 0.8 ? 'mittel' : 'gut'; }
export function riskColor(index: number, q: number) {
  if (q < 0.3) return 'grey';
  return index < 25 ? 'green' : index < 50 ? 'yellow' : index < 70 ? 'orange' : 'red';
}
export const COLOR_LABEL: Record<string, string> = { green: 'gering', yellow: 'erhöht', orange: 'deutlich erhöht', red: 'sehr hoch', grey: 'zu wenig Daten' };
export function energyColor(e: number, q = 1) { if (q < 0.3) return 'grey'; return e >= 65 ? 'green' : e >= 45 ? 'yellow' : e >= 25 ? 'orange' : 'red'; }

export function run(data: Data, now: number, opt: SimOptions = {}): EngineResult {
  const s = data.settings;
  const horizon = opt.horizon ?? 7;
  const today = dayStart(now);
  // Geplante, noch nicht stattgefundene Aktivitäten zählen nicht als Verlaufsdaten
  const realActs = data.activities.filter(a => a.start <= now && !unconfirmed(a, now));
  const stamps = [...realActs.map(a => a.start), ...data.checkins.map(c => c.ts), ...data.standtests.map(x => x.ts)];
  const first = stamps.length ? Math.min(...stamps) : today - 7 * DAY;
  const start = stamps.length ? Math.max(today - 120 * DAY, dayStart(first) - DAY) : today - DAY;
  const end = addDays(today, horizon + 1);
  const H = Math.round((end - start) / HOUR);
  const hIdx = (t: number) => Math.floor((t - start) / HOUR);
  const nowH = hIdx(now);

  // ---------- Segmente ----------
  const typeMap = new Map(data.types.map(t => [t.id, t]));
  const segs: Segment[] = [];
  for (const a of data.activities) if (a.start + a.durationMin * 60000 >= start && a.start < end && !opt.removedActivities?.has(a.id)) segs.push(...activitySegments(a, typeMap.get(a.typeId), s.triggerWeights));
  for (const e of data.events) {
    if (!eventCounts(e) || opt.removedEvents?.has(e.id) || e.start < start || e.start >= end) continue;
    segs.push(...eventSegments(e, data.types));
  }
  if (opt.extraSegments) segs.push(...opt.extraSegments);

  // Übliche, nicht einzeln geplante Alltagsbelastung für zukünftige Stunden
  const loggedPerDay = new Map<string, number>();
  for (const g of segs) if (g.start < now && !g.source.startsWith('x:')) loggedPerDay.set(dayKey(g.start), (loggedPerDay.get(dayKey(g.start)) || 0) + g.lp);
  const recentDays = [...loggedPerDay.entries()].filter(([k]) => { const t = dayStart(new Date(k + 'T12:00').getTime()); return t >= today - 14 * DAY && t < today; }).map(([, v]) => v);
  const routineLP = recentDays.length >= 3 ? median(recentDays) * 0.85 : 25;
  const avgShares = (() => { const acc = emptyDims(); let w = 0; for (const g of segs) if (g.start < now) { for (const d of DIMS) acc[d] += g.shares[d] * g.lp; w += g.lp; } return w > 0 ? sharesOf(acc) : { phys: 0.3, ortho: 0.3, cog: 0.25, emo: 0.15 }; })();
  for (let d = 0; d <= horizon; d++) {
    const ds = addDays(today, d); const k = dayKey(ds);
    const rest = opt.restDays?.has(k);
    // Einzeln Geplantes (Termine, geplante Aktivitäten) ersetzt einen Teil des üblichen Alltags
    const plannedThatDay = segs.filter(g => g.start >= Math.max(ds, now) && g.start < addDays(ds, 1) && (g.source.startsWith('e:') || g.source.startsWith('a:'))).reduce((a, g) => a + g.lp, 0);
    let amount = routineLP * (rest ? 0.4 : 1) - (d === 0 ? (loggedPerDay.get(k) || 0) : 0) - plannedThatDay * 0.3;
    const from = Math.max(ds + 9 * HOUR, d === 0 ? now : 0), to = ds + 21 * HOUR;
    if (to <= from) continue;
    amount *= (to - from) / (12 * HOUR);
    if (amount > 0) segs.push({ start: from, end: to, lp: amount, shares: avgShares, intensity: 2, position: 'wechselnd', restRate: 0, source: 'routine', label: 'Üblicher Alltag (geschätzt)', tags: [] });
    if (rest) segs.push({ start: ds + 13 * HOUR, end: ds + 17 * HOUR, lp: 0, shares: avgShares, intensity: 0, position: 'liegend', restRate: 2.5, source: 'x:rest', label: 'Ruhetag: Liegen', tags: ['ruhe'] });
  }

  // ---------- Stundenraster ----------
  const lpH = new Float64Array(H), restH = new Float64Array(H), covH = new Float64Array(H);
  const lpDimH: Dims[] = Array.from({ length: H }, () => emptyDims());
  const afterH = new Float64Array(H);
  for (const g of segs) {
    const dur = Math.max(60000, g.end - g.start);
    for (let h = Math.max(0, hIdx(g.start)); h <= Math.min(H - 1, hIdx(g.end - 1)); h++) {
      const hs = start + h * HOUR; const ov = Math.max(0, Math.min(g.end, hs + HOUR) - Math.max(g.start, hs));
      const f = ov / dur; const lp = g.lp * f;
      lpH[h] += lp; for (const d of DIMS) lpDimH[h][d] += lp * g.shares[d];
      covH[h] += ov / HOUR;
      if (g.restRate > 0) restH[h] += g.restRate * (ov / HOUR);
      if (g.aftereffect) afterH[h] += lp * 0.15 * g.aftereffect;
    }
  }

  // ---------- Check-ins je Tag/Stunde ----------
  const ckByHour = new Map<number, CheckIn[]>();
  const ckByDay = new Map<string, CheckIn[]>();
  for (const c of data.checkins) {
    const h = hIdx(c.ts); if (h >= 0 && h < H) { if (!ckByHour.has(h)) ckByHour.set(h, []); ckByHour.get(h)!.push(c); }
    const k = dayKey(c.ts); if (!ckByDay.has(k)) ckByDay.set(k, []); ckByDay.get(k)!.push(c);
  }
  const core = s.coreSymptoms;
  // persönliches Normalniveau (Median der Tagesmittel der letzten 28 Tage vor heute)
  const dayMeans: number[] = [];
  for (const [k, cs] of ckByDay) {
    const t = new Date(k + 'T12:00').getTime();
    if (t < today && t >= today - 28 * DAY) { const v = cs.map(c => checkinCore(c, core)).filter(isNum); if (v.length) dayMeans.push(mean(v)); }
  }
  const symBaselineKnown = dayMeans.length >= 5;
  const symBaseline = symBaselineKnown ? median(dayMeans) : 3;

  // ---------- Trigger je Tag ----------
  const tagsByDay = new Map<string, Set<string>>();
  for (const g of segs) if (g.tags.length) { const k = dayKey(g.start); if (!tagsByDay.has(k)) tagsByDay.set(k, new Set()); g.tags.forEach(t => tagsByDay.get(k)!.add(t)); }
  const medDays = data.meds.map(m => m.ts);
  function triggersOfDay(k: string, t: number): string[] {
    const set = new Set<string>();
    for (const c of ckByDay.get(k) || []) {
      c.triggers.forEach(x => set.add(x));
      if (isNum(c.fluidsL) && c.fluidsL < 1.5) set.add('wenigTrinken');
      if (c.food === 'wenig') set.add('wenigEssen');
      if (c.electrolytes === false) set.add('keineElektrolyte');
      if (c.period && s.cycleTracking) set.add('periode');
      if ((isNum(c.sleepHours) && c.sleepHours < 6) || (isNum(c.sleepQuality) && c.sleepQuality <= 3)) set.add('schlafmangel');
    }
    for (const x of tagsByDay.get(k) || []) if (['warmDuschen', 'stehen', 'sitzen', 'treppen', 'hitze', 'koffein', 'energy', 'alkohol', 'grosseMahlzeit', 'fastfood', 'zucker', 'salz', 'elektrolyte'].includes(x)) set.add(x);
    if (set.has('elektrolyte')) set.delete('keineElektrolyte');
    if (medDays.some(m => m <= t + DAY && m > t - 7 * DAY)) set.add('medikation');
    return [...set];
  }

  // ---------- Schlaf ----------
  const sleepHours = new Map<string, { hrs: number; q: number; known: boolean }>();
  for (const [k, cs] of ckByDay) {
    const m = cs.filter(c => isNum(c.sleepHours) || isNum(c.sleepQuality)).sort((a, b) => a.ts - b.ts)[0];
    if (m) sleepHours.set(k, { hrs: m.sleepHours ?? 7, q: m.sleepQuality ?? 5, known: true });
  }
  const windowLen = ((s.sleepEnd - s.sleepStart) + 24) % 24 || 8;

  // ---------- Simulation ----------
  const E = emptyDims(START_E);
  const hours: HourState[] = new Array(H);
  const deferred = new Float64Array(H + 96);
  const dayCap = new Map<string, number>();
  const dayLP = new Map<string, number>();
  const dayTrig = new Map<string, string[]>();
  let lastCeil: { at: number; c: Dims } | null = null;
  let curCap = s.baseCapacity;
  let recFactor = 1;
  const lpPrefix = new Float64Array(H + 1);
  for (let h = 0; h < H; h++) lpPrefix[h + 1] = lpPrefix[h] + lpH[h];

  for (let h = 0; h < H; h++) {
    const t = start + h * HOUR; const hr = new Date(t).getHours(); const k = dayKey(t); const ds = dayStart(t);
    if (hr === 0) {
      const trig = triggersOfDay(k, t); dayTrig.set(k, trig);
      recFactor = 1;
      let prot = 1;
      for (const x of trig) {
        const def = TRIGGERS.find(y => y.key === x);
        if (def?.recovery) recFactor *= 1 - 0.06 * (s.triggerWeights[x] ?? def.w ?? 1);
        if (def?.protective) prot *= 1 + 0.03 * clamp(s.triggerWeights[x] ?? 1, 0, 2.5); // entlastend, z. B. Salz/Elektrolyte
      }
      recFactor = clamp(recFactor * Math.min(prot, 1.08), 0.4, 1.08);
    }
    // Tageskapazität beim Aufwachen festlegen
    if (hr === s.sleepEnd || !dayCap.has(k)) {
      const ov = overallOf(E);
      let symF = 1;
      const morning = (ckByDay.get(k) || []).filter(c => new Date(c.ts).getHours() < 13).map(c => checkinCore(c, core)).filter(isNum);
      if (morning.length) symF = clamp(1 - (mean(morning) - symBaseline) * 0.08, 0.4, 1.2);
      curCap = s.baseCapacity * clamp(ov / 70, 0.25, 1.3) * symF;
      dayCap.set(k, curCap);
    }
    // Erholung
    const inWindow = ((hr - s.sleepStart + 24) % 24) < windowLen;
    let rate: number;
    if (inWindow) {
      const wakeKey = hr >= s.sleepEnd ? dayKey(t + DAY) : k;
      const sl = sleepHours.get(wakeKey) || { hrs: windowLen, q: 5, known: false };
      const hoursBeforeWake = (s.sleepEnd - hr + 24) % 24; // 1..windowLen
      const asleep = hoursBeforeWake <= sl.hrs;
      rate = asleep ? R_SLEEP * (0.4 + 0.08 * sl.q) : R_BED;
      if (covH[h] > 0.3 && lpH[h] > 0.5) rate *= 0.3; // nachts aktiv
    } else {
      const cov = Math.min(1, covH[h]);
      rate = restH[h] > 0 ? restH[h] + R_IDLE * Math.max(0, 1 - cov) : R_IDLE * Math.max(0, 1 - cov);
    }
    const l72 = lpPrefix[h + 1] - lpPrefix[Math.max(0, h - 71)];
    const ratio72 = l72 / (3 * Math.max(10, curCap));
    const debt = 1 / (1 + 0.5 * Math.max(0, ratio72 - 1));
    rate *= recFactor * debt;
    const defNow = deferred[h];
    for (const d of DIMS) {
      E[d] += rate * clamp((100 - E[d]) / 50, 0, 1.2);
      E[d] -= lpDimH[h][d] * K_DRAIN;
    }
    if (defNow > 0) { E.phys -= defNow * 1.6; E.ortho -= defNow * 0.8; E.cog -= defNow * 1.0; E.emo -= defNow * 0.6; }
    // Rückmeldungen aus Check-ins (nur Vergangenheit)
    const cks = ckByHour.get(h);
    if (cks && t <= now) {
      for (const c of cks) {
        const sv = (keys: string[]) => { const v = keys.map(x => c.symptoms[x]).filter(isNum); return v.length ? Math.max(...v) : undefined; };
        const cm = checkinCore(c, core);
        const ceil = emptyDims(100);
        const cP = sv(['erschoepfung', 'muskelschwaeche']); if (isNum(cP)) ceil.phys = 100 - 7 * cP;
        const cO = sv(['schwindel', 'herzrasen', 'benommenheit']); if (isNum(cO)) ceil.ortho = 100 - 7 * cO;
        const cC = sv(['brainfog', 'konzentration']); if (isNum(cC)) ceil.cog = 100 - 7 * cC;
        if (isNum(cm)) { for (const d of DIMS) ceil[d] = Math.min(ceil[d], 100 - 5 * cm); }
        lastCeil = { at: t, c: ceil };
        if (isNum(c.capacity)) { const delta = (c.capacity * 10 - overallOf(E)) * 0.35; for (const d of DIMS) E[d] += delta; }
      }
    }
    // Die Obergrenze aus dem letzten Check-in gilt bis zum nächsten Check-in (max. 7 Tage) und lockert sich erst nach 12 h langsam (+0,25/h) –
    // so steigt die Energie ohne neue Rückmeldung nicht ungebremst an.
    if (lastCeil && t - lastCeil.at < 7 * DAY) { const relax = Math.max(0, (t - lastCeil.at) / HOUR - 12) * 0.25; for (const d of DIMS) { const c = lastCeil.c[d] + relax; if (E[d] > c) E[d] -= (E[d] - c) * 0.5; } }
    for (const d of DIMS) E[d] = clamp(E[d], 0, 100);
    hours[h] = { t, e: { ...E }, overall: overallOf(E), lp: lpH[h], rec: rate, deferred: defNow, future: t > now };
    // Tagesende: zeitverzögerte Nachwirkungen einplanen
    if (hr === 23) {
      const dl = lpPrefix[h + 1] - lpPrefix[Math.max(0, hIdx(ds))];
      dayLP.set(k, dl);
      const cap = dayCap.get(k) || s.baseCapacity;
      const after = afterH.slice(hIdx(ds), h + 1).reduce((a, b) => a + b, 0);
      const excess = Math.max(0, dl - cap);
      const total = excess * s.pemSensitivity * 0.6 + after;
      if (total > 0) {
        const from = hIdx(ds) + 24 * Math.max(1, s.lagDays) + 8; // Tag + lag, ab ca. 8 Uhr
        for (let i = 0; i < 16; i++) if (from + i < deferred.length) deferred[from + i] += total / 16;
      }
    }
  }

  // ---------- Tageszusammenfassungen ----------
  const days: DaySummary[] = [];
  for (let ds = dayStart(start); ds < end; ds = addDays(ds, 1)) {
    const k = dayKey(ds); const h0 = hIdx(ds);
    const hs = hours.slice(Math.max(0, h0), Math.min(H, h0 + 24)).filter(Boolean);
    if (!hs.length) continue;
    const at = (hh: number) => hs.find(x => new Date(x.t).getHours() === hh) || hs[hs.length - 1];
    const lpD = emptyDims(); for (let h = Math.max(0, h0); h < Math.min(H, h0 + 24); h++) for (const d of DIMS) lpD[d] += lpDimH[h][d];
    const cs = ckByDay.get(k) || [];
    const cores = cs.map(c => checkinCore(c, core)).filter(isNum);
    const fat = cs.map(c => c.symptoms.erschoepfung).filter(isNum);
    const caps = cs.map(c => c.capacity).filter(isNum);
    const sl = cs.find(c => isNum(c.sleepHours));
    const slq = cs.find(c => isNum(c.sleepQuality));
    const symAgg: Record<string, number[]> = {};
    cs.forEach(c => Object.entries(c.symptoms).forEach(([kk, v]) => { if (isNum(v)) (symAgg[kk] ||= []).push(v); }));
    const tests = data.standtests.filter(x => dayKey(x.ts) === k && isNum(x.lying));
    const deltas = tests.map(x => Math.max(...[x.m1, x.m3, x.m5, x.m10].filter(isNum) as number[]) - (x.lying as number)).filter(v => Number.isFinite(v));
    const spo = [...cs.map(c => c.spo2), ...tests.map(x => x.spo2Stand)].filter(isNum);
    const wakeH = at(Math.min(23, s.sleepEnd + 1));
    days.push({
      key: k, t: ds, lp: dayLP.get(k) ?? hs.reduce((a, x) => a + x.lp, 0), lpDims: lpD,
      eMorning: wakeH.overall, eMorningDims: wakeH.e, eEvening: at(20).overall, eMin: Math.min(...hs.map(x => x.overall)),
      symMean: cores.length ? mean(cores) : undefined, symMax: cores.length ? Math.max(...cores) : undefined,
      fatigue: fat.length ? mean(fat) : undefined, capacityRated: caps.length ? mean(caps) : undefined,
      sleepHours: sl?.sleepHours, sleepQuality: slq?.sleepQuality,
      presync: cs.reduce((a, c) => a + (c.presyncope || 0), 0), sync: cs.reduce((a, c) => a + (c.syncope || 0), 0),
      triggers: dayTrig.get(k) || [], checkins: cs.length, activities: realActs.filter(a => dayKey(a.start) === k).length,
      capacity: dayCap.get(k) || s.baseCapacity, future: ds > now, hasData: cs.length > 0 || realActs.some(a => dayKey(a.start) === k), hrStandDelta: deltas.length ? Math.max(...deltas) : undefined,
      spo2: spo.length ? Math.min(...spo) : undefined, period: cs.some(c => c.period),
      symptoms: Object.fromEntries(Object.entries(symAgg).map(([kk, v]) => [kk, mean(v)])),
    });
  }
  const dayMap = new Map(days.map(d => [d.key, d]));

  // ---------- Risiko ----------
  const lpWin = (t: number, hrs: number) => { const h = Math.min(H, hIdx(t) + 1); return lpPrefix[h] - lpPrefix[Math.max(0, h - hrs)]; };
  const priorHr = (() => {
    // Medianwerte für Puls-Vergleiche
    const tests = data.standtests.filter(x => isNum(x.lying)).map(x => ({ t: x.ts, d: Math.max(...[x.m1, x.m3, x.m5, x.m10].filter(isNum) as number[]) - (x.lying as number) })).filter(x => Number.isFinite(x.d));
    return tests;
  })();

  function riskAt(t: number): RiskResult {
    const k = dayKey(t); const cap = Math.max(10, dayCap.get(k) || s.baseCapacity);
    const daysAhead = Math.max(0, Math.round((dayStart(t) - today) / DAY));
    const future = t > now + HOUR;
    const hs = hours[Math.min(H - 1, Math.max(0, hIdx(t)))];
    const C: Contribution[] = [];
    const add = (key: string, max: number, frac: number, text: string, missing = false) => {
      const w = s.riskWeights[key] ?? 1;
      C.push({ key, label: RISK_LABELS[key], points: round(clamp(frac) * max * w, 1), max: round(max * w, 1), text, missing });
    };
    const l6 = lpWin(t, 6), l12 = lpWin(t, 12), l24 = lpWin(t, 24), l48 = lpWin(t, 48), l72 = lpWin(t, 72);
    const rA = Math.max(l6 / (0.45 * cap), l12 / (0.7 * cap));
    const x = (v: number) => `${String(round(v, 1)).replace('.', ',')}×`;
    add('akut', 10, (rA - 0.8) / 0.8, `${x(l12 / cap)} deines verträglichen Tagespensums`);
    const r24 = l24 / cap;
    add('last24', 18, (r24 - 0.8) / 0.7, `${x(r24)} deines verträglichen Tagespensums`);
    const r72 = Math.max(l48 / (2 * cap), l72 / (3 * cap));
    add('last72', 15, (r72 - 0.8) / 0.6, `${x(r72)} des Verträglichen für 3 Tage`);
    let over = 0;
    for (let i = 0; i < 7; i++) {
      const dd = dayMap.get(dayKey(addDays(dayStart(t), -i))); if (!dd) continue;
      // für den laufenden Tag nur die bisherige (nicht die geschätzte) Belastung zählen
      const lpD = i === 0 ? lpPrefix[Math.min(H, hIdx(t) + 1)] - lpPrefix[Math.max(0, hIdx(dd.t))] : dd.lp;
      if (lpD > dd.capacity * 1.05) over++;
    }
    add('ueberschreitung', 10, over >= 2 ? Math.min(over, 4) / 4 : over * 0.2, over ? `An ${over} der letzten 7 Tage über der geschätzten Grenze` : 'Keine Überschreitung in 7 Tagen');
    add('energie', 15, (55 - hs.overall) / 40, `Tagesakku ${round(hs.overall)} %`);
    // Symptome
    let symD: number | undefined; let symMissing = false; let symAge = 0;
    if (!future) {
      const recent = data.checkins.filter(c => c.ts <= t && c.ts > t - 24 * HOUR).map(c => checkinCore(c, core)).filter(isNum);
      const recent2 = recent.length ? recent : data.checkins.filter(c => c.ts <= t && c.ts > t - 48 * HOUR).map(c => checkinCore(c, core)).filter(isNum);
      if (recent2.length) symD = mean(recent2) - symBaseline;
      else {
        // Fehlende Daten ≠ Symptomfreiheit: letzten bekannten Wert (max. 7 Tage alt) vorsichtig fortschreiben
        symMissing = true;
        const last = data.checkins.filter(c => c.ts <= t && c.ts > t - 7 * DAY && isNum(checkinCore(c, core))).sort((a, b) => b.ts - a.ts)[0];
        if (last) { const age = (t - last.ts) / DAY; symD = ((checkinCore(last, core) as number) - symBaseline) * Math.pow(0.85, Math.max(0, age - 1)); symAge = age; }
      }
    } else {
      const last = data.checkins.filter(c => c.ts <= now && c.ts > now - 72 * HOUR).map(c => checkinCore(c, core)).filter(isNum);
      symD = last.length ? (mean(last) - symBaseline) * Math.pow(0.6, daysAhead) : undefined; symMissing = !last.length;
    }
    add('symptome', 20, isNum(symD) ? symD / 4 : 0, isNum(symD) ? `${symD >= 0 ? '+' : ''}${round(symD, 1)} gegenüber deinem Normalniveau (${round(symBaseline, 1)})${symBaselineKnown ? '' : ' – Normalniveau noch geschätzt'}${symMissing && !future ? ` – letzter Check-in vor ${round(symAge, 1)} Tagen, Wert wird vorsichtig fortgeschrieben` : ''}` : 'Keine aktuellen Symptomdaten – das erhöht die Unsicherheit, bedeutet aber nicht Symptomfreiheit', symMissing);
    // Erschöpfungstrend
    const fs: number[] = []; for (let i = 3; i >= 0; i--) { const dd = dayMap.get(dayKey(addDays(dayStart(t), -i))); if (dd && isNum(dd.fatigue) && !dd.future) fs.push(dd.fatigue); }
    let rising = 0; for (let i = 1; i < fs.length; i++) if (fs[i] > fs[i - 1] + 0.2) rising++; else rising = 0;
    add('erschoepfungTrend', 7, fs.length >= 3 ? (rising >= 2 ? 1 : rising === 1 && fs[fs.length - 1] - fs[0] > 1 ? 0.5 : 0) : 0, fs.length >= 3 ? (rising >= 2 ? 'Erschöpfung ist mehrere Tage in Folge gestiegen' : 'Kein anhaltender Anstieg') : 'Zu wenige Tage mit Erschöpfungswert', fs.length < 3);
    // Puls
    const recentT = priorHr.filter(x => x.t <= t && x.t > t - 72 * HOUR);
    const earlier = priorHr.filter(x => x.t <= t - 72 * HOUR).map(x => x.d);
    let pulsFrac = 0, pulsText = 'Kein aktueller Stehtest';
    if (recentT.length && earlier.length >= 3) { const diff = Math.max(...recentT.map(x => x.d)) - median(earlier); pulsFrac = (diff - 4) / 12; pulsText = `Pulsanstieg im Stehen ${diff >= 0 ? '+' : ''}${round(diff)} /min gegenüber deinem Median`; }
    else if (recentT.length) pulsText = 'Stehtest vorhanden, aber noch zu wenige Vergleichswerte';
    const hrActs = data.activities.filter(a => isNum(a.hrAvg) && a.start <= t && a.start > t - 72 * HOUR);
    for (const a of hrActs) {
      const prev = data.activities.filter(b => b.typeId === a.typeId && isNum(b.hrAvg) && b.start < a.start - DAY).map(b => b.hrAvg as number);
      if (prev.length >= 3) { const diff = (a.hrAvg as number) - median(prev); const f = (diff - 6) / 12; if (f > pulsFrac) { pulsFrac = f; pulsText = `Puls bei „${a.name}“ ${round(diff)} /min über deinem üblichen Wert`; } }
    }
    add('puls', 6, pulsFrac, pulsText, !recentT.length && !hrActs.length);
    // Präsynkopen
    const cnt = (from: number, to: number, f: 'presyncope' | 'syncope') => data.checkins.filter(c => c.ts > from && c.ts <= to).reduce((a, c) => a + (c[f] || 0), 0);
    const p72 = cnt(t - 72 * HOUR, t, 'presyncope'); const pPrior = cnt(t - 17 * DAY, t - 72 * HOUR, 'presyncope') / 14 * 3;
    const sy = cnt(t - 72 * HOUR, t, 'syncope');
    add('praesynkopen', 8, (p72 - pPrior - 0.5) / 4 + sy * 0.5, `${p72} Präsynkopen in 72 h (üblich ≈ ${round(pPrior, 1)})${sy ? `, ${sy} Synkope(n)` : ''}`);
    // Trigger
    const trig = new Set<string>([...(dayTrig.get(k) || []), ...(dayTrig.get(dayKey(t - DAY)) || [])]);
    if (over >= 2) trig.add('mehrereTage');
    const ACT_TRIG = ['warmDuschen', 'stehen', 'sitzen', 'treppen', 'grosseMahlzeit'];
    const PROT = new Set(TRIGGERS.filter(x => x.protective).map(x => x.key));
    const neg = [...trig].filter(x => !PROT.has(x));
    // Aktivitätsbezogene Trigger stecken schon in den Belastungspunkten → nur halb gewichtet; entlastende zählen nicht als Trigger
    const tScore = neg.reduce((a, x) => a + (s.triggerWeights[x] ?? 1) * (ACT_TRIG.includes(x) ? 0.5 : 1), 0);
    add('trigger', 12, (tScore - 1) / 4, neg.length ? neg.map(trigLabel).join(', ') : 'Keine Trigger erfasst');
    // Nachwirkungen
    let pend = 0; for (let i = hIdx(t); i < Math.min(deferred.length, hIdx(t) + 24); i++) pend += deferred[i];
    add('nachwirkung', 8, pend / 20, pend > 0.5 ? `Geschätzte verzögerte Nachwirkung ≈ ${round(pend)} % Akku in den nächsten 24 h` : 'Keine ausstehenden Nachwirkungen erwartet');
    // Verschlechterung trotz Ruhe
    add('trotzRuhe', 6, isNum(symD) && l48 < 0.6 * 2 * cap && symD >= 1.5 ? 1 : 0, isNum(symD) && l48 < 0.6 * 2 * cap && symD >= 1.5 ? 'Symptome erhöht, obwohl die Belastung niedrig war' : '—');
    // Belastbarkeit sinkt
    const cr = (from: number, to: number) => data.checkins.filter(c => c.ts > from && c.ts <= to && isNum(c.capacity)).map(c => c.capacity as number);
    const c3 = cr(t - 3 * DAY, t), c7 = cr(t - 10 * DAY, t - 3 * DAY);
    const cdiff = c3.length && c7.length >= 2 ? mean(c3) - mean(c7) : 0;
    add('belastbarkeitSinkt', 5, -cdiff / 3, c3.length && c7.length >= 2 ? `Selbst eingeschätzte Belastbarkeit ${cdiff >= 0 ? '+' : ''}${round(cdiff, 1)} gegenüber der Vorwoche` : 'Zu wenige Einschätzungen', !(c3.length && c7.length >= 2));
    // Erholungszeiten
    let rf = 0; let rText = 'Keine auffällig langen Erholungszeiten';
    for (const a of data.activities.filter(a => isNum(a.recoveryMin) && a.start <= t && a.start > t - 7 * DAY)) {
      const prev = data.activities.filter(b => b.typeId === a.typeId && isNum(b.recoveryMin) && b.start < t - 7 * DAY).map(b => b.recoveryMin as number);
      if (prev.length >= 2) { const r = (a.recoveryMin as number) / Math.max(5, median(prev)); if (r > 1.5 && (r - 1.5) / 1.5 > rf) { rf = (r - 1.5) / 1.5; rText = `Erholung nach „${a.name}“ dauerte ${round(r, 1)}× so lange wie üblich`; } }
    }
    add('erholungLaenger', 4, rf, rText);

    const index = round(clamp(C.reduce((a, c) => a + c.points, 0), 0, 100));
    // Datenqualität
    const ck7 = data.checkins.filter(c => c.ts <= Math.min(t, now) && c.ts > Math.min(t, now) - 7 * DAY).length;
    const actDays = new Set(realActs.filter(a => a.start <= Math.min(t, now) && a.start > Math.min(t, now) - 7 * DAY).map(a => dayKey(a.start))).size;
    const hist = stamps.length ? (Math.min(t, now) - Math.min(...stamps)) / DAY : 0;
    const ref = Math.min(t, now);
    const lastCk = Math.max(0, ...data.checkins.filter(c => c.ts <= ref).map(c => c.ts));
    const sinceCk = (ref - lastCk) / HOUR;
    const recency = sinceCk <= 30 ? 1 : sinceCk <= 48 ? 0.5 : 0;
    let q = 0.3 * Math.min(1, ck7 / 7) + 0.25 * Math.min(1, actDays / 5) + 0.2 * clamp(hist / 21) + 0.25 * recency;
    if (sinceCk > 72) q = Math.min(q, 0.28); // ohne Check-in seit 3 Tagen: unzureichend (grau)
    if (future) q *= Math.pow(0.93, daysAhead);
    const uncertainty = Math.min(45, round(8 + (1 - q) * 30 + daysAhead * 4));
    C.sort((a, b) => b.points - a.points);
    return { t, index, contributions: C, quality: q, qualityLabel: qualityLabel(q), uncertainty, color: riskColor(index, q), future, daysAhead };
  }

  const risk = riskAt(now);
  const riskYesterday = now - DAY > start + 3 * DAY ? riskAt(now - DAY) : undefined;
  const riskDelta = riskYesterday ? RISK_KEYS.map(key => {
    const a = risk.contributions.find(c => c.key === key)?.points || 0; const b = riskYesterday.contributions.find(c => c.key === key)?.points || 0;
    return { label: RISK_LABELS[key], diff: round(a - b, 1) };
  }).filter(x => Math.abs(x.diff) >= 1.5).sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff)) : [];

  const retroRisk = new Map<string, RiskResult>();
  if (!opt.noRetro) for (const d of days) if (!d.future && d.t >= start + 3 * DAY) retroRisk.set(d.key, riskAt(Math.min(now, d.t + 20 * HOUR)));

  const forecast: ForecastDay[] = [];
  for (let i = 0; i < horizon; i++) {
    const ds = addDays(today, i); const k = dayKey(ds); const d = dayMap.get(k)!;
    const r = i === 0 ? (() => { const later = riskAt(Math.max(now, ds + 20 * HOUR)); return later.index > risk.index ? later : risk; })() : riskAt(ds + 18 * HOUR);
    const evs = data.events.filter(e => eventCounts(e) && !opt.removedEvents?.has(e.id) && dayKey(e.start) === k).map(e => e.title);
    forecast.push({ key: k, t: ds, eMorning: i === 0 ? d.eMorning : d.eMorning, eMin: d.eMin, lp: d.lp, capacity: d.capacity, risk: r, events: evs });
  }

  // aktueller Zustand
  const cur = hours[Math.min(H - 1, nowH)];
  const capToday = dayCap.get(dayKey(now)) || s.baseCapacity;
  const usedToday = lpPrefix[Math.min(H, nowH + 1)] - lpPrefix[Math.max(0, hIdx(today))];
  const load = { h24: lpWin(now, 24), h48: lpWin(now, 48), h72: lpWin(now, 72) };
  let pend = 0; for (let i = nowH; i < Math.min(deferred.length, nowH + 36); i++) pend += deferred[i];
  const mornings = days.filter(d => !d.future && d.hasData && d.t < today && d.t >= today - 14 * DAY).map(d => d.eMorning);
  const typical = mornings.length >= 3 ? median(mornings) : 65;
  const todayD = dayMap.get(dayKey(now));
  let regen = { label: 'Weitgehend erholt', color: 'green', text: 'Keine Hinweise auf eine unvollständige Erholung.' };
  if (load.h72 / (3 * capToday) > 1.05) regen = { label: 'Belastung noch nicht ausgeglichen', color: 'orange', text: 'Die letzten drei Tage lagen zusammen über deiner geschätzten Belastbarkeit.' };
  else if (pend > 3) regen = { label: 'Nachwirkungen möglich', color: 'yellow', text: 'Eine frühere Belastung könnte sich zeitverzögert noch bemerkbar machen.' };
  else if (todayD && todayD.eMorning < typical - 10) regen = { label: 'Unvollständige Regeneration', color: 'yellow', text: `Dein Akku lag heute früh bei ${round(todayD.eMorning)} % – sonst meist etwa ${round(typical)} %.` };
  if (risk.quality < 0.3) regen = { label: 'Noch zu wenig Daten', color: 'grey', text: 'Für eine Einschätzung braucht es aktuelle Check-ins und erfasste Aktivitäten.' };

  const PROT_ALL = new Set(TRIGGERS.filter(x => x.protective).map(x => x.key));
  const activeTriggers = [...new Set([...(dayTrig.get(dayKey(now)) || []), ...(dayTrig.get(dayKey(now - DAY)) || [])])].filter(x => !PROT_ALL.has(x));

  return {
    start, now, hours, days, dayMap,
    current: { e: cur.e, overall: cur.overall, capacityToday: capToday, usedToday, load, regen },
    risk, riskYesterday, riskDelta, forecast, symBaseline, symBaselineKnown, routineLP, typicalMorning: typical, retroRisk, segments: segs, activeTriggers,
  };
}

/** Tage bis zur Rückkehr der Morgenenergie auf das Ausgangsniveau nach einem Stichtag (max. Horizont). */
/** Regenerationsdauer eines Szenarios: Tage nach dem Stichtag, bis die Morgenenergie wieder höchstens 3 Punkte
 *  unter dem unveränderten Plan liegt. 0 = kein spürbarer Unterschied. null = nicht innerhalb des Horizonts. */
export function recoveryDays(sim: EngineResult, plan: EngineResult, fromKey: string): number | null {
  const idx = sim.forecast.findIndex(f => f.key === fromKey);
  if (idx < 0) return null;
  let worst = 0;
  for (let i = idx; i < sim.forecast.length; i++) {
    const p = plan.forecast.find(f => f.key === sim.forecast[i].key); if (!p) break;
    const gap = p.eMorning - sim.forecast[i].eMorning; if (gap > worst) worst = gap;
    if (i > idx && gap <= 3) return worst <= 3 ? 0 : i - idx;
  }
  return worst <= 3 ? 0 : null;
}
