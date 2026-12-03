import React, { useMemo, useState } from 'react';
import { useStore } from '../store';
import type { CalEvent, EventKind } from '../types';
import { Btn, Card, Chips, COLORS, Details, Empty, Num, Scale, Sheet, Tabs, Text, Toggle } from '../ui/common';
import { EVENT_KINDS, EVENT_TEMPLATES } from '../catalog';
import { costPct, eventCounts, eventSegments } from '../model/load';
import { akkuColor, dayItems, eventEnd, pct } from '../model/plan';
import { costPill } from './Activities';
import { run, riskColor } from '../model/engine';
import { GcalRefresh } from './GoogleCal';
import { addDays, dayKey, dayStart, DAY, fmtMin, fmtTime, fromLocalInput, monthName, relDay, round, toLocalInput, uid, wd, wdLong, fmtDate } from '../util';

function newEvent(kind: EventKind, start: number): CalEvent {
  return { id: uid(), title: kind, kind, start, status: 'geplant', ...EVENT_TEMPLATES[kind] } as CalEvent;
}

export function useImpact(ev: CalEvent | null) {
  const { data, r, now } = useStore();
  return useMemo(() => {
    if (!ev) return null;
    const daysAhead = Math.ceil((dayStart(ev.start) - dayStart(now)) / DAY);
    if (daysAhead < 0) return null;
    const horizon = Math.min(60, Math.max(7, daysAhead + 4));
    const others = data.events.filter(e => e.id !== ev.id);
    const base = run({ ...data, events: others }, now, { horizon, noRetro: true });
    const withE = run({ ...data, events: [...others, ev] }, now, { horizon, noRetro: true });
    const i = base.forecast.findIndex(f => f.key === dayKey(ev.start));
    if (i < 0) return null;
    const rows = base.forecast.slice(i, i + 4).map((f, j) => ({ key: f.key, t: f.t, eBase: f.eMorning, eWith: withE.forecast[i + j].eMorning, rBase: f.risk.index, rWith: withE.forecast[i + j].risk.index, unc: withE.forecast[i + j].risk.uncertainty, color: withE.forecast[i + j].risk.color }));
    const evening = withE.dayMap.get(dayKey(ev.start))?.eEvening ?? 0;
    return { rows, evening, r: base };
  }, [ev, data, now, r]);
}

