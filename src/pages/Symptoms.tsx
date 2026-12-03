import { dayCost, capCost } from '../model/load';
import React, { useEffect, useRef, useState } from 'react';
import { useStore } from '../store';
import type { CheckIn, CheckKind, Crash, CrashCategory, StandTest } from '../types';
import { Btn, Card, Chips, Details, Empty, Num, Scale, Sheet, Tabs, Text, Toggle, COLORS, Select } from '../ui/common';
import { BarChart } from '../ui/charts';
import { SYMPTOMS, symLabel, TAP_TRIGGERS, trigLabel, WARNINGS, TRIGGERS } from '../catalog';
import { CATEGORY_LABEL, retrospective } from '../model/crash';
import { checkinCore } from '../model/engine';
import { addDays, dayKey, dayStart, DAY, fmtDate, fmtDT, fmtTime, fromLocalInput, isNum, relDay, round, toLocalInput, uid, wd } from '../util';

export function CheckInForm({ kind, entry, onDone }: { kind: CheckKind; entry?: CheckIn; onDone: () => void }) {
  const { data, save, remove, toast } = useStore();
  const s = data.settings;
  const [c, setC] = useState<CheckIn>(() => entry ? { ...entry, symptoms: { ...entry.symptoms } } : { id: uid(), ts: Date.now(), kind, symptoms: {}, triggers: [], warnings: [] });
  const set = (p: Partial<CheckIn>) => setC(x => ({ ...x, ...p }));
  const sym = (k: string, v?: number) => setC(x => { const o = { ...x.symptoms }; if (v === undefined) delete o[k]; else o[k] = v; return { ...x, symptoms: o }; });
  const full = c.kind === 'ausfuehrlich';
  const morning = c.kind === 'morgen' || full;
  const evening = c.kind === 'abend' || full;
  const others = SYMPTOMS.filter(x => !s.coreSymptoms.includes(x.key));
  const hasWarn = c.warnings.length > 0 || (c.symptoms.brustenge ?? 0) >= 8 || (c.symptoms.atemnot ?? 0) >= 8 || c.syncopeSlowRecovery;
  return (
    <form onSubmit={async e => { e.preventDefault(); await save('checkins', c); toast('Check-in gespeichert'); onDone(); }}>
      {!entry && <Chips options={['morgen', 'abend', 'ausfuehrlich'] as CheckKind[]} value={c.kind} onChange={v => v && set({ kind: v })} labels={{ morgen: 'Morgen', abend: 'Abend', ausfuehrlich: 'Ausführlich' }} />}
      {s.coreSymptoms.map(k => <Scale key={k} label={symLabel(k)} value={c.symptoms[k]} onChange={v => sym(k, v)} />)}
      {morning && <>
        <div className="label">Schlafdauer</div>
        <Chips options={[4, 5, 6, 7, 8, 9, 10]} value={c.sleepHours} onChange={v => set({ sleepHours: v })} labels={{ 4: '≤4 h', 10: '≥10 h', 5: '5 h', 6: '6 h', 7: '7 h', 8: '8 h', 9: '9 h' }} />
        <Scale label="Schlafqualität (10 = sehr gut)" value={c.sleepQuality} onChange={v => set({ sleepQuality: v })} invert />
      </>}
      <Scale label="Wie belastbar fühlst du dich? (10 = sehr)" value={c.capacity} onChange={v => set({ capacity: v })} invert />
      {evening && <>
        <div className="label">Getrunken</div>
        <Chips options={[1, 1.5, 2, 2.5, 3]} value={c.fluidsL} onChange={v => set({ fluidsL: v })} labels={{ 1: '≤1 l', 1.5: '1,5 l', 2: '2 l', 2.5: '2,5 l', 3: '≥3 l' }} />
        <div className="label">Gegessen</div>
        <Chips options={['ausreichend', 'teilweise', 'wenig']} value={c.food} onChange={v => set({ food: v })} />
        <div className="label">Elektrolyte</div>
        <Chips options={['ja', 'nein']} value={c.electrolytes === undefined ? undefined : c.electrolytes ? 'ja' : 'nein'} onChange={v => set({ electrolytes: v === undefined ? undefined : v === 'ja' })} />
        <div className="label">Präsynkopen (beinahe ohnmächtig)</div>
        <Chips options={[0, 1, 2, 3, 5]} value={c.presyncope} onChange={v => set({ presyncope: v })} labels={{ 5: '≥5' }} />
        <div className="label">Ohnmachten (Synkopen)</div>
        <Chips options={[0, 1, 2]} value={c.syncope} onChange={v => set({ syncope: v })} labels={{ 2: '≥2' }} />
        {(c.syncope ?? 0) > 0 && <Toggle label="Nicht rasch wieder erholt" value={!!c.syncopeSlowRecovery} onChange={v => set({ syncopeSlowRecovery: v })} />}
        {s.cycleTracking && <Toggle label="Periode heute" value={!!c.period} onChange={v => set({ period: v })} />}
        <div className="label">Einflussfaktoren heute</div>
        <Chips multi options={full ? TRIGGERS.filter(t => !t.derived).map(t => t.key).filter(k => !['wenigTrinken', 'wenigEssen', 'keineElektrolyte', 'schlafmangel', 'periode'].includes(k)) : TAP_TRIGGERS} value={c.triggers} onChange={v => set({ triggers: v })} labels={Object.fromEntries(TRIGGERS.map(t => [t.key, t.label]))} />
      </>}
      <Details summary="Weitere Symptome" open={full}>
        {others.map(x => <Scale key={x.key} label={x.label} value={c.symptoms[x.key]} onChange={v => sym(x.key, v)} />)}
      </Details>
      <Details summary="Puls, SpO₂, Blutdruck" open={full}>
        <div className="grid2">
          <Num label="Ruhepuls" unit="/min" value={c.hrRest} onChange={v => set({ hrRest: v })} />
          <Num label="SpO₂" unit="%" value={c.spo2} onChange={v => set({ spo2: v })} />
          <Num label="Puls liegend" unit="/min" value={c.hrLying} onChange={v => set({ hrLying: v })} />
          <Num label="Puls sitzend" unit="/min" value={c.hrSitting} onChange={v => set({ hrSitting: v })} />
          <Num label="Puls stehend" unit="/min" value={c.hrStanding} onChange={v => set({ hrStanding: v })} />
          <Num label="RR systolisch (optional)" unit="mmHg" value={c.bpSys} onChange={v => set({ bpSys: v })} />
          <Num label="RR diastolisch (optional)" unit="mmHg" value={c.bpDia} onChange={v => set({ bpDia: v })} />
        </div>
      </Details>
      <Details summary="Warnzeichen" open={full}>
        <Chips multi options={WARNINGS.map(w => w.key)} value={c.warnings} onChange={v => set({ warnings: v })} labels={Object.fromEntries(WARNINGS.map(w => [w.key, w.label]))} />
      </Details>
      {hasWarn && <div className="alert notfall">Bei akuten, schweren Beschwerden ruf bitte sofort den <b>Notruf 112</b>. Diese Zeichen gehören ärztlich abgeklärt – unabhängig von jeder Risikoberechnung.</div>}
      <Text label="Notiz" value={c.note} onChange={v => set({ note: v })} area />
      <label className="field"><span>Zeitpunkt</span><input type="datetime-local" value={toLocalInput(c.ts)} onChange={e => set({ ts: fromLocalInput(e.target.value) })} /></label>
      <div className="row gap"><Btn type="submit" full>Speichern</Btn>{entry && <Btn kind="danger" onClick={async () => { if (confirm('Check-in löschen?')) { await remove('checkins', c.id); onDone(); } }}>Löschen</Btn>}</div>
    </form>
  );
}

