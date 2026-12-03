import React, { useMemo, useState } from 'react';
import { useStore } from '../store';
import type { ActivityEntry, ActivityType, Position } from '../types';
import { Btn, Card, Chips, COLORS, Dot } from '../ui/common';
import { run } from '../model/engine';
import { activitySegments, entryCost } from '../model/load';
import { afterEffect, akkuColor, dayItems, KNAPP, pct, reliefIdeas, RISK_WORD, routineCost, foodSummary } from '../model/plan';
import { FOOD, FOOD_CAT } from '../catalog';
import { addDays, DAY, dayKey, dayStart, fmtMin, fmtTime, HOUR, keyToTime, relDay, round, uid, wd, wdLong } from '../util';
import { longDate } from './Dashboard';
import { costPill } from './Activities';
import { MicIcon, Saved } from './Voice';

const horizonFor = (k: string, now: number) => Math.min(21, Math.max(8, Math.round((keyToTime(k) - dayStart(now)) / DAY) + 3));

// ---------------- Tagesansicht ----------------
export function DayView({ k, onPlan, onEditDone }: { k: string; onPlan: (k: string) => void; onEditDone?: () => void }) {
  const { data, r, now } = useStore();
  const [explain, setExplain] = useState(false);
  const t = keyToTime(k);
  const today = dayStart(now);
  const ahead = Math.round((t - today) / DAY);
  const horizon = horizonFor(k, now);
  const res = useMemo(() => (ahead < 7 ? r : run(data, now, { horizon, noRetro: true })), [data, now, r, ahead, horizon]);
  const d = res.dayMap.get(k);
  const fc = res.forecast.find(f => f.key === k) ?? r.forecast.find(f => f.key === k);
  const rk = fc?.risk ?? r.retroRisk.get(k);
  const past = t + DAY <= now;
  const isToday = k === dayKey(now);
  const items = dayItems(data, k, now).filter(i => !i.drink);
  const routine = routineCost(res, k);
  const after = afterEffect(res, k);
  const ideas = useMemo(() => (!past && d && d.eEvening < KNAPP ? reliefIdeas(data, now, k, horizon, ahead < 7 ? undefined : res) : []), [data, now, k, horizon, past, d?.eEvening]);
  const next = res.dayMap.get(dayKey(addDays(t, 1)));
  const grey = !!rk && rk.color === 'grey';
  const knapp = !past && !grey && !!d && d.eEvening < KNAPP;
  const unc = Math.round(5 + Math.max(0, ahead) * 2 + (1 - (rk?.quality ?? 0.3)) * 12);
  const food = foodSummary(data, k);
  const total = items.reduce((a, i) => a + i.cost, 0) + routine + after;
  if (!d) return <p className="muted">Für diesen Tag gibt es keine Daten.</p>;
  return (
    <div className="dayview">
      <div><div className="muted small">{past ? 'Verlauf' : 'Prognose'}</div><h2>{longDate(t)}</h2></div>
      <Card className="akku-card">
        <div className="row between"><h3>{past ? 'Tagesakku' : 'Voraussichtlicher Tagesakku'}</h3>{rk && <span className="risk-pill" style={{ color: COLORS[rk.color], borderColor: COLORS[rk.color] }}><Dot color={rk.color} /> Crash-Risiko: {RISK_WORD[rk.color]}</span>}</div>
        <div className="mor-eve">
          <div><div className="muted tiny">Morgens</div><div className="akku-big" style={{ color: COLORS[akkuColor(d.eMorning, grey)] }}>{grey ? '–' : pct(d.eMorning)}</div></div>
          <div className="arrow">→</div>
          <div className="right"><div className="muted tiny">{past ? 'Abends' : 'Abends nach Plan'}</div><div className="akku-big" style={{ color: COLORS[akkuColor(d.eEvening, grey)] }}>{grey ? '–' : pct(d.eEvening)}</div></div>
        </div>
        {grey && <div className="small">Zu wenig aktuelle Daten für eine Akku-Schätzung. Ein kurzer Check-in hilft. Den Verbrauch der einzelnen Einträge siehst du trotzdem unten.</div>}
        {!grey && <div className="akku-track"><i style={{ left: `${Math.max(0, Math.min(100, d.eEvening))}%`, width: `${Math.max(0, Math.min(100, d.eMorning) - Math.max(0, d.eEvening))}%` }} /><b style={{ width: `${Math.max(0, Math.min(100, d.eEvening))}%`, background: COLORS[akkuColor(d.eEvening, grey)] }} /></div>}
        {!past && !grey && <div className="muted tiny">Unsicherheit ± {unc} % · je weiter weg, desto ungenauer{grey ? ' · noch wenig Daten' : ''}</div>}
      </Card>

      <Card title={past ? 'Was den Akku verbraucht hat' : 'Was den Akku verbraucht'}>
        {items.filter(i => !i.food || i.cost >= 1).map(i => (
          <div key={i.kind + i.id} className="row between item">
            <div><b>{fmtTime(i.t)} {i.title}</b><div className="muted tiny">{[i.kind === 'e' ? i.sub : i.status, i.kind === 'a' && !i.food ? i.sub : '', i.food ? i.sub : ''].filter(Boolean).join(' · ')}</div></div>
            <span className="pcost">−{Math.max(1, Math.round(i.cost))} %</span>
          </div>
        ))}
        {!past && routine >= 1 && <div className="row between item"><div><b>Üblicher Alltag</b><div className="muted tiny">Toilette, Anziehen, Kleinkram – geschätzt</div></div><span className="pcost">−{Math.round(routine)} %</span></div>}
        {after >= 1 && <div className="row between item"><div><b>Nachwirkung der Vortage</b><div className="muted tiny">volle Tage wirken oft verzögert nach – geschätzt</div></div><span className="pcost">−{Math.round(after)} %</span></div>}
        {food.liters > 0 && <div className="muted tiny">💧 getrunken {String(round(food.liters, 2)).replace('.', ',')} l</div>}
        {!items.length && routine < 1 && <div className="muted small">Nichts eingetragen.</div>}
        {!past && <Btn kind="soft" full onClick={() => onPlan(k)}>+ Aktivität für {isToday ? 'heute' : wdLong(t)} planen</Btn>}
      </Card>

      {knapp && (
        <Card title="Das wird knapp" className="warn-card">
          <p className="small">Dein Plan braucht etwa {pct(total)} von voraussichtlich {pct(d.eMorning)}.{items.some(i => i.medical) ? ` ${items.filter(i => i.medical).map(i => i.title).join(', ')} ${items.filter(i => i.medical).length > 1 ? 'sind' : 'ist'} medizinisch wichtig und ${items.filter(i => i.medical).length > 1 ? 'bleiben' : 'bleibt'}.` : ''} {ideas.length ? 'Ideen zur Entlastung:' : ''}</p>
          {ideas.length ? <ul className="list">{ideas.map(x => <li key={x.key}>{x.text}</li>)}</ul> : <p className="muted small">Mehr Pausen im Liegen, Hilfe annehmen oder Dinge kürzer halten kann helfen.</p>}
          <p className="muted tiny">Jede Idee ist mit dem Modell durchgerechnet. Schätzung, keine Garantie.</p>
        </Card>
      )}

      {next && !past && !grey && (
        <Card title="Und danach?">
          <p className="small">{wdLong(addDays(t, 1))} startest du voraussichtlich mit <b>{pct(next.eMorning)}</b>{next.eMorning < r.typicalMorning - 8 ? ` statt sonst etwa ${pct(r.typicalMorning)}, weil ${isToday ? 'heute' : wdLong(t)} nachwirken kann.` : '.'}</p>
        </Card>
      )}

      <button className="link" onClick={() => setExplain(x => !x)}>Wie die Prozente entstehen: einfach erklärt {explain ? '−' : '+'}</button>
      {explain && <SimpleExplain />}
      {onEditDone && null}
    </div>
  );
}

