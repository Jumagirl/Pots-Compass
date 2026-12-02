import React, { useMemo, useState } from 'react';
import { useStore } from '../store';
import type { ActivityEntry, ActivityType, Delayed, Position } from '../types';
import { Btn, Card, Chips, Details, Empty, Num, Scale, Select, Sheet, Text, Toggle, COLORS } from '../ui/common';
import { activitySegment, lpLevel, typeLoad } from '../model/load';
import { fmtDT, fmtMin, fromLocalInput, round, toLocalInput, uid, dayKey, relDay, fmtTime } from '../util';

const POS: Position[] = ['liegend', 'sitzend', 'stehend', 'wechselnd'];
const DUR = [5, 10, 15, 30, 45, 60, 90, 120, 180];

export function ActivityForm({ type, entry, onDone }: { type?: ActivityType; entry?: ActivityEntry; onDone: () => void }) {
  const { data, save, remove, r, toast } = useStore();
  const t = type || data.types.find(x => x.id === entry?.typeId);
  const [e, setE] = useState<ActivityEntry>(() => entry ? { ...entry } : {
    id: uid(), typeId: t!.id, name: t!.name, start: Date.now() - (t!.defaultMin) * 60000, durationMin: t!.defaultMin, position: t!.position,
  });
  const [more, setMore] = useState(!data.settings.simple && !!entry);
  const set = (p: Partial<ActivityEntry>) => setE(x => ({ ...x, ...p }));
  const seg = activitySegment(e, t);
  const lv = lpLevel(seg.lp, r.current.capacityToday);
  const dims = { ...(t?.dims || { phys: 3, ortho: 3, cog: 3, emo: 1 }), ...(e.dims || {}) };
  return (
    <form onSubmit={async ev => { ev.preventDefault(); await save('activities', e); toast(`„${e.name}“ gespeichert`); onDone(); }}>
      <div className="row between"><div><b>{e.name}</b><div className="muted tiny">Belastung {round(e.load ?? typeLoad(t), 1)}/10 · {t?.category}</div></div>
        <span className="pill" style={{ borderColor: COLORS[lv.color], color: COLORS[lv.color] }}>{round(seg.lp, 1)} BP · {lv.label}</span></div>
      <div className="label">Dauer</div>
      <Chips options={DUR} value={e.durationMin} onChange={v => v && set({ durationMin: v })} labels={Object.fromEntries(DUR.map(d => [d, fmtMin(d)]))} />
      <div className="label">Körperposition</div>
      <Chips options={POS} value={e.position} onChange={v => v && set({ position: v })} />
      <label className="field"><span>Beginn</span><input type="datetime-local" value={toLocalInput(e.start)} onChange={ev => set({ start: fromLocalInput(ev.target.value) })} /></label>
      <Details summary="Mehr Angaben (optional)" open={more}>
        <Num label="Dauer genau" unit="min" value={e.durationMin} onChange={v => set({ durationMin: v || 1 })} />
        <Scale label="Gesamtbelastung dieses Mal" value={e.load} onChange={v => set({ load: v })} hint={`Leer = Katalogwert (${round(typeLoad(t), 1)})`} />
        <Scale label="Körperliche Belastung" value={e.dims?.phys} onChange={v => set({ dims: { ...e.dims, phys: v } })} hint={`Standard ${dims.phys}`} />
        <Scale label="Orthostatische Belastung" value={e.dims?.ortho} onChange={v => set({ dims: { ...e.dims, ortho: v } })} hint={`Standard ${dims.ortho}`} />
        <Scale label="Kognitive Belastung" value={e.dims?.cog} onChange={v => set({ dims: { ...e.dims, cog: v } })} hint={`Standard ${dims.cog}`} />
        <Scale label="Emotionale Belastung" value={e.dims?.emo} onChange={v => set({ dims: { ...e.dims, emo: v } })} hint={`Standard ${dims.emo}`} />
        <div className="grid2">
          <Num label="Umgebungstemp." unit="°C" value={e.tempC} onChange={v => set({ tempC: v })} />
          <Num label="Ø Puls" unit="/min" value={e.hrAvg} onChange={v => set({ hrAvg: v })} />
          <Num label="Max. Puls" unit="/min" value={e.hrMax} onChange={v => set({ hrMax: v })} />
          <Num label="Erholungszeit" unit="min" value={e.recoveryMin} onChange={v => set({ recoveryMin: v })} />
        </div>
        <Scale label="Symptome vorher" value={e.symBefore} onChange={v => set({ symBefore: v })} />
        <Scale label="Symptome währenddessen" value={e.symDuring} onChange={v => set({ symDuring: v })} />
        <Scale label="Symptome danach" value={e.symAfter} onChange={v => set({ symAfter: v })} />
        <Scale label="Subjektiver Energieverbrauch" value={e.energyCost} onChange={v => set({ energyCost: v })} hint="Hilft der App, den Belastungswert an dich anzupassen." />
        <div className="label">Zeitverzögerte Verschlechterung</div>
        <Chips options={['nein', 'leicht', 'deutlich'] as Delayed[]} value={e.delayed} onChange={v => set({ delayed: v })} />
        <Text label="Notiz" value={e.note} onChange={v => set({ note: v })} area />
      </Details>
      <div className="row gap">
        <Btn type="submit" full>Speichern</Btn>
        {entry && <Btn kind="danger" onClick={async () => { if (confirm('Eintrag löschen?')) { await remove('activities', e.id); onDone(); } }}>Löschen</Btn>}
      </div>
      {!more && <button type="button" className="link" onClick={() => setMore(true)}>Details hinzufügen</button>}
    </form>
  );
}