const STEPS = [1, 3, 5, 10] as const;
export function StandTestPanel({ onDone }: { onDone?: () => void }) {
  const { data, save, remove, toast } = useStore();
  const [t, setT] = useState<StandTest>({ id: uid(), ts: Date.now() });
  const [phase, setPhase] = useState<'vor' | 'liegen' | 'stehen' | 'fertig'>('vor');
  const [startAt, setStartAt] = useState(0); const [tick, setTick] = useState(0);
  const iv = useRef<any>();
  useEffect(() => () => clearInterval(iv.current), []);
  useEffect(() => {
    if (phase !== 'liegen' && phase !== 'stehen') return;
    iv.current = setInterval(() => setTick(Date.now()), 500); return () => clearInterval(iv.current);
  }, [phase]);
  const el = phase === 'liegen' || phase === 'stehen' ? Math.floor((tick - startAt) / 1000) : 0;
  const lastBuzz = useRef(-1);
  useEffect(() => {
    if (phase !== 'stehen') return; const m = Math.floor(el / 60);
    if ((STEPS as readonly number[]).includes(m) && el % 60 < 2 && lastBuzz.current !== m) { lastBuzz.current = m; try { navigator.vibrate?.([200, 100, 200]); } catch { /* */ } }
    if (phase === 'stehen' && el >= 10 * 60 + 30) setPhase('fertig');
  }, [el, phase]);
  const set = (p: Partial<StandTest>) => setT(x => ({ ...x, ...p }));
  const mmss = `${Math.floor(el / 60)}:${String(el % 60).padStart(2, '0')}`;
  const tests = [...data.standtests].sort((a, b) => b.ts - a.ts);
  const delta = (x: StandTest) => { const v = [x.m1, x.m3, x.m5, x.m10].filter(isNum); return isNum(x.lying) && v.length ? Math.max(...v) - x.lying : undefined; };
  const due = phase === 'stehen' ? STEPS.find(m => el >= m * 60 && !isNum((t as any)['m' + m])) : undefined;
  return (
    <div>
      <Card title="Stehtest mit Pulsoximeter">
        {phase === 'vor' && <>
          <p className="small">Leg dich 5 Minuten hin, miss dann Puls und SpO₂. Danach stehst du ruhig bis zu 10 Minuten; die App erinnert dich nach 1, 3, 5 und 10 Minuten (Vibration).</p>
          <div className="alert abklaeren small">Nur machen, wenn du dich heute sicher fühlst – am besten mit jemandem in der Nähe. Bei starkem Schwindel, Sehstörungen oder Übelkeit sofort hinsetzen oder hinlegen und den Test abbrechen.</div>
          <Btn full onClick={() => { setStartAt(Date.now()); setTick(Date.now()); setPhase('liegen'); }}>Liegephase starten (5 min)</Btn>
          <button className="link" onClick={() => setPhase('fertig')}>Werte direkt eintragen</button>
        </>}
        {phase === 'liegen' && <>
          <div className="timer">{mmss}</div>
          <p className="muted center">{el < 300 ? 'Ruhig liegen bleiben …' : 'Jetzt im Liegen messen:'}</p>
          <div className="grid2"><Num label="Puls liegend" unit="/min" value={t.lying} onChange={v => set({ lying: v })} /><Num label="SpO₂ liegend" unit="%" value={t.spo2Lying} onChange={v => set({ spo2Lying: v })} /></div>
          <Btn full disabled={!isNum(t.lying)} onClick={() => { setStartAt(Date.now()); setTick(Date.now()); lastBuzz.current = -1; setPhase('stehen'); }}>Aufstehen – Timer starten</Btn>
        </>}
        {phase === 'stehen' && <>
          <div className="timer">{mmss}</div>
          {due ? <p className="center"><b>Jetzt Puls nach {due} min eintragen</b></p> : <p className="muted center">Ruhig stehen, nicht laufen.</p>}
          <div className="grid2">{STEPS.map(m => <Num key={m} label={`nach ${m} min`} unit="/min" value={(t as any)['m' + m]} onChange={v => set({ ['m' + m]: v } as any)} />)}</div>
          <Num label="SpO₂ im Stehen" unit="%" value={t.spo2Stand} onChange={v => set({ spo2Stand: v })} />
          <div className="row gap"><Btn kind="danger" onClick={() => { set({ aborted: true }); setPhase('fertig'); }}>Abbrechen (Symptome)</Btn><Btn kind="soft" onClick={() => setPhase('fertig')}>Fertig</Btn></div>
        </>}
        {phase === 'fertig' && <>
          <div className="grid2">
            <Num label="Puls liegend" unit="/min" value={t.lying} onChange={v => set({ lying: v })} />
            {STEPS.map(m => <Num key={m} label={`nach ${m} min`} unit="/min" value={(t as any)['m' + m]} onChange={v => set({ ['m' + m]: v } as any)} />)}
            <Num label="SpO₂ liegend" unit="%" value={t.spo2Lying} onChange={v => set({ spo2Lying: v })} />
            <Num label="SpO₂ stehend" unit="%" value={t.spo2Stand} onChange={v => set({ spo2Stand: v })} />
            <Num label="RR syst. liegend (opt.)" unit="mmHg" value={t.bpSysLying} onChange={v => set({ bpSysLying: v })} />
            <Num label="RR syst. stehend (opt.)" unit="mmHg" value={t.bpSysStand} onChange={v => set({ bpSysStand: v })} />
          </div>
          <Toggle label="Vorzeitig abgebrochen" value={!!t.aborted} onChange={v => set({ aborted: v })} />
          <Scale label="Symptome während des Tests" value={t.symptoms} onChange={v => set({ symptoms: v })} />
          <Text label="Notiz" value={t.note} onChange={v => set({ note: v })} />
          {isNum(delta(t)) && <p className="small">Anstieg: <b>+{delta(t)} /min</b>. Das ist ein Messwert zur Dokumentation, keine Diagnose.</p>}
          <Btn full onClick={async () => { await save('standtests', t); toast('Stehtest gespeichert'); setT({ id: uid(), ts: Date.now() }); setPhase('vor'); onDone?.(); }}>Speichern</Btn>
        </>}
      </Card>
      <Card title="Bisherige Stehtests">
        {!tests.length && <Empty>Noch keine Stehtests.</Empty>}
        {tests.slice(0, 12).map(x => <div key={x.id} className="row between item"><div><b>{fmtDT(x.ts)}</b><div className="muted tiny">liegend {x.lying ?? '–'} → {[x.m1, x.m3, x.m5, x.m10].map(v => v ?? '–').join(' / ')}{x.aborted ? ' · abgebrochen' : ''}{isNum(x.spo2Stand) ? ` · SpO₂ ${x.spo2Stand} %` : ''}</div></div><div className="row gap"><b>{isNum(delta(x)) ? `+${delta(x)}` : ''}</b><button className="link danger" onClick={() => confirm('Stehtest löschen?') && remove('standtests', x.id)}>✕</button></div></div>)}
      </Card>
    </div>
  );
}

