import React, { useMemo, useState } from 'react';
import { useStore } from '../store';
import type { CalEvent, EventKind, Position } from '../types';
import { Btn, Card, Chips, COLORS, Details, Empty, Select, Num } from '../ui/common';
import { BarChart, LineChart } from '../ui/charts';
import { COLOR_LABEL, recoveryDays, run, EngineResult } from '../model/engine';
import { activitySegments, eventSegments, Segment } from '../model/load';
import { akkuColor, pct } from '../model/plan';
import { DIM_LABEL, DIMS, energyColor } from '../model/engine';
import { Bar } from '../ui/common';
import { SimpleExplain } from './Plan';
import { trigLabel } from '../catalog';
import { probability } from '../model/learning';
import { EVENT_KINDS, EVENT_TEMPLATES } from '../catalog';
import { addDays, dayKey, dayStart, HOUR, relDay, round, uid, wd, fmtTime } from '../util';

type Change =
  | { id: string; kind: 'aktivitaet'; typeId: string; day: number; hour: number; durationMin: number; position: Position }
  | { id: string; kind: 'termin'; eventKind: EventKind; day: number; hour: number }
  | { id: string; kind: 'entfernen'; eventId: string }
  | { id: string; kind: 'ruhetag'; day: number };

export function Forecast() {
  const { data, r, now } = useStore();
  const prob = useMemo(() => probability(data, r), [data, r]);
  return (
    <div className="page">
      <Card title="Prognose: nächste 7 Tage">
        <LineChart labels={r.forecast.map(f => wd(f.t))} yMax={100}
          zones={[{ from: 0, to: 25, color: 'var(--green)' }, { from: 25, to: 50, color: 'var(--yellow)' }, { from: 50, to: 70, color: 'var(--orange)' }, { from: 70, to: 100, color: 'var(--red)' }]}
          series={[
            { name: 'Crash-Risikoindex', color: 'var(--red)', values: r.forecast.map(f => f.risk.index), band: r.forecast.map(f => [f.risk.index - f.risk.uncertainty, f.risk.index + f.risk.uncertainty]) },
            { name: 'Akku morgens (%)', color: 'var(--accent)', values: r.forecast.map(f => f.eMorning) },
            { name: 'Akku abends (%)', color: 'var(--green)', values: r.forecast.map(f => r.dayMap.get(f.key)?.eEvening ?? null), dashed: true },
          ]} />
        <p className="muted tiny">Schattierung = Unsicherheitsbereich des Risikoindex; sie wächst mit jedem Tag. Grundlage: geplante Termine und Aktivitäten plus dein üblicher Alltag.</p>
        <div className="fc-list">
          {r.forecast.map(f => { const d = r.dayMap.get(f.key); return (
            <div key={f.key} className="fc">
              <div><b>{relDay(f.t, now)}</b><div className="muted tiny">{f.events.join(', ') || 'keine Termine'}</div></div>
              <div className="right"><b style={{ color: COLORS[f.risk.color] }}>{f.risk.color === 'grey' ? '–' : f.risk.index}</b> <span className="muted tiny">±{f.risk.uncertainty} · {COLOR_LABEL[f.risk.color]}</span><div className="muted tiny">Akku {pct(f.eMorning)} → <b style={{ color: COLORS[akkuColor(d?.eEvening ?? 0, f.risk.color === 'grey')] }}>{pct(d?.eEvening ?? 0)}</b></div></div>
            </div>
          ); })}
        </div>
      </Card>

      <Card title="Heute im Detail">
        <div className="grid2">
          <div><div className="muted tiny">Tagesakku jetzt</div><div className="big" style={{ color: COLORS[akkuColor(r.current.overall, r.risk.quality < 0.3)] }}>{pct(r.current.overall)}</div></div>
          <div><div className="muted tiny">Regeneration</div><div className="mid">{r.current.regen.label}</div><div className="muted tiny">{r.current.regen.text}</div></div>
        </div>
        <div className="label">Akku nach Belastungsart</div>
        <div className="dims">{DIMS.map(d => <div key={d}><span>{DIM_LABEL[d]} {pct(r.current.e[d])}</span><Bar value={r.current.e[d]} color={energyColor(r.current.e[d], r.risk.quality)} /></div>)}</div>
        <div className="label">Belastung im Verhältnis zu dem, was du verträgst</div>
        <div className="grid3">{([['24 h', r.current.load.h24, 1], ['48 h', r.current.load.h48, 2], ['72 h', r.current.load.h72, 3]] as const).map(([l, v, dd]) => { const x = v / (Math.max(1, r.current.capacityToday) * dd); return <div key={l}><div className="muted tiny">{l}</div><div className="mid" style={{ color: COLORS[x < 0.6 ? 'green' : x < 0.9 ? 'yellow' : x < 1.1 ? 'orange' : 'red'] }}>{String(Math.round(x * 10) / 10).replace('.', ',')}×</div></div>; })}</div>
        <p className="muted tiny">1× = so viel, wie du geschätzt in dieser Zeit verträgst.</p>
        {r.activeTriggers.length > 0 && <div className="muted small">Aktive Einflussfaktoren (24–48 h): {r.activeTriggers.map(trigLabel).join(', ')}</div>}
        <Details summary="Wie die Prozente entstehen: einfach erklärt"><SimpleExplain /></Details>
      </Card>

      <Card title="Aktueller Risikoindex – Einflussfaktoren" right={<span className="pill" style={{ borderColor: COLORS[r.risk.color], color: COLORS[r.risk.color] }}>{r.risk.index} ± {r.risk.uncertainty}</span>}>
        <p className="small">Datengrundlage: <b>{r.risk.qualityLabel}</b> ({round(r.risk.quality * 100)} %). Der Index ist eine transparente Heuristik aus den Faktoren unten – <b>keine Wahrscheinlichkeit</b>. Ein niedriger Wert ist keine Garantie.</p>
        {r.risk.contributions.map(c => (
          <div key={c.key} className="contrib">
            <div className="row between"><span>{c.label}</span><b>{c.points} <span className="muted tiny">/ {c.max}</span></b></div>
            <div className="bar"><i style={{ width: `${c.max ? (c.points / c.max) * 100 : 0}%`, background: c.points > c.max * 0.5 ? 'var(--orange)' : 'var(--accent)' }} /></div>
            <div className="muted tiny">{c.text}{c.missing ? ' · Daten fehlen' : ''}</div>
          </div>
        ))}
        {r.riskDelta.length > 0 && <><div className="label">Veränderung seit gestern</div>{r.riskDelta.map(d => <div key={d.label} className="row between small"><span>{d.label}</span><b style={{ color: d.diff > 0 ? 'var(--orange)' : 'var(--green)' }}>{d.diff > 0 ? '+' : ''}{d.diff}</b></div>)}</>}
      </Card>

      <Card title="Statistische Wahrscheinlichkeit">
        {prob.available ? <>
          <div className="big">{round((prob.prob || 0) * 100)} %</div>
          <p className="small">geschätzte Wahrscheinlichkeit, dass in den nächsten 3 Tagen ein Crash beginnt.</p>
          <p className="muted tiny">{prob.reason} Grundlage: {prob.n} Tage, {prob.crashes} Crashs. Prüfung an späteren Daten: Brier {round(prob.brier || 0, 3)} vs. Grundrate {round(prob.baseBrier || 0, 3)} (kleiner = besser).</p>
        </> : <p className="small">{prob.reason}</p>}
      </Card>

      <Simulator />
    </div>
  );
}