export function SimpleExplain() {
  return (
    <Card className="inner explain">
      <p><b>Dein Tagesakku</b> zeigt, wie viel Energie dir geschätzt noch zur Verfügung steht. 100 % wäre ein voll erholter Tag.</p>
      <p><b>Jede Tätigkeit kostet Akku.</b> Wie viel, hängt davon ab, wie anstrengend sie ist, wie lange sie dauert und ob du stehst, sitzt oder liegst. Kurz und anstrengend (warm duschen) kostet mehr als lang und leicht (Fernsehen).</p>
      <p><b>Schlaf und Liegen laden ihn wieder auf.</b> Nach sehr vollen Tagen lädt er langsamer, und manches wirkt erst am nächsten Tag nach.</p>
      <p><b>Essen & Trinken:</b> Große Mahlzeiten belasten oft 1–2 Stunden danach. Koffein, Energy Drinks und Alkohol können Kreislauf oder Erholung beeinflussen. Die App startet mit typischen Werten und passt sie mit der Zeit an dich an.</p>
      <p><b>Deine Check-ins zählen mehr als die Rechnung.</b> Fühlst du dich schlechter als berechnet, korrigiert die App den Akku nach unten.</p>
      <p><b>Crash-Risiko</b> ist eine eigene Ampel: Sie schaut zusätzlich auf die letzten Tage, Symptome, Puls und Trigger.</p>
      <p className="muted small">Alles sind Schätzungen, keine Messungen. Je weiter ein Tag in der Zukunft liegt, desto ungenauer.</p>
    </Card>
  );
}