export function EventForm({ ev0, onDone, doneOnSave }: { ev0: CalEvent; onDone: () => void; doneOnSave?: boolean }) {
  const { data, save, remove, toast } = useStore();
  const [e, setE] = useState<CalEvent>({ ...ev0 });
  const set = (p: Partial<CalEvent>) => setE(x => ({ ...x, ...p }));
  const [showImpact, setShowImpact] = useState(false);
  const deferred = React.useDeferredValue(e);
  const imp = useImpact(showImpact ? deferred : null);
  const past = e.start < dayStart(Date.now());
  const segs = eventSegments(e, data.types);
  const cost = costPct(segs);
  const isNew = !data.events.some(x => x.id === e.id);
  return (
    <form onSubmit={async x => { x.preventDefault(); const changed = e.source === 'google' && ['durationMin', 'travelMin', 'walkMin', 'stairs', 'waitMin', 'sitMin', 'standMin', 'phys', 'cog', 'emo', 'breaksPossible', 'aftereffect', 'medical', 'kind', 'note'].some(k => (e as any)[k] !== (ev0 as any)[k]); const fin = doneOnSave && e.status === 'geplant' && eventEnd(e, data) <= Date.now() ? { status: 'erledigt' as const } : {}; await save('events', { ...(changed ? { ...e, edited: true } : e), ...fin }); toast('Termin gespeichert'); onDone(); }}>
      {e.source === 'google' && <div className="alert info small">Aus Google Kalender ({e.calName}). Zeit und Titel kommen von Google; deine Anpassungen der Belastung bleiben beim nächsten Abgleich erhalten.</div>}
      {isNew && <><div className="label">Art</div><Chips options={EVENT_KINDS} value={e.kind} onChange={(k: EventKind) => k && setE(x => ({ ...x, ...EVENT_TEMPLATES[k], kind: k, title: x.title === x.kind || !x.title ? k : x.title }))} /></>}
      <Text label="Titel" value={e.title} onChange={v => set({ title: v })} />
      <label className="field"><span>Beginn</span><input type="datetime-local" value={toLocalInput(e.start)} onChange={x => set({ start: fromLocalInput(x.target.value) })} /></label>
      <div className="grid2">
        <Num label="Dauer" unit="min" value={e.durationMin} onChange={v => set({ durationMin: v || 0 })} />
        <Num label="An- + Rückfahrt" unit="min" value={e.travelMin} onChange={v => set({ travelMin: v || 0 })} />
        <Num label="Gehstrecke gesamt" unit="min" value={e.walkMin} onChange={v => set({ walkMin: v || 0 })} />
        <Num label="Treppen" unit="Stockw." value={e.stairs} onChange={v => set({ stairs: v || 0 })} />
        <Num label="Wartezeit" unit="min" value={e.waitMin} onChange={v => set({ waitMin: v || 0 })} />
        <Num label="Davon sitzen" unit="min" value={e.sitMin} onChange={v => set({ sitMin: v || 0 })} />
        <Num label="Davon stehen" unit="min" value={e.standMin} onChange={v => set({ standMin: v || 0 })} />
      </div>
      <Scale label="Körperliche Belastung" value={e.phys} onChange={v => set({ phys: v ?? 0 })} />
      <Scale label="Kognitive Belastung" value={e.cog} onChange={v => set({ cog: v ?? 0 })} />
      <Scale label="Emotionaler Stress" value={e.emo} onChange={v => set({ emo: v ?? 0 })} />
      <Toggle label="Erholungspausen möglich" value={e.breaksPossible} onChange={v => set({ breaksPossible: v })} />
      <div className="label">Erwartete Nachwirkungen</div>
      <Chips options={[0, 1, 2, 3]} value={e.aftereffect} onChange={v => set({ aftereffect: v ?? 0 })} labels={{ 0: 'keine', 1: 'leicht', 2: 'mittel', 3: 'stark' }} />
      <Toggle label="Medizinisch notwendig" value={e.medical} onChange={v => set({ medical: v })} hint="Wird nie zur Absage empfohlen – stattdessen gibt es Entlastungsideen." />
      <Text label="Notiz" value={e.note} onChange={v => set({ note: v })} area />
      <Card className="inner" title="Geschätzter Akku-Verbrauch" right={costPill(cost)}>
        <Details summary="Zusammensetzung">
          {segs.map((sg, i) => <div key={i} className="row between small"><span>{sg.label.split(': ')[1]}</span><span>{fmtMin((sg.end - sg.start) / 60000)} · −{round(costPct([sg]), 1)} %</span></div>)}
        </Details>
        {past ? <p className="muted small">Für vergangene Termine wird keine Prognose berechnet.</p> : !showImpact ? <Btn small kind="soft" onClick={() => setShowImpact(true)}>Auswirkung auf die Folgetage berechnen</Btn> : imp ? <ImpactView imp={imp} medical={e.medical} /> : <p className="muted small">Wird berechnet …</p>}
        {showImpact && !past && <p className="muted tiny">Aktualisiert sich automatisch, wenn du Angaben änderst.</p>}
      </Card>
      {!isNew && <p className="muted tiny">„Erledigt“: Die Termin-Schätzung zählt als Belastung. „Einzeln erfasst“: Du hast die Aktivitäten selbst eingetragen, der Termin zählt dann nicht zusätzlich.</p>}
      {!isNew && <div className="row gap wrap">
        <Btn kind="soft" small onClick={async () => { await save('events', { ...e, status: 'erledigt' }); toast('Erledigt – die geschätzte Belastung des Termins zählt'); onDone(); }}>Erledigt</Btn>
        <Btn kind="ghost" small onClick={async () => { await save('events', { ...e, status: 'erfasst' }); toast('Termin zählt nicht doppelt – deine einzeln erfassten Aktivitäten gelten'); onDone(); }}>Einzeln erfasst</Btn>
        <Btn kind="ghost" small onClick={async () => { await save('events', { ...e, status: e.status === 'abgesagt' ? 'geplant' : 'abgesagt' }); onDone(); }}>{e.status === 'abgesagt' ? 'Wieder einplanen' : 'Abgesagt'}</Btn>
        <Btn kind="danger" small onClick={async () => { if (confirm('Termin löschen?')) { await remove('events', e.id); onDone(); } }}>Löschen</Btn>
      </div>}
      <Btn type="submit" full>Speichern</Btn>
    </form>
  );
}