const CATS: CrashCategory[] = ['akut-orthostatisch', 'mehrtaegig', 'moegliche-PEM', 'unklar'];
export function CrashForm({ crash, onDone }: { crash?: Crash; onDone: () => void }) {
  const { save, remove, toast } = useStore();
  const [c, setC] = useState<Crash>(() => crash ? { ...crash } : { id: uid(), start: Date.now(), severity: 6, onset: 'unbekannt', symptoms: [], bedbound: false, triggers: [], category: 'unklar', auto: false, status: 'bestaetigt' });
  const set = (p: Partial<Crash>) => setC(x => ({ ...x, ...p }));
  return (
    <form onSubmit={async e => { e.preventDefault(); await save('crashes', { ...c, status: c.status === 'erkannt' ? 'bestaetigt' : c.status }); toast('Crash gespeichert'); onDone(); }}>
      {c.auto && c.status === 'erkannt' && <div className="alert abklaeren small">Automatisch erkannt. Mit „Speichern“ bestätigst du den Eintrag.</div>}
      <label className="field"><span>Beginn</span><input type="datetime-local" value={toLocalInput(c.start)} onChange={e => set({ start: fromLocalInput(e.target.value) })} /></label>
      <label className="field"><span>Ende (leer = andauernd)</span><input type="datetime-local" value={c.end ? toLocalInput(c.end) : ''} onChange={e => set({ end: e.target.value ? fromLocalInput(e.target.value) : undefined })} /></label>
      <Scale label="Schweregrad" value={c.severity} onChange={v => set({ severity: v ?? 0 })} />
      <div className="label">Beginn</div>
      <Chips options={['ploetzlich', 'schleichend', 'unbekannt'] as Crash['onset'][]} value={c.onset} onChange={v => v && set({ onset: v })} labels={{ ploetzlich: 'plötzlich', schleichend: 'schleichend', unbekannt: 'unklar' }} />
      <div className="label">Vorherrschende Symptome</div>
      <Chips multi options={SYMPTOMS.map(x => x.key)} value={c.symptoms} onChange={v => set({ symptoms: v })} labels={Object.fromEntries(SYMPTOMS.map(x => [x.key, x.label]))} />
      <Toggle label="Bettlägerig" value={c.bedbound} onChange={v => set({ bedbound: v })} />
      <Text label="Einschränkungen im Alltag" value={c.limitations} onChange={v => set({ limitations: v })} area />
      <div className="label">Mögliche Trigger</div>
      <Chips multi options={TRIGGERS.filter(t => !t.protective).map(t => t.key)} value={c.triggers} onChange={v => set({ triggers: v })} labels={Object.fromEntries(TRIGGERS.map(t => [t.key, t.label]))} />
      <Select label="Art der Verschlechterung (Dokumentation, keine Diagnose)" value={c.category} options={CATS} onChange={v => set({ category: v })} labels={CATEGORY_LABEL} />
      <Num label="Dauer der Regeneration" unit="Tage" value={c.recoveryDays} onChange={v => set({ recoveryDays: v })} />
      <label className="field"><span>Zurück auf persönlichem Ausgangsniveau am</span><input type="date" value={c.baselineReturn ? toLocalInput(c.baselineReturn).slice(0, 10) : ''} onChange={e => set({ baselineReturn: e.target.value ? new Date(e.target.value + 'T12:00').getTime() : undefined })} /></label>
      <Text label="Notiz" value={c.note} onChange={v => set({ note: v })} area />
      <div className="row gap wrap">
        <Btn type="submit" full>{c.status === 'erkannt' ? 'Bestätigen & speichern' : 'Speichern'}</Btn>
        {c.auto && <Btn kind="soft" onClick={async () => { await save('crashes', { ...c, status: 'verworfen' }); toast('Verworfen – wird nicht erneut vorgeschlagen'); onDone(); }}>Kein Crash</Btn>}
        {crash && <Btn kind="danger" onClick={async () => { if (confirm('Crash-Eintrag löschen?' + (c.auto ? ' Automatisch erkannte Crashs können danach erneut vorgeschlagen werden – „Kein Crash“ verhindert das.' : ''))) { await remove('crashes', c.id); onDone(); } }}>Löschen</Btn>}
      </div>
    </form>
  );
}