// ---------------- Aktivität planen ----------------
const DUR = [5, 10, 15, 20, 30, 45, 60, 90, 120, 180];
const POS: Position[] = ['liegend', 'sitzend', 'stehend', 'wechselnd'];

export function PlanForm({ day, onDone }: { day?: string; onDone: () => void }) {
  const { data, now, save, toast } = useStore();
  const [type, setType] = useState<ActivityType | null>(null);
  const [q, setQ] = useState('');
  const today = dayStart(now);
  const [k, setK] = useState(day ?? dayKey(new Date(now).getHours() >= 20 ? addDays(today, 1) : today));
  const defTime = () => { if (k !== dayKey(now)) return '10:00'; const h = Math.min(22, new Date(now).getHours() + 1); return `${String(h).padStart(2, '0')}:00`; };
  const [time, setTime] = useState(defTime());
  const [dur, setDur] = useState(30);
  const [pos, setPos] = useState<Position>('sitzend');
  const pick = (t: ActivityType) => { setType(t); setDur(t.defaultMin); setPos(t.position); };
  const start = useMemo(() => { const [h, m] = time.split(':').map(Number); return keyToTime(k) + (h || 0) * HOUR + (m || 0) * 60000; }, [k, time]);
  const entry: ActivityEntry | null = type ? { id: 'neu', typeId: type.id, name: type.name, start, durationMin: dur, position: pos, planned: true } : null;
  const cost = entry ? entryCost(entry, data.types, data.settings.triggerWeights) : 0;
  const sig = entry ? `${entry.typeId}|${entry.start}|${entry.durationMin}|${entry.position}` : '';
  const deferredSig = React.useDeferredValue(sig);
  const horizon = horizonFor(k, now);
  const sim = useMemo(() => {
    if (!deferredSig || !type) return null;
    const [typeId, st, du, po] = deferredSig.split('|');
    const deferredEntry: ActivityEntry = { id: 'neu', typeId, name: type.name, start: Number(st), durationMin: Number(du), position: po as Position, planned: true };
    const base = run(data, now, { horizon, noRetro: true });
    const w = run(data, now, { horizon, noRetro: true, extraSegments: activitySegments(deferredEntry, type ?? undefined, data.settings.triggerWeights).map(s => ({ ...s, source: 'a:neu' })) });
    return { before: base.dayMap.get(k)?.eEvening ?? 0, after: w.dayMap.get(k)?.eEvening ?? 0, next: w.dayMap.get(dayKey(addDays(keyToTime(k), 1)))?.eMorning, nextBase: base.dayMap.get(dayKey(addDays(keyToTime(k), 1)))?.eMorning };
  }, [deferredSig, data, now, k, horizon]);
  const days = Array.from({ length: 8 }, (_, i) => dayKey(addDays(today, i)));
  const list = data.types.filter(t => t.category !== FOOD_CAT && t.name.toLowerCase().includes(q.toLowerCase())).sort((a, b) => Number(b.favorite) - Number(a.favorite) || a.name.localeCompare(b.name));
  const inPast = start + dur * 60000 <= now;
  if (!type) return (
    <div>
      <div className="label">Was möchtest du planen?</div>
      <input className="search" placeholder="Suchen …" value={q} onChange={e => setQ(e.target.value)} />
      <div className="quick">{list.map(t => <button key={t.id} type="button" onClick={() => pick(t)}><b>{t.name}</b>{t.favorite ? <span>★</span> : null}</button>)}</div>
      <p className="muted tiny">Termine mit Anfahrt (Arzt, Behörde) planst du am besten im Kalender.</p>
    </div>
  );
  return (
    <form onSubmit={async ev => {
      ev.preventDefault(); if (!entry) return;
      const e: ActivityEntry = { ...entry, id: uid(), planned: !inPast, confirmed: inPast ? true : undefined };
      await save('activities', e); toast(inPast ? `„${e.name}“ als erledigt eingetragen` : `„${e.name}“ für ${relDay(start, now)} ${fmtTime(start)} geplant`); onDone();
    }}>
      <div className="row between"><div><b>{type.name}</b><div className="muted tiny">{type.category}</div></div><button type="button" className="link" onClick={() => setType(null)}>ändern</button></div>
      <div className="label">Tag</div>
      <Chips options={days} value={k} onChange={v => v && setK(v)} labels={Object.fromEntries(days.map(x => [x, x === dayKey(now) ? 'Heute' : x === dayKey(addDays(today, 1)) ? 'Morgen' : `${wd(keyToTime(x))} ${new Date(keyToTime(x)).getDate()}.`]))} />
      <label className="field"><span>Uhrzeit</span><input type="time" value={time} onChange={e => setTime(e.target.value)} /></label>
      <div className="label">Dauer</div>
      <Chips options={DUR} value={dur} onChange={v => v && setDur(v)} labels={Object.fromEntries(DUR.map(x => [x, fmtMin(x)]))} />
      <div className="label">Körperposition</div>
      <Chips options={POS} value={pos} onChange={v => v && setPos(v)} />
      <Card className="inner">
        <div className="row between"><span>Kostet etwa</span>{costPill(cost)}</div>
        {sim && <div className="small">Abends {relDay(keyToTime(k), now).toLowerCase() === 'heute' ? 'heute' : 'an diesem Tag'}: {pct(sim.before)} → <b style={{ color: COLORS[akkuColor(sim.after)] }}>{pct(sim.after)}</b></div>}
        {sim && sim.next !== undefined && sim.nextBase !== undefined && sim.nextBase - sim.next >= 3 && <div className="muted tiny">Am nächsten Morgen voraussichtlich {pct(sim.nextBase)} → {pct(sim.next)}.</div>}
        {sim && sim.after < 15 && <div className="small" style={{ color: 'var(--orange)' }}>Das wird an diesem Tag sehr knapp.</div>}
      </Card>
      {inPast && <div className="alert info small">Der Zeitpunkt liegt schon zurück – es wird als erledigte Aktivität eingetragen.</div>}
      <Btn type="submit" full>{inPast ? 'Eintragen' : 'Planen'}</Btn>
    </form>
  );
}