function ImpactView({ imp, medical }: { imp: NonNullable<ReturnType<typeof useImpact>>; medical: boolean }) {
  return (
    <div className="impact">
      <table className="tbl"><thead><tr><th>Tag</th><th>Akku morgens</th><th>Risikoindex</th></tr></thead>
        <tbody>{imp.rows.map(x => <tr key={x.key}><td>{relDay(x.t)}</td><td>{pct(x.eBase)} → <b>{pct(x.eWith)}</b></td><td>{x.rBase} → <b style={{ color: COLORS[x.color] }}>{x.rWith}</b> <span className="muted tiny">±{x.unc}</span></td></tr>)}</tbody></table>
      <p className="small">Mit diesem Termin bleiben am Abend voraussichtlich etwa <b style={{ color: COLORS[akkuColor(imp.evening)] }}>{pct(imp.evening)}</b> – {imp.evening < 15 ? 'weitere anstrengende Dinge an diesem Tag wären voraussichtlich zu viel.' : imp.evening < 30 ? 'eher nur noch leichte Tätigkeiten (z. B. keine zusätzliche Dusche).' : 'Raum für leichte bis mittlere Tätigkeiten.'}</p>
      {medical && imp.evening < 25 && <p className="small">Da der Termin medizinisch notwendig ist: Ruhetag davor und danach, Fahrdienst/Begleitung, Sitzmöglichkeiten, Trinken & Elektrolyte, Liegepause nach der Rückkehr.</p>}
      <p className="muted tiny">Prognose mit Unsicherheit, keine Garantie.</p>
    </div>
  );
}

