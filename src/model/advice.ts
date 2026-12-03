// Handlungsempfehlungen, Frühwarnzeichen und Sicherheitshinweise.
import type { Data } from '../types';
import type { EngineResult } from './engine';
import type { Insights } from './learning';
import { eventCounts, eventLP } from './load';
import { WARNINGS } from '../catalog';
import { addDays, DAY, dayKey, dayStart, HOUR, isNum, relDay, round } from '../util';

export interface Advice { level: 'info' | 'hinweis' | 'wichtig'; text: string; why?: string }

export function recommendations(data: Data, r: EngineResult, ins?: Insights): Advice[] {
  const out: Advice[] = []; const s = data.settings;
  if (r.risk.quality < 0.3) out.push({ level: 'info', text: 'Deine aktuellen Daten reichen noch nicht für eine zuverlässige Prognose aus.', why: 'Mit täglichen Check-ins und ein paar erfassten Aktivitäten wird die Einschätzung genauer.' });
  // Erschöpfung seit mehreren Tagen erhöht
  let streak = 0;
  for (let i = 0; i < 7; i++) { const d = r.dayMap.get(dayKey(addDays(dayStart(r.now), -i))); if (d && isNum(d.fatigue) && d.fatigue >= Math.max(5, r.symBaseline + 1.5)) streak++; else if (i > 0) break; }
  if (streak >= 3) out.push({ level: 'hinweis', text: `Deine Erschöpfung ist seit ${streak} Tagen erhöht.`, why: 'Vielleicht passt heute eher ein ruhigerer Tag mit Pausen im Liegen.' });
  if (r.current.regen.color !== 'grey' && r.current.regen.label !== 'Weitgehend erholt') out.push({ level: 'hinweis', text: 'Du hast dich von der Belastung der letzten Tage möglicherweise noch nicht vollständig erholt.', why: r.current.regen.text });
  // Heute schon viel
  const usedPct = r.current.usedToday / Math.max(1, r.current.capacityToday);
  if (usedPct > 0.85) out.push({ level: 'hinweis', text: `Heute hast du schon etwa ${round(usedPct * 100)} % deiner geschätzten Tagesbelastbarkeit genutzt.`, why: 'Weitere anstrengende Tätigkeiten könnten heute eher zu viel werden. Leichte Dinge bleiben gut möglich.' });
  // Trigger-Zusammenhänge aus eigenen Daten
  if (ins) {
    const top = ins.triggerEffects.filter(t => t.delta >= 0.8 && t.n >= 3).slice(0, 2);
    if (top.length) out.push({ level: 'info', text: `${top.map(t => t.label).join(' und ')} ${top.length > 1 ? 'waren' : 'war'} in deinen bisherigen Einträgen häufig mit einer Symptomverschlechterung verbunden.`, why: 'Das ist ein statistischer Zusammenhang aus deinen Daten, kein Beweis für eine Ursache.' });
  }
  // Termine der nächsten 2 Tage
  for (const e of data.events.filter(e => eventCounts(e) && e.start > r.now && e.start < r.now + 2.5 * DAY)) {
    const lp = eventLP(e, data.types);
    const cap = r.forecast.find(f => f.key === dayKey(e.start))?.capacity ?? s.baseCapacity;
    if (lp / cap >= 0.3) {
      const tips = ['zusätzliche Erholungszeit am Vortag und danach', e.walkMin > 0 || e.standMin > 15 ? 'Sitzmöglichkeiten oder Hilfsmittel einplanen' : '', 'ausreichend trinken und ggf. Elektrolyte', e.travelMin > 30 ? 'Fahrdienst oder Begleitung überlegen' : '', e.waitMin > 20 ? 'beim Warten im Liegen oder mit hochgelegten Beinen ausruhen, falls möglich' : ''].filter(Boolean);
      out.push({ level: e.medical ? 'info' : 'hinweis', text: `Für „${e.title}“ (${relDay(e.start, r.now)}) könnte ${e.medical ? 'Entlastung' : 'zusätzliche Erholungszeit'} sinnvoll sein.`, why: `Geschätzt ${round(lp)} BP (${round(lp / cap * 100)} % der Tagesbelastbarkeit). Ideen: ${tips.join(', ')}.` });
    }
  }
  // Termine zu dicht
  const dense = denseEvents(data, r);
  dense.forEach(d => out.push({ level: 'hinweis', text: d, why: 'Zwischen anstrengenden Terminen helfen Erholungstage.' }));
  // günstige Tage
  const good = r.forecast.slice(1).filter(f => f.risk.index < 25 && f.risk.color !== 'grey' && f.lp < f.capacity * 0.6)
    .sort((a, b) => a.risk.index - b.risk.index || a.lp - b.lp).slice(0, 3).sort((a, b) => a.t - b.t).map(f => relDay(f.t, r.now));
  if (good.length && r.risk.quality >= 0.3) out.push({ level: 'info', text: `Günstiger für zusätzliche Aktivitäten wären voraussichtlich: ${good.join(', ').replace(/\.$/, '')}.`, why: 'Niedrigster geschätzter Risikoindex in der 7-Tage-Prognose. Keine Garantie.' });
  if (!out.length) out.push({ level: 'info', text: 'Aktuell gibt es keine besonderen Hinweise. Hör weiter auf deinen Körper.', why: 'Ein niedriger Index ist keine Garantie.' });
  return out;
}