// ---------------- Essen & Trinken ----------------
const WHEN = [{ k: 0, l: 'Jetzt' }, { k: 1, l: 'vor 1 Std.' }, { k: 2, l: 'vor 2 Std.' }, { k: 4, l: 'vor 4 Std.' }];
const AMOUNTS = [0.2, 0.25, 0.33, 0.5, 0.75, 1];

export function FoodPanel({ onSaved, onVoice }: { onSaved: (s: Saved) => void; onVoice: () => void }) {
  const { data, now, save, remove, toast } = useStore();
  const [when, setWhen] = useState(0);
  const [amt, setAmt] = useState<number | undefined>();
  const today = dayKey(now);
  const sum = foodSummary(data, today);
  const add = async (id: string) => {
    const t = data.types.find(x => x.id === id); if (!t) return;
    const f = FOOD.find(x => x.id === id);
    const start = now - when * HOUR;
    const e: ActivityEntry = { id: uid(), typeId: id, name: t.name, start, durationMin: t.defaultMin, position: t.position, count: 1, ...(f?.drinkL && id !== 'alkohol' ? { amountL: amt ?? f.drinkL } : {}) };
    await save('activities', e);
    toast(`${f?.short ?? t.name} eingetragen${e.amountL ? ` (${String(e.amountL).replace('.', ',')} l)` : ''}`);
    onSaved([{ store: 'activities', id: e.id }]);
  };
  const drinks = FOOD.filter(f => f.drinkL); const meals = FOOD.filter(f => !f.drinkL);
  return (
    <div className="food">
      <div className="row between"><span className="muted small">Antippen speichert sofort.</span><button className="btn soft small" onClick={onVoice}><MicIcon /> Sprechen</button></div>
      <div className="label">Wann?</div>
      <Chips options={WHEN.map(w => w.k)} value={when} onChange={v => setWhen(v ?? 0)} labels={Object.fromEntries(WHEN.map(w => [w.k, w.l]))} />
      <div className="label">Menge pro Getränk (optional, vorher wählen)</div>
      <Chips options={AMOUNTS} value={amt} onChange={setAmt} labels={Object.fromEntries(AMOUNTS.map(a => [a, `${String(a).replace('.', ',')} l`]))} />
      <div className="label">Trinken</div>
      <div className="foodgrid">{drinks.map(f => <button key={f.id} className={`fbtn tone-${f.tone}`} onClick={() => add(f.id)}><b>{f.short}</b><span>{amt && f.id !== 'alkohol' ? `${String(amt).replace('.', ',')} l · ` : ''}{f.effect}</span></button>)}</div>
      <div className="label">Essen</div>
      <div className="foodgrid">{meals.map(f => <button key={f.id} className={`fbtn tone-${f.tone}`} onClick={() => add(f.id)}><b>{f.short}</b><span>{f.effect}</span></button>)}</div>
      <Card className="inner" title="Heute" right={sum.liters > 0 ? <span className="muted small">💧 {String(round(sum.liters, 2)).replace('.', ',')} l</span> : undefined}>
        {sum.entries.length ? [...sum.entries].sort((a, b) => b.start - a.start).map(a => (
          <div key={a.id} className="row between item"><span className="small">{fmtTime(a.start)} {FOOD.find(f => f.id === a.typeId)?.short ?? a.name}{a.count && a.count > 1 ? ` ${a.count}×` : ''}{a.amountL ? ` · ${String(a.amountL).replace('.', ',')} l` : ''}{a.planned ? ' · geplant' : ''}</span>
            <button className="link danger" aria-label="Eintrag löschen" onClick={async () => { await remove('activities', a.id); }}>✕</button></div>
        )) : <div className="muted small">Noch nichts eingetragen.</div>}
      </Card>
      <p className="muted tiny">Keine Kalorien, keine Mengenvorgaben. Die Hinweise sind typische Erfahrungen bei POTS – wie es bei dir wirkt, lernt die App aus deinen Einträgen. Wie viel Salz und Flüssigkeit für dich passt, besprich bitte ärztlich (besonders bei Herz- oder Nierenerkrankungen).</p>
    </div>
  );
}
export { costPill, round };