export function Calendar({ openDay }: { openDay: (k: string) => void }) {
  const { data, r, now } = useStore();
  const [view, setView] = useState<'tag' | 'woche' | 'monat'>('woche');
  const [sel, setSel] = useState(dayStart(now));
  const [edit, setEdit] = useState<CalEvent | null>(null);
  const evOf = (t: number) => data.events.filter(e => dayKey(e.start) === dayKey(t)).sort((a, b) => a.start - b.start);
  const riskOf = (t: number) => { const k = dayKey(t); const f = r.forecast.find(x => x.key === k); if (f) return f.risk; return r.retroRisk.get(k); };
  const add = (t: number) => { let day = dayStart(t); const h = new Date(now).getHours(); if (day < dayStart(now) || (day === dayStart(now) && h >= 18)) day = addDays(dayStart(now), 1); const s = day === dayStart(now) ? (h < 8 ? day + 10 * 3600_000 : Math.ceil((now + 3600_000) / 1800_000) * 1800_000) : day + 10 * 3600_000; setEdit(newEvent('Arzttermin', s)); };
  const Day = ({ t }: { t: number }) => {
    const rk = riskOf(t); const evs = evOf(t); const acts = data.activities.filter(a => dayKey(a.start) === dayKey(t)).sort((a, b) => a.start - b.start);
    const f = r.forecast.find(x => x.key === dayKey(t)); const d = r.dayMap.get(dayKey(t));
    return (
      <Card title={`${wdLong(t)}, ${fmtDate(t)}`} right={rk && (f || d?.hasData) ? <span className="pill" style={{ borderColor: COLORS[rk.color], color: COLORS[rk.color] }}>Risiko {rk.color === 'grey' ? '–' : rk.index}{rk.future ? ` ±${rk.uncertainty}` : ''}</span> : null}>
        {d && (f || d.hasData) ? <button className="row between akku-line" onClick={() => openDay(dayKey(t))}><span className="small">{f ? 'Prognose' : 'Verlauf'}: Akku {pct(d.eMorning)} → abends <b style={{ color: COLORS[akkuColor(d.eEvening, rk?.color === 'grey')] }}>{pct(d.eEvening)}</b></span><span className="link">Tagesansicht ›</span></button> : t < dayStart(now) ? <div className="muted small">Für diesen Tag gibt es keine Einträge.</div> : null}
        {evs.map(e => <button key={e.id} className="row between item btn-row" onClick={() => setEdit(e)}><div><b className={e.status === 'abgesagt' ? 'strike' : ''}>{e.title}</b><div className="muted tiny">{fmtTime(e.start)} · {e.kind}{e.medical ? ' · medizinisch' : ''} · {e.status}{e.source === 'google' ? ' · Google' : ''}</div>{evs.some(o => o.id !== e.id && o.kind === e.kind && (o.source === 'google') !== (e.source === 'google') && Math.abs(o.start - e.start) <= 90 * 60000 && eventCounts(o) && eventCounts(e)) && <div className="tiny" style={{ color: 'var(--orange)' }}>⚠ evtl. doppelt mit einem Google-Termin – falls ja, einen davon auf „Abgesagt“ setzen</div>}</div>{eventCounts(e) ? costPill(costPct(eventSegments(e, data.types))) : <span className="pill">{e.status === 'erfasst' ? 'einzeln erfasst' : 'zählt nicht'}</span>}</button>)}
        {acts.length > 0 && <Details summary={`${acts.length} ${acts.length === 1 ? 'Aktivität' : 'Aktivitäten'}${acts.some(a => a.planned && a.start > now) ? ' (erfasst/geplant)' : ' erfasst'}`}>{dayItems(data, dayKey(t), now).filter(i => i.kind === 'a').map(i => <div key={i.id} className="row between small"><span>{fmtTime(i.t)} {i.title}{i.planned ? <span className="muted"> · {i.status}</span> : null}</span><span className="muted">−{Math.round(i.cost)} %</span></div>)}</Details>}
        {!evs.length && !acts.length && t >= dayStart(now) && <div className="muted small">Keine Termine.</div>}
        {t >= dayStart(now) && <div className="row gap"><Btn small kind="soft" onClick={() => add(t)}>+ Termin</Btn>{f && <Btn small kind="ghost" onClick={() => openDay(dayKey(t))}>Tagesakku & Ideen</Btn>}</div>}
      </Card>
    );
  };
  // Monatsraster
  const first = new Date(sel); first.setDate(1); first.setHours(0, 0, 0, 0);
  const offset = (first.getDay() + 6) % 7; const gridStart = addDays(first.getTime(), -offset);
  const weekStart = addDays(dayStart(sel), -((new Date(sel).getDay() + 6) % 7));
  return (
    <div className="page">
      <GcalRefresh />
      <Tabs tabs={[{ key: 'tag', label: 'Tag' }, { key: 'woche', label: 'Woche' }, { key: 'monat', label: 'Monat' }]} value={view} onChange={setView} />
      <div className="row between nav-row">
        <button className="link" onClick={() => setSel(view === 'monat' ? new Date(new Date(sel).setMonth(new Date(sel).getMonth() - 1)).getTime() : addDays(sel, view === 'woche' ? -7 : -1))}>‹ zurück</button>
        <b>{view === 'monat' ? `${monthName(new Date(sel).getMonth())} ${new Date(sel).getFullYear()}` : view === 'woche' ? `${fmtDate(weekStart)} – ${fmtDate(addDays(weekStart, 6))}` : relDay(sel, now)}</b>
        <button className="link" onClick={() => setSel(view === 'monat' ? new Date(new Date(sel).setMonth(new Date(sel).getMonth() + 1)).getTime() : addDays(sel, view === 'woche' ? 7 : 1))}>weiter ›</button>
      </div>
      {view === 'monat' && <Card>
        <div className="month">
          {['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map(x => <div key={x} className="mh">{x}</div>)}
          {Array.from({ length: 42 }, (_, i) => addDays(gridStart, i)).map(t => {
            const dd = r.dayMap.get(dayKey(t)); const rk = (dd?.hasData || t >= dayStart(now)) ? riskOf(t) : undefined; const evs = evOf(t).filter(eventCounts); const other = new Date(t).getMonth() !== first.getMonth();
            return <button key={t} className={`mcell ${other ? 'other' : ''} ${dayKey(t) === dayKey(now) ? 'today' : ''}`} onClick={() => { setSel(t); setView('tag'); }}>
              <span>{new Date(t).getDate()}</span>{rk && <i style={{ background: COLORS[rk.color] }} />}{evs.length > 0 && <em>{evs.length}</em>}
            </button>;
          })}
        </div>
        <p className="muted tiny">Punkt = Crash-Risiko (Verlauf bzw. Prognose der nächsten 7 Tage). Zahl = Termine.</p>
      </Card>}
      {view === 'woche' && Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)).map(t => <Day key={t} t={t} />)}
      {view === 'tag' && <Day t={sel} />}
      <Btn full onClick={() => add(view === 'monat' ? dayStart(now) : sel)}>Neuen Termin planen</Btn>
      <Sheet open={!!edit} onClose={() => setEdit(null)} title="Termin">{edit && <EventForm ev0={edit} onDone={() => setEdit(null)} />}</Sheet>
    </div>
  );
}
export { riskColor, wd };