export function denseEvents(data: Data, r: EngineResult): string[] {
  const out: string[] = []; const s = data.settings;
  const evs = data.events.filter(e => eventCounts(e) && e.start > r.now - DAY && e.start < r.now + 8 * DAY).map(e => ({ e, lp: eventLP(e, data.types) })).filter(x => x.lp >= 0.25 * s.baseCapacity).sort((a, b) => a.e.start - b.e.start);
  for (let i = 1; i < evs.length; i++) {
    const gap = Math.round((dayStart(evs[i].e.start) - dayStart(evs[i - 1].e.start)) / DAY);
    if (gap <= 1) out.push(`„${evs[i - 1].e.title}“ und „${evs[i].e.title}“ liegen ${gap === 0 ? 'am selben Tag' : 'an aufeinanderfolgenden Tagen'}.`);
  }
  return out;
}

export function earlyWarnings(data: Data, r: EngineResult, ins?: Insights): string[] {
  const out: string[] = [];
  for (const c of r.risk.contributions) if (c.points >= c.max * 0.5 && c.max > 0) out.push(`${c.label}: ${c.text}`);
  if (ins) {
    const today = r.dayMap.get(dayKey(r.now)); const yest = r.dayMap.get(dayKey(r.now - DAY));
    for (const p of ins.preCrash.slice(0, 3)) {
      const v = [today?.symptoms[p.key], yest?.symptoms[p.key]].filter(isNum);
      if (v.length && Math.max(...v) >= 5) out.push(`${p.label} erhöht – trat bei dir häufig vor Crashs auf`);
    }
  }
  return out.slice(0, 5);
}

export interface SafetyAlert { id: string; level: 'notfall' | 'abklaeren'; text: string }
/** Sicherheitshinweise erscheinen unabhängig vom berechneten Risiko. */
export function safetyAlerts(data: Data, now: number): SafetyAlert[] {
  const out: SafetyAlert[] = []; const recent = data.checkins.filter(c => c.ts > now - 24 * HOUR);
  const dismissed = new Set(data.settings.dismissedWarnings);
  for (const c of recent) {
    const ws = [...c.warnings];
    if ((c.symptoms.brustenge ?? 0) >= 8) ws.push('brustschmerz');
    if ((c.symptoms.atemnot ?? 0) >= 8) ws.push('atemnot');
    if (c.syncopeSlowRecovery) ws.push('ohnmacht');
    if (ws.length) {
      const labels = [...new Set(ws)].map(w => WARNINGS.find(x => x.key === w)?.label || w);
      const id = 'w:' + c.id; if (!dismissed.has(id)) out.push({ id, level: 'notfall', text: `Du hast Warnzeichen dokumentiert (${labels.join(', ')}). Bei akuten, schweren Beschwerden ruf bitte sofort den Notruf 112. Diese Zeichen sollten ärztlich abgeklärt werden – unabhängig von der Risikoberechnung.` });
    }
    if (isNum(c.spo2) && c.spo2 < 90) { const id = 's:' + c.id; if (!dismissed.has(id)) out.push({ id, level: 'abklaeren', text: `Gemessene Sauerstoffsättigung ${c.spo2} %. Werte unter 90 % sollten ärztlich abgeklärt werden – bei Atemnot oder Verschlechterung Notruf 112. Messfehler (kalte Finger, Bewegung) sind möglich; ggf. in Ruhe wiederholen.` }); }
  }
  for (const t of data.standtests.filter(x => x.ts > now - 24 * HOUR && isNum(x.spo2Stand) && (x.spo2Stand as number) < 90)) { const id = 'st:' + t.id; if (!dismissed.has(id)) out.push({ id, level: 'abklaeren', text: `Sauerstoffsättigung im Stehtest ${t.spo2Stand} %. Bitte ärztlich abklären lassen; bei Atemnot Notruf 112.` }); }
  const syn30 = data.checkins.filter(c => c.ts > now - 30 * DAY).reduce((a, c) => a + (c.syncope || 0), 0);
  if (syn30 >= 2) { const id = 'syn:' + dayKey(now).slice(0, 7); if (!dismissed.has(id)) out.push({ id, level: 'abklaeren', text: `In den letzten 30 Tagen hast du ${syn30} Ohnmachten dokumentiert. Wiederkehrende Ohnmachten sollten ärztlich abgeklärt werden und nicht automatisch POTS zugeschrieben werden.` }); }
  // deutliche Verschlechterung
  const crashLong = data.crashes.find(c => c.status !== 'verworfen' && !c.end && c.start < now - 7 * DAY);
  if (crashLong) { const id = 'long:' + crashLong.id; if (!dismissed.has(id)) out.push({ id, level: 'abklaeren', text: 'Ein Crash ist seit über einer Woche als „andauernd“ eingetragen. Falls er vorbei ist, trag bitte unter Symptome → Crashs das Ende ein. Hält die Verschlechterung wirklich so lange an, sprich bitte mit deiner Ärztin oder deinem Arzt – nicht jede Verschlechterung muss an POTS liegen.' }); }
  return out;
}