function Retro({ crash }: { crash: Crash }) {
  const { r } = useStore();
  const x = retrospective(r, crash);
  if (!x.days.length) return <Empty>Für die Woche vor diesem Crash gibt es keine Daten.</Empty>;
  return (
    <div>
      <BarChart labels={x.days.map(d => wd(d.t))} values={x.days.map(d => round(dayCost(d)))} compare={x.days.map(d => round(capCost(d)))} colors={x.days.map(d => (d.lp > d.capacity * 1.05 ? 'var(--orange)' : 'var(--accent)'))} unit=" %" />
      <p className="muted tiny">Balken = Akku-Verbrauch des Tages, gestrichelt = was du an dem Tag geschätzt vertragen hast.</p>
      <ul className="list small">
        <li>{x.over ? `${x.over} von 7 Tagen lagen über der geschätzten Belastbarkeit.` : 'Kein Tag lag deutlich über der geschätzten Belastbarkeit.'}</li>
        {isNum(x.symTrend) && <li>Symptome im Wochenverlauf: {x.symTrend > 0 ? '+' : ''}{round(x.symTrend, 1)}</li>}
        {x.trig.length > 0 && <li>Häufigste Einflussfaktoren: {x.trig.slice(0, 4).map(([k, n]) => `${trigLabel(k)} (${n}×)`).join(', ')}</li>}
        <li>Höchster Risikoindex der Woche: {x.riskMax}</li>
      </ul>
      <p className="muted tiny">Zusammenhänge, keine nachgewiesenen Ursachen.</p>
    </div>
  );
}