function nextWeekday(now: number, wdTarget: number) { const d = new Date(now).getDay(); return ((wdTarget - d + 7) % 7) || 7; }

function Simulator() {
  const { data, r, now } = useStore();
  const [changes, setChanges] = useState<Change[]>([]);
  const [baseChanges, setBaseChanges] = useState<Change[]>([]);
  const [title, setTitle] = useState<string | null>(null);
  const [form, setForm] = useState<{ kind: Change['kind']; typeId: string; day: number; hour: number; durationMin: number; position: Position; eventKind: EventKind; eventId: string }>({ kind: 'aktivitaet', typeId: 'duschen-warm', day: 0, hour: Math.min(22, new Date(now).getHours() + 1), durationMin: 15, position: 'stehend', eventKind: 'Arzttermin', eventId: '' });
  const today = dayStart(now);
  const nowH = new Date(now).getHours() + 1;
  const presets: { label: string; ch: Omit<Change, 'id'>[]; base?: Omit<Change, 'id'>[] }[] = [
    { label: 'Heute noch duschen', ch: [{ kind: 'aktivitaet', typeId: 'duschen-haare', day: 0, hour: Math.min(22, nowH), durationMin: 20, position: 'stehend' }] },
    { label: 'Morgen einkaufen', ch: [{ kind: 'termin', eventKind: 'Einkauf', day: 1, hour: 11 }] },
    { label: 'Heute mehrere Stunden spielen', ch: [{ kind: 'aktivitaet', typeId: 'gaming-konz', day: 0, hour: Math.min(20, nowH), durationMin: 180, position: 'sitzend' }] },
    { label: 'Zwei Termine an Folgetagen', ch: [{ kind: 'termin', eventKind: 'Arzttermin', day: 1, hour: 10 }, { kind: 'termin', eventKind: 'Behördentermin', day: 2, hour: 10 }] },
    { label: 'Zusätzlicher Ruhetag morgen', ch: [{ kind: 'ruhetag', day: 1 }] },
    { label: 'Duschen sitzend statt stehend', base: [{ kind: 'aktivitaet', typeId: 'duschen-warm', day: 0, hour: Math.min(22, nowH), durationMin: 15, position: 'stehend' }], ch: [{ kind: 'aktivitaet', typeId: 'duschen-warm', day: 0, hour: Math.min(22, nowH), durationMin: 15, position: 'sitzend' }] },
    { label: 'Arzttermin am Mittwoch', ch: [{ kind: 'termin', eventKind: 'Arzttermin', day: nextWeekday(now, 3), hour: 10 }] },
  ];

  const sim = useMemo(() => {
    if (!changes.length && !baseChanges.length) return null;
    const all = [...changes, ...baseChanges];
    const maxDay = Math.max(0, ...all.map(c => ('day' in c ? c.day : 0)));
    const horizon = Math.min(21, Math.max(14, maxDay + 8)); // lang genug für Folgetage und Regenerationsdauer
    const build = (chs: Change[]) => {
      const extra: Segment[] = []; const removed = new Set<string>(); const rest = new Set<string>();
      for (const c of chs) {
        if (c.kind === 'aktivitaet') { const t = data.types.find(x => x.id === c.typeId); if (!t) continue; for (const seg of activitySegments({ id: c.id, typeId: t.id, name: t.name, start: addDays(today, c.day) + c.hour * HOUR, durationMin: c.durationMin, position: c.position }, t, data.settings.triggerWeights)) extra.push({ ...seg, source: 'x:' + c.id }); }
        if (c.kind === 'termin') { const ev: CalEvent = { id: c.id, title: c.eventKind, kind: c.eventKind, start: addDays(today, c.day) + c.hour * HOUR, status: 'geplant', ...EVENT_TEMPLATES[c.eventKind] } as CalEvent; extra.push(...eventSegments(ev, data.types).map(s => ({ ...s, source: 'x:' + c.id }))); }
        if (c.kind === 'entfernen') removed.add(c.eventId);
        if (c.kind === 'ruhetag') { rest.add(dayKey(addDays(today, c.day))); data.events.filter(e => dayKey(e.start) === dayKey(addDays(today, c.day)) && !e.medical).forEach(e => removed.add(e.id)); }
      }
      return run(data, now, { extraSegments: extra, removedEvents: removed, restDays: rest, noRetro: true, horizon });
    };
    const plan = build([]);
    const A: EngineResult = baseChanges.length ? build(baseChanges) : plan;
    const B = build(changes);
    const firstDay = Math.min(...all.map(c => ('day' in c ? c.day : 0)));
    const k = dayKey(addDays(today, firstDay));
    return { A, B, recA: baseChanges.length ? recoveryDays(A, plan, k) : 0, recB: recoveryDays(B, plan, k), k, horizon };
  }, [changes, baseChanges, data, r, now]);

  const applyPreset = (p: typeof presets[number]) => { setTitle(p.label); setChanges(p.ch.map(c => ({ ...c, id: uid() }) as Change)); setBaseChanges((p.base || []).map(c => ({ ...c, id: uid() }) as Change)); };
  const addChange = () => {
    const f = form; let c: Change;
    if (f.kind === 'aktivitaet') c = { id: uid(), kind: 'aktivitaet', typeId: f.typeId, day: f.day, hour: f.hour, durationMin: f.durationMin, position: f.position };
    else if (f.kind === 'termin') c = { id: uid(), kind: 'termin', eventKind: f.eventKind, day: f.day, hour: f.hour };
    else if (f.kind === 'entfernen') { if (!f.eventId) return; c = { id: uid(), kind: 'entfernen', eventId: f.eventId }; }
    else c = { id: uid(), kind: 'ruhetag', day: f.day };
    setTitle(null); setChanges(x => [...x, c]);
  };
  const describe = (c: Change) => {
    if (c.kind === 'aktivitaet') return `${data.types.find(t => t.id === c.typeId)?.name} · ${relDay(addDays(today, c.day), now)} ${c.hour}:00 · ${c.durationMin} min · ${c.position}`;
    if (c.kind === 'termin') return `${c.eventKind} · ${relDay(addDays(today, c.day), now)} ${c.hour}:00`;
    if (c.kind === 'entfernen') return `Ohne Termin „${data.events.find(e => e.id === c.eventId)?.title}“`;
    return `Ruhetag ${relDay(addDays(today, c.day), now)}`;
  };
  const days = (sim ? sim.B.forecast : r.forecast).map(f => wd(f.t));
  const future = data.events.filter(e => e.start > now && e.start < addDays(today, 7) && e.status === 'geplant');
  const dayOpts = [0, 1, 2, 3, 4, 5, 6];
  const dayLabels = Object.fromEntries(dayOpts.map(d => [String(d), relDay(addDays(today, d), now)]));
  return (
    <Card title="Was-wäre-wenn-Simulator">
      <p className="muted small">Szenarien ausprobieren – deine echten Daten bleiben unverändert.</p>
      <div className="chips">{presets.map(p => <button key={p.label} className={`chip ${title === p.label ? 'on' : ''}`} onClick={() => applyPreset(p)}>{p.label}</button>)}</div>
      <Details summary="Eigenes Szenario zusammenstellen">
        <Chips options={['aktivitaet', 'termin', 'entfernen', 'ruhetag'] as Change['kind'][]} value={form.kind} onChange={v => v && setForm({ ...form, kind: v })} labels={{ aktivitaet: '+ Aktivität', termin: '+ Termin', entfernen: '− Termin', ruhetag: '+ Ruhetag' }} />
        {form.kind === 'aktivitaet' && <>
          <Select label="Aktivität" value={form.typeId} options={data.types.map(t => t.id)} labels={Object.fromEntries(data.types.map(t => [t.id, t.name]))} onChange={v => { const t = data.types.find(x => x.id === v)!; setForm({ ...form, typeId: v, durationMin: t.defaultMin, position: t.position }); }} />
          <div className="grid2"><Num label="Dauer" unit="min" value={form.durationMin} onChange={v => setForm({ ...form, durationMin: v || 10 })} /><Num label="Uhrzeit" unit="Uhr" value={form.hour} min={0} max={23} onChange={v => setForm({ ...form, hour: Math.max(0, Math.min(23, v ?? 12)) })} /></div>
          <Chips options={['liegend', 'sitzend', 'stehend', 'wechselnd'] as Position[]} value={form.position} onChange={v => v && setForm({ ...form, position: v })} />
        </>}
        {form.kind === 'termin' && <><Select label="Art" value={form.eventKind} options={EVENT_KINDS} onChange={v => setForm({ ...form, eventKind: v })} /><Num label="Uhrzeit" unit="Uhr" value={form.hour} onChange={v => setForm({ ...form, hour: Math.max(0, Math.min(23, v ?? 10)) })} /></>}
        {form.kind === 'entfernen' && (future.length ? <Select label="Termin" value={form.eventId || future[0].id} options={future.map(e => e.id)} labels={Object.fromEntries(future.map(e => [e.id, `${e.title} (${relDay(e.start, now)})`]))} onChange={v => setForm({ ...form, eventId: v })} /> : <p className="muted small">Keine geplanten Termine in den nächsten 7 Tagen.</p>)}
        {form.kind !== 'entfernen' && <><div className="label">Tag</div><Chips options={dayOpts.map(String)} value={String(form.day)} onChange={v => v !== undefined && setForm({ ...form, day: Number(v) })} labels={dayLabels} /></>}
        <Btn small onClick={() => { if (form.kind === 'entfernen' && !form.eventId && future[0]) { setChanges(x => [...x, { id: uid(), kind: 'entfernen', eventId: future[0].id }]); setTitle(null); } else addChange(); }}>Zum Szenario hinzufügen</Btn>
      </Details>
      {(changes.length > 0 || baseChanges.length > 0) && <div className="scenario">
        {baseChanges.length > 0 && <div className="small"><b>A (Vergleich):</b> {baseChanges.map(describe).join('; ')}</div>}
        <div className="small"><b>{baseChanges.length ? 'B' : 'Szenario'}:</b> {changes.map(describe).join('; ')}</div>
        <button className="link" onClick={() => { setChanges([]); setBaseChanges([]); setTitle(null); }}>Zurücksetzen</button>
      </div>}
      {sim ? <>
        <div className="label">Tagesakku (Tiefstwert des Tages, %)</div>
        <LineChart labels={days} yMax={100} series={[
          { name: baseChanges.length ? 'A' : 'Aktueller Plan', color: 'var(--muted)', values: sim.A.forecast.map(f => f.eMin), dashed: true },
          { name: baseChanges.length ? 'B' : 'Mit Szenario', color: 'var(--accent)', values: sim.B.forecast.map(f => f.eMin), band: sim.B.forecast.map(f => [f.eMin - f.risk.uncertainty * 0.6, f.eMin + f.risk.uncertainty * 0.6]) },
        ]} />
        <div className="label">Crash-Risikoindex</div>
        <LineChart labels={days} yMax={100} series={[
          { name: baseChanges.length ? 'A' : 'Aktueller Plan', color: 'var(--muted)', values: sim.A.forecast.map(f => f.risk.index), dashed: true },
          { name: baseChanges.length ? 'B' : 'Mit Szenario', color: 'var(--red)', values: sim.B.forecast.map(f => f.risk.index), band: sim.B.forecast.map(f => [f.risk.index - f.risk.uncertainty, f.risk.index + f.risk.uncertainty]) },
        ]} />
        <div className="label">Erwartete Regenerationsdauer</div>
        <BarChart height={110} labels={[baseChanges.length ? 'A' : 'Aktueller Plan', baseChanges.length ? 'B' : 'Mit Szenario']}
          values={[sim.recA ?? sim.horizon, sim.recB ?? sim.horizon]} colors={['var(--muted)', 'var(--accent)']} unit=" Tage" />
        <div className="grid2">
          {[[baseChanges.length ? 'A' : 'Aktueller Plan', sim.recA], [baseChanges.length ? 'B' : 'Mit Szenario', sim.recB]].map(([l, v]) => (
            <div key={String(l)} className="mini card"><div className="muted tiny">{l}</div><div className="mid">{v === null ? `> ${sim.horizon} Tage` : v === 0 ? 'keine spürbare' : v === 1 ? '≈ 1 Tag' : `≈ ${v} Tage`}</div></div>
          ))}
        </div>
        <table className="tbl small"><thead><tr><th>Tag</th><th>Akku (Tiefstwert)</th><th>Risiko</th></tr></thead><tbody>
          {sim.B.forecast.map((f, i) => { const a = sim.A.forecast[i]; const d = f.risk.index - a.risk.index; return <tr key={f.key}><td>{relDay(f.t, now)}</td><td>{pct(a.eMin)} → <b>{pct(f.eMin)}</b></td><td>{a.risk.index} → <b style={{ color: COLORS[f.risk.color] }}>{f.risk.index}</b>{d ? <span className="muted tiny"> ({d > 0 ? '+' : ''}{d})</span> : null} <span className="muted tiny">±{f.risk.uncertainty}</span></td></tr>; })}
        </tbody></table>
        <p className="muted tiny">Regenerationsdauer = Tage nach dem ersten veränderten Tag, bis dein Akku morgens wieder auf dem Niveau deines unveränderten Plans liegt (höchstens 3 % darunter). Je weiter in der Zukunft, desto unsicherer. Keine Garantie.</p>
      </> : <Empty>Wähle oben ein Beispiel oder stelle ein eigenes Szenario zusammen.</Empty>}
    </Card>
  );
}
export { fmtTime };