export function QuickActivities({ onPick }: { onPick: (t: ActivityType) => void }) {
  const { data } = useStore();
  const favs = data.types.filter(t => t.favorite);
  return <div className="quick">{favs.map(t => <button key={t.id} onClick={() => onPick(t)}><b>{t.name}</b><span>{round(typeLoad(t), 1)}</span></button>)}</div>;
}

export function Activities() {
  const { data, save, now } = useStore();
  const [pick, setPick] = useState<ActivityType | null>(null);
  const [edit, setEdit] = useState<ActivityEntry | null>(null);
  const [q, setQ] = useState('');
  const [cat, setCat] = useState<string | undefined>();
  const [newType, setNewType] = useState(false);
  const cats = [...new Set(data.types.map(t => t.category))];
  const list = data.types.filter(t => (!cat || t.category === cat) && t.name.toLowerCase().includes(q.toLowerCase())).sort((a, b) => Number(b.favorite) - Number(a.favorite) || a.load - b.load);
  const recent = useMemo(() => [...data.activities].sort((a, b) => b.start - a.start).slice(0, 40), [data.activities]);
  const segOf = (a: ActivityEntry) => activitySegment(a, data.types.find(t => t.id === a.typeId));
  let lastDay = '';
  return (
    <div className="page">
      <Card title="Schnell erfassen" right={<span className="muted tiny">Favoriten</span>}>
        <QuickActivities onPick={setPick} />
      </Card>
      <Card title="Aktivitätskatalog" right={<button className="link" onClick={() => setNewType(true)}>+ Eigene</button>}>
        <input className="search" placeholder="Suchen …" value={q} onChange={e => setQ(e.target.value)} />
        <Chips options={cats} value={cat} onChange={setCat} />
        <div className="catalog">
          {list.map(t => (
            <div key={t.id} className="cat-item">
              <button className="star" aria-label={t.favorite ? 'Favorit entfernen' : 'Als Favorit markieren'} onClick={() => save('types', { ...t, favorite: !t.favorite })}>{t.favorite ? '★' : '☆'}</button>
              <button className="cat-main" onClick={() => setPick(t)}><span>{t.name}</span><span className="muted tiny">{t.position} · Belastung {round(typeLoad(t), 1)}{t.learnedOffset ? ` (Start ${t.load})` : ''}</span></button>
            </div>
          ))}
        </div>
        <p className="muted tiny">Alle Belastungswerte sind editierbare Startschätzungen, keine medizinisch validierten Werte. Bearbeiten unter Einstellungen → Aktivitätskatalog.</p>
      </Card>
      <Card title="Zuletzt erfasst">
        {!recent.length && <Empty>Noch keine Aktivitäten. Tippe oben auf einen Favoriten.</Empty>}
        {recent.map(a => {
          const k = dayKey(a.start); const head = k !== lastDay ? (lastDay = k, <div key={'h' + k} className="day-h">{relDay(a.start, now)}</div>) : null;
          const sg = segOf(a); const lv = lpLevel(sg.lp, data.settings.baseCapacity);
          return <React.Fragment key={a.id}>{head}<button className="row between item btn-row" onClick={() => setEdit(a)}><div><b>{a.name}</b><div className="muted tiny">{fmtTime(a.start)} · {fmtMin(a.durationMin)} · {a.position}</div></div><span className="pill" style={{ borderColor: COLORS[lv.color], color: COLORS[lv.color] }}>{round(sg.lp, 1)} BP</span></button></React.Fragment>;
        })}
      </Card>
      <Sheet open={!!pick} onClose={() => setPick(null)} title="Aktivität erfassen">{pick && <ActivityForm type={pick} onDone={() => setPick(null)} />}</Sheet>
      <Sheet open={!!edit} onClose={() => setEdit(null)} title="Eintrag bearbeiten">{edit && <ActivityForm entry={edit} onDone={() => setEdit(null)} />}</Sheet>
      <Sheet open={newType} onClose={() => setNewType(false)} title="Eigene Aktivität">{newType && <TypeForm onDone={() => setNewType(false)} />}</Sheet>
    </div>
  );
}