export function Symptoms() {
  const { data, now, remove } = useStore();
  const [tab, setTab] = useState<'checkin' | 'stehtest' | 'crash' | 'verlauf'>('checkin');
  const [kind, setKind] = useState<CheckKind>(new Date().getHours() < 15 ? 'morgen' : 'abend');
  const [formKey, setFormKey] = useState(0);
  const [editCk, setEditCk] = useState<CheckIn | null>(null);
  const [crashOpen, setCrashOpen] = useState<Crash | 'neu' | null>(null);
  const [retro, setRetro] = useState<Crash | null>(null);
  const crashes = [...data.crashes].sort((a, b) => b.start - a.start);
  const pending = crashes.filter(c => c.status === 'erkannt');
  const cks = [...data.checkins].sort((a, b) => b.ts - a.ts).slice(0, 60);
  return (
    <div className="page">
      <Tabs tabs={[{ key: 'checkin', label: 'Check-in' }, { key: 'stehtest', label: 'Stehtest' }, { key: 'crash', label: `Crashs${pending.length ? ` (${pending.length})` : ''}` }, { key: 'verlauf', label: 'Verlauf' }]} value={tab} onChange={setTab} />
      {tab === 'checkin' && <Card title={kind === 'ausfuehrlich' ? 'Ausführliche Erfassung' : `${kind === 'morgen' ? 'Morgen' : 'Abend'}-Check-in`} right={<span className="muted tiny">≈ 30–60 s</span>}>
        <CheckInForm key={formKey + kind} kind={kind} onDone={() => setFormKey(k => k + 1)} />
        <div className="row gap center-x"><button className="link" onClick={() => setKind(kind === 'ausfuehrlich' ? 'morgen' : 'ausfuehrlich')}>{kind === 'ausfuehrlich' ? 'Kurzer Check-in' : 'Alle Symptome ausführlich erfassen'}</button></div>
      </Card>}
      {tab === 'stehtest' && <StandTestPanel />}
      {tab === 'crash' && <>
        <Btn full onClick={() => setCrashOpen('neu')}>Crash dokumentieren</Btn>
        {pending.length > 0 && <div className="alert abklaeren small">{pending.length} automatisch erkannte Verschlechterung(en) – bitte prüfen: bestätigen, anpassen oder „Kein Crash“.</div>}
        {!crashes.length && <Empty>Noch keine Crashs dokumentiert. Die App schlägt Crashs automatisch vor, wenn deine Werte deutlich über deinem Normalniveau liegen.</Empty>}
        {crashes.map(c => (
          <Card key={c.id} className={c.status === 'verworfen' ? 'faded' : ''}>
            <div className="row between"><div><b>{fmtDate(c.start)}{c.end ? ` – ${fmtDate(c.end)}` : ' – andauernd'}</b> <span className="muted tiny">{c.status === 'erkannt' ? '· automatisch erkannt, unbestätigt' : c.status === 'verworfen' ? '· verworfen' : c.auto ? '· erkannt & bestätigt' : ''}</span>
              <div className="muted tiny">{CATEGORY_LABEL[c.category]} · Schwere {c.severity}/10{c.bedbound ? ' · bettlägerig' : ''}</div>
              {c.symptoms.length > 0 && <div className="muted tiny">{c.symptoms.map(symLabel).join(', ')}</div>}</div></div>
            <div className="row gap"><Btn small kind="soft" onClick={() => setCrashOpen(c)}>{c.status === 'erkannt' ? 'Prüfen' : 'Bearbeiten'}</Btn>{c.status !== 'verworfen' && <Btn small kind="ghost" onClick={() => setRetro(c)}>7 Tage davor</Btn>}</div>
          </Card>
        ))}
      </>}
      {tab === 'verlauf' && <Card title="Check-ins">
        {!cks.length && <Empty>Noch keine Einträge.</Empty>}
        {cks.map(c => { const m = checkinCore(c, data.settings.coreSymptoms); return (
          <button key={c.id} className="row between item btn-row" onClick={() => setEditCk(c)}>
            <div><b>{relDay(c.ts, now)} {fmtTime(c.ts)}</b> <span className="muted tiny">{c.kind}</span><div className="muted tiny">{Object.entries(c.symptoms).slice(0, 4).map(([k, v]) => `${symLabel(k)} ${v}`).join(' · ')}</div></div>
            <b>{isNum(m) ? round(m, 1) : '–'}</b>
          </button>
        ); })}
      </Card>}
      <Sheet open={!!editCk} onClose={() => setEditCk(null)} title="Check-in bearbeiten">{editCk && <CheckInForm kind={editCk.kind} entry={editCk} onDone={() => setEditCk(null)} />}</Sheet>
      <Sheet open={!!crashOpen} onClose={() => setCrashOpen(null)} title="Crash">{crashOpen && <CrashForm crash={crashOpen === 'neu' ? undefined : crashOpen} onDone={() => setCrashOpen(null)} />}</Sheet>
      <Sheet open={!!retro} onClose={() => setRetro(null)} title="Die 7 Tage vor dem Crash">{retro && <Retro crash={retro} />}</Sheet>
    </div>
  );
}
export { dayKey, dayStart, addDays, DAY, COLORS };
