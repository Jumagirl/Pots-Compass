// Fiktive Demo-Daten – werden ausschließlich in der getrennten Demo-Datenbank gespeichert.
import type { ActivityEntry, CalEvent, CheckIn, Data, StandTest } from './types';
import { DEFAULT_TYPES, defaultSettings, EVENT_TEMPLATES, SYMPTOMS } from './catalog';
import { activitySegment } from './model/load';
import { addDays, clamp, dayStart, HOUR, round, uid } from './util';

function rng(seed: number) { return () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }; }

export function makeDemo(now = Date.now()): Data {
  const R = rng(42);
  const types = DEFAULT_TYPES.map(t => ({ ...t }));
  const tm = new Map(types.map(t => [t.id, t]));
  const activities: ActivityEntry[] = [], checkins: CheckIn[] = [], standtests: StandTest[] = [];
  const today = dayStart(now);
  const DAYS = 80;
  let carry = 0; let periodDay = -1;
  const heavyDays = new Set([DAYS - 70, DAYS - 52, DAYS - 51, DAYS - 40, DAYS - 39, DAYS - 22, DAYS - 9]);
  for (let i = DAYS; i >= 0; i--) {
    const ds = addDays(today, -i); const isToday = i === 0;
    const add = (typeId: string, h: number, dur: number, extra: Partial<ActivityEntry> = {}) => {
      const t = tm.get(typeId)!; const start = ds + h * HOUR + Math.floor(R() * 30) * 60000;
      if (start > now) return;
      activities.push({ id: uid(), typeId, name: t.name, start, durationMin: dur, position: t.position, ...extra });
    };
    const heavy = heavyDays.has(DAYS - i);
    add('toilette', 8, 5); add('essen', 9, 20); add('handy-liegen', 10, 60); add('essen', 13, 25); add('liegen', 14, 90, { symBefore: 4, symAfter: 3 });
    add(R() > 0.5 ? 'gaming-entspannt' : 'gaming-konz', 16, 60 + Math.floor(R() * 90));
    add('essen', 19, 25); add('tv', 20, 90);
    if (i % 3 === 0) add('duschen-warm', 11, 15, { symBefore: 3, symAfter: 6, energyCost: 9, recoveryMin: 90 });
    if (i % 7 === 2) add('duschen-haare', 11, 20, { symBefore: 3, symAfter: 7, energyCost: 10, recoveryMin: 150, delayed: 'leicht' });
    if (i % 4 === 1) add('kochen', 18, 30, { energyCost: 6 });
    if (heavy) { add('einkaufen', 11, 70, { hrAvg: 128, hrMax: 152, energyCost: 9, recoveryMin: 240, delayed: 'deutlich', symBefore: 3, symAfter: 7 }); add('besuch', 15, 150, { energyCost: 6 }); add('gaming-ranked', 20, 120); }
    if (i % 10 === 5) add('arzt', 10, 120, { hrAvg: 118, energyCost: 8, recoveryMin: 180 });
    // Tagesbelastung (für Symptomsimulation)
    const dayLp = activities.filter(a => a.start >= ds && a.start < addDays(ds, 1)).reduce((s, a) => s + activitySegment(a, tm.get(a.typeId)).lp, 0);
    const over = Math.max(0, dayLp - 50) / 50;
    const crashBoost = carry; carry = carry * 0.5 + over * 5.5;
    const base = 3 + (R() - 0.5) * 1.2;
    const sym = (k: string, add = 0) => clamp(round(base + add + crashBoost * (k === 'erschoepfung' ? 1.2 : 0.9) + (R() - 0.5) * 1.5), 0, 10);
    if ((DAYS - i) % 28 === 3) periodDay = 0;
    const period = periodDay >= 0 && periodDay < 5; if (periodDay >= 0) periodDay++;
    const mkSym = (evening: boolean) => {
      const o: Record<string, number> = {};
      for (const k of ['erschoepfung', 'schwindel', 'herzrasen', 'brainfog', 'kopfdruck', 'krankheitsgefuehl']) o[k] = sym(k, evening ? 0.6 : 0) + (period && k === 'krankheitsgefuehl' ? 1 : 0);
      if (R() > 0.6) o.uebelkeit = sym('uebelkeit', -1);
      return o;
    };
    const mT = ds + 8 * HOUR + 15 * 60000;
    if (mT <= now) checkins.push({ id: uid(), ts: mT, kind: 'morgen', symptoms: mkSym(false), sleepHours: round(6 + R() * 3, 1), sleepQuality: Math.round(4 + R() * 4 - crashBoost), capacity: clamp(Math.round(6 - crashBoost * 1.3 + (R() - 0.5) * 2), 0, 10), triggers: [], warnings: [], period, fluidsL: undefined });
    const eT = ds + 21 * HOUR;
    if (eT <= now && !isToday) {
      const trig: string[] = []; if (R() > 0.8) trig.push('hitze'); if (heavy) trig.push('keinePausen', 'reiz'); if (R() > 0.85) trig.push('stress');
      checkins.push({ id: uid(), ts: eT, kind: 'abend', symptoms: mkSym(true), capacity: clamp(Math.round(5 - crashBoost), 0, 10), presyncope: crashBoost > 1.5 ? 2 : R() > 0.8 ? 1 : 0, syncope: 0, fluidsL: round(1.2 + R() * 1.6, 1), food: R() > 0.85 ? 'wenig' : 'ausreichend', electrolytes: R() > 0.3, triggers: trig, warnings: [], period });
    }
    if (i % 5 === 0 && mT <= now) { const l = 62 + Math.round(R() * 6); const inc = 30 + Math.round(R() * 10 + crashBoost * 6); standtests.push({ id: uid(), ts: ds + 9 * HOUR, lying: l, m1: l + inc - 8, m3: l + inc - 3, m5: l + inc, m10: l + inc + 2, spo2Lying: 98, spo2Stand: 97, symptoms: Math.round(3 + crashBoost) }); }
  }
  const ev = (dayOffset: number, h: number, kind: CalEvent['kind'], title: string): CalEvent => ({ id: uid(), title, kind, start: addDays(today, dayOffset) + h * HOUR, status: 'geplant', ...EVENT_TEMPLATES[kind] } as CalEvent);
  const wedOffset = ((3 - new Date(today).getDay() + 7) % 7) || 7;
  const events: CalEvent[] = [
    ev(wedOffset, 10, 'Arzttermin', 'Kardiologie'),
    ev(1, 11, 'Einkauf', 'Wocheneinkauf'),
    ev(wedOffset + 1, 15, 'Betreuungstermin', 'Betreuung'),
    ev(4, 19, 'Gaming', 'Gaming-Abend mit Freunden'),
  ];
  const settings = { ...defaultSettings(), onboarded: true, lastBackup: now };
  return { types, activities, checkins, standtests, crashes: [], events, meds: [{ id: uid(), ts: addDays(today, -20), name: 'Beispielmedikament', change: 'Neu begonnen (fiktiv)' }], adjustments: [], snapshots: [], settings };
}
export const ALL_SYMPTOMS = SYMPTOMS;