export function TypeForm({ type, onDone }: { type?: ActivityType; onDone: () => void }) {
  const { save, saveMany, remove, toast, data, setSettings } = useStore();
  const [t, setT] = useState<ActivityType>(() => type ? { ...type, dims: { ...type.dims } } : { id: uid(), name: '', load: 3, learnedOffset: 0, dims: { phys: 3, ortho: 3, cog: 3, emo: 1 }, position: 'sitzend', category: 'Eigene', favorite: true, custom: true, defaultMin: 30, tags: [] });
  const set = (p: Partial<ActivityType>) => setT(x => ({ ...x, ...p }));
  return (
    <form onSubmit={async e => {
      e.preventDefault(); if (!t.name.trim()) return;
      if (type && (type.learnedOffset !== t.learnedOffset || type.load !== t.load)) {
        // manuelle Änderung: gelernte Anpassungen dieser Aktivität als zurückgenommen markieren und sperren
        const tg = 'activity:' + t.id;
        const act = data.adjustments.filter(a => a.target === tg && a.active);
        if (act.length) await saveMany('adjustments', act.map(a => ({ ...a, active: false })));
        if (!data.settings.locks.includes(tg)) await setSettings({ locks: [...data.settings.locks, tg] });
      }
      await save('types', t); toast('Aktivität gespeichert'); onDone();
    }}>
      <Text label="Name" value={t.name} onChange={v => set({ name: v })} />
      <Scale label="Startbelastung" value={t.load} onChange={v => set({ load: v ?? 0 })} />
      {t.learnedOffset !== 0 && <div className="row between"><span className="muted small">Gelernte Anpassung: {t.learnedOffset > 0 ? '+' : ''}{t.learnedOffset}</span><Btn small kind="ghost" onClick={() => set({ learnedOffset: 0 })}>Zurücksetzen</Btn></div>}
      <Scale label="Körperlich" value={t.dims.phys} onChange={v => set({ dims: { ...t.dims, phys: v ?? 0 } })} />
      <Scale label="Orthostatisch" value={t.dims.ortho} onChange={v => set({ dims: { ...t.dims, ortho: v ?? 0 } })} />
      <Scale label="Kognitiv" value={t.dims.cog} onChange={v => set({ dims: { ...t.dims, cog: v ?? 0 } })} />
      <Scale label="Emotional" value={t.dims.emo} onChange={v => set({ dims: { ...t.dims, emo: v ?? 0 } })} />
      <Select label="Übliche Position" value={t.position} options={POS} onChange={v => set({ position: v })} />
      <Text label="Kategorie" value={t.category} onChange={v => set({ category: v })} />
      <Num label="Übliche Dauer" unit="min" value={t.defaultMin} onChange={v => set({ defaultMin: v || 15 })} />
      <Toggle label="Favorit (Schnellzugriff)" value={t.favorite} onChange={v => set({ favorite: v })} />
      <div className="row gap"><Btn type="submit" full>Speichern</Btn>{type?.custom && <Btn kind="danger" onClick={async () => { if (confirm('Aktivität aus dem Katalog löschen? Bisherige Einträge bleiben erhalten.')) { await remove('types', t.id); onDone(); } }}>Löschen</Btn>}</div>
    </form>
  );
}
export { fmtDT };
