import React, { useMemo, useState } from 'react';
import { useStore } from '../store';
import { Card, Chips, Empty } from '../ui/common';
import { BarChart, HBars, LineChart, Scatter } from '../ui/charts';
import { DIM_LABEL, DIMS } from '../model/engine';
import { retrospective } from '../model/crash';
import { validCrashes } from '../model/learning';
import { capCost, dayCost, DIM_W, entryCost, K_DRAIN } from '../model/load';
import { symLabel, TRIGGERS } from '../catalog';
const PROT = new Set(TRIGGERS.filter(t => t.protective).map(t => t.key));
import { DAY, dayKey, dayStart, fmtDate, isNum, mean, round, wd } from '../util';

export function Analyses() {
  const { data, r, ins, now } = useStore();
  const [range, setRange] = useState<14 | 30 | 90>(30);
  const days = r.days.filter(d => !d.future && d.t > dayStart(now) - range * DAY);
  const labels = days.map(d => fmtDate(d.t));
  const crashes = validCrashes(data);
  const markers = crashes.map(c => ({ i: days.findIndex(d => d.key === dayKey(c.start)), label: 'C' })).filter(m => m.i >= 0);
  const [sym, setSym] = useState(data.settings.coreSymptoms[0]);
  const tests = data.standtests.filter(t => t.ts > now - range * DAY).sort((a, b) => a.ts - b.ts);
  // Belastung nach Kategorie
  const byCat = useMemo(() => {
    const m = new Map<string, number>();
    for (const a of data.activities.filter(a => a.start > now - range * DAY && a.start <= now)) { const t = data.types.find(x => x.id === a.typeId); const k = t?.category || 'Sonstige'; m.set(k, (m.get(k) || 0) + entryCost(a, data.types, data.settings.triggerWeights)); }
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [data, range, now]);
  // Vorhersage vs. Verlauf
  const cmp = data.snapshots.filter(s => s.made < s.forDay).map(s => { const d = r.dayMap.get(s.forDay); const rr = r.retroRisk.get(s.forDay); return d && !d.future && rr ? { k: s.forDay, made: s.made, pred: s.risk, actual: rr.index, eP: s.energy, eA: d.eMorning, sym: d.symMean, crash: crashes.some(c => dayKey(c.start) === s.forDay) } : null; }).filter(Boolean) as any[];
  const nextDay = cmp.filter(c => (new Date(c.k + 'T12:00').getTime() - new Date(c.made + 'T12:00').getTime()) / DAY < 1.5).slice(-range);
  const mae = nextDay.length ? round(mean(nextDay.map(c => Math.abs(c.pred - c.actual)))) : null;
  return (
    <div className="page">
      <Chips options={[14, 30, 90] as const as any} value={range} onChange={v => v && setRange(v)} labels={{ 14: '14 Tage', 30: '30 Tage', 90: '90 Tage' }} />
      {!ins.enoughData && <div className="alert info small">Viele Auswertungen werden erst mit ca. 14 Tagen Check-ins aussagekräftig. Alle Zusammenhänge sind statistisch – keine nachgewiesenen Ursachen.</div>}
      <Card title="Tagesakku und Verbrauch">
        {days.length ? <LineChart labels={labels} markers={markers} unit=" %" series={[
          { name: 'Akku morgens', color: 'var(--accent)', values: days.map(d => d.eMorning) },
          { name: 'Verbrauch', color: 'var(--orange)', values: days.map(d => dayCost(d)) },
          { name: 'Verträglich', color: 'var(--green)', values: days.map(d => capCost(d)), width: 1, dashed: true },
        ]} /> : <Empty>Noch keine Daten.</Empty>}
        <p className="muted tiny">C = dokumentierter Crash.</p>
      </Card>
      <Card title="Symptomverlauf">
        <Chips options={data.settings.coreSymptoms} value={sym} onChange={v => v && setSym(v)} labels={Object.fromEntries(data.settings.coreSymptoms.map(k => [k, symLabel(k)]))} />
        <LineChart labels={labels} yMax={10} markers={markers} series={[
          { name: 'Kernsymptome Ø', color: 'var(--red)', values: days.map(d => d.symMean) },
          { name: symLabel(sym), color: 'var(--yellow)', values: days.map(d => d.symptoms[sym]) },
        ]} />
        <p className="muted tiny">Lücken = keine Einträge (nicht = symptomfrei). Normalniveau: {round(r.symBaseline, 1)}{r.symBaselineKnown ? '' : ' (noch geschätzt)'}.</p>
      </Card>
      <Card title="Pulsverlauf (Stehtests & Check-ins)">
        {tests.length || data.checkins.some(c => isNum(c.hrRest) || isNum(c.hrStanding)) ? <>
          {tests.length > 0 && <LineChart labels={tests.map(t => fmtDate(t.ts))} series={[
            { name: 'liegend', color: 'var(--accent)', values: tests.map(t => t.lying) },
            { name: 'max. stehend', color: 'var(--red)', values: tests.map(t => Math.max(...[t.m1, t.m3, t.m5, t.m10].filter(isNum) as number[]) || null) },
            { name: 'Anstieg', color: 'var(--orange)', values: tests.map(t => { const v = [t.m1, t.m3, t.m5, t.m10].filter(isNum) as number[]; return isNum(t.lying) && v.length ? Math.max(...v) - t.lying : null; }), dashed: true },
          ]} unit="/min" yMin={0} />}
          <LineChart labels={labels} series={[
            { name: 'Ruhepuls', color: 'var(--accent)', values: days.map(d => { const v = data.checkins.filter(c => dayKey(c.ts) === d.key && isNum(c.hrRest)).map(c => c.hrRest as number); return v.length ? mean(v) : null; }) },
            { name: 'Puls stehend', color: 'var(--red)', values: days.map(d => { const v = data.checkins.filter(c => dayKey(c.ts) === d.key && isNum(c.hrStanding)).map(c => c.hrStanding as number); return v.length ? mean(v) : null; }) },
            { name: 'SpO₂ min.', color: 'var(--green)', values: days.map(d => d.spo2 ?? null), dashed: true },
          ]} yMin={40} />
        </> : <Empty>Noch keine Pulswerte. Tipp: Stehtest unter Symptome.</Empty>}
      </Card>
      <Card title="Crashs">
        <div className="grid3">
          <div><div className="muted tiny">Anzahl</div><div className="big">{ins.crashStats.count}</div></div>
          <div><div className="muted tiny">Ø Dauer</div><div className="big">{ins.crashStats.avgDays ?? '–'}<small> T</small></div></div>
          <div><div className="muted tiny">Ø Regeneration</div><div className="big">{ins.crashStats.avgRecovery ?? '–'}<small> T</small></div></div>
        </div>
        <BarChart labels={ins.crashStats.perMonth.map(x => x.label)} values={ins.crashStats.perMonth.map(x => x.n)} colors={ins.crashStats.perMonth.map(() => 'var(--red)')} height={110} />
      </Card>
      <Card title="Typische Muster vor Crashs">
        {ins.preCrash.length ? <HBars signed items={ins.preCrash.map(p => ({ label: p.label, value: p.delta, note: 'in den 3 Tagen davor über deinem Durchschnitt' }))} /> : <Empty>Noch nicht genug Crashs mit Symptomdaten.</Empty>}
        {crashes.slice(0, 3).map(c => { const x = retrospective(r, c); return x.days.length ? <div key={c.id} className="retro"><div className="label">Vor dem Crash am {fmtDate(c.start)}</div><BarChart height={90} labels={x.days.map(d => wd(d.t))} values={x.days.map(d => round(dayCost(d)))} compare={x.days.map(d => round(capCost(d)))} colors={x.days.map(d => d.lp > d.capacity * 1.05 ? 'var(--orange)' : 'var(--accent)')} /><div className="muted tiny">{x.over} Tag(e) über der Belastbarkeit · höchster Risikoindex {x.riskMax}{isNum(x.symTrend) ? ` · Symptomtrend ${x.symTrend > 0 ? '+' : ''}${round(x.symTrend, 1)}` : ''}</div></div> : null; })}
      </Card>
      <Card title="Individuelle Einflussfaktoren">
        {ins.triggerEffects.length ? <HBars signed items={ins.triggerEffects.slice(0, 8).map(t => ({ label: PROT.has(t.key) ? `${t.label} (eher entlastend)` : t.label, value: t.delta, note: `${t.n} Tage · ${PROT.has(t.key) ? 'Entlastung' : 'Gewicht'} im Modell ${t.weight}` }))} /> : <Empty>Noch zu wenige Tage mit erfassten Einflussfaktoren.</Empty>}
        <p className="muted tiny">Wert = Unterschied der Symptome am Folgetag (mit vs. ohne Faktor).</p>
      </Card>
      <Card title="Aktivitäten: Wirkung & Erholung">
        {ins.activityEffects.length ? <HBars signed items={ins.activityEffects.slice(0, 10).map(a => ({ label: a.name, value: a.delta, note: `${a.n} Einträge${a.recovery !== undefined ? ` · Ø Erholungszeit ${a.recovery} min` : ''}` }))} /> : <Empty>Noch zu wenige Einträge.</Empty>}
        {ins.combos.length > 0 && <><div className="label">Problematische Kombinationen (am selben Tag)</div>{ins.combos.map(c => <div key={c.a + c.b} className="row between small"><span>{c.a} + {c.b}</span><b>+{c.delta} <span className="muted tiny">({c.n}×)</span></b></div>)}</>}
      </Card>
      <Card title="Belastung nach Kategorie">
        {byCat.length ? <HBars items={byCat.map(([k, v]) => ({ label: k, value: round(v) }))} unit=" % Akku" /> : <Empty>Noch keine Aktivitäten.</Empty>}
        <div className="label">Nach Belastungsart (Zeitraum)</div>
        <HBars items={DIMS.map(d => ({ label: DIM_LABEL[d], value: round(days.reduce((a, x) => a + x.lpDims[d], 0) * K_DRAIN * DIM_W[d]) }))} unit=" % Akku" />
        <p className="muted tiny">Summe des geschätzten Akku-Verbrauchs im Zeitraum.</p>
      </Card>
      <Card title="Schlaf und Symptome">
        {ins.sleep.length >= 3 ? <Scatter points={ins.sleep} xLabel="Schlaf (h)" yLabel="Symptome Ø" /> : <Empty>Noch zu wenige Tage mit Schlafangabe.</Empty>}
      </Card>
      <Card title="Körperposition und Symptome">
        {ins.position.length ? <HBars signed items={ins.position.map(p => ({ label: p.position, value: p.delta, note: `${p.n} Aktivitäten mit Vorher/Nachher-Angabe` }))} /> : <Empty>Erfasse bei Aktivitäten „Symptome vorher/nachher“, um das auszuwerten.</Empty>}
        {ins.rest.length > 0 && <><div className="label">Welche Ruhephasen helfen?</div><HBars signed items={ins.rest.map(p => ({ label: `Ruhe ${p.position}`, value: p.delta, note: `${p.n}× · negativ = Symptome danach geringer` }))} /></>}
      </Card>
      <Card title="Tageszeit">
        {ins.timeOfDay.some(t => isNum(t.morning) || isNum(t.evening)) ? <table className="tbl small"><thead><tr><th>Symptom</th><th>morgens</th><th>abends</th></tr></thead><tbody>{ins.timeOfDay.map(t => <tr key={t.label}><td>{t.label}</td><td>{t.morning ?? '–'}</td><td>{t.evening ?? '–'}</td></tr>)}</tbody></table> : <Empty>Noch keine Daten.</Empty>}
      </Card>
      {data.settings.cycleTracking && <Card title="Menstruationszyklus und Symptome">
        {ins.cycle.length ? <HBars items={ins.cycle.map(c => ({ label: c.phase, value: c.mean, note: `${c.n} Tage` }))} /> : <Empty>Markiere im Abend-Check-in „Periode heute“, um Zyklusphasen auszuwerten.</Empty>}
      </Card>}
      <Card title="Zeitverzögerung">
        {ins.lag ? <><HBars items={ins.lag.map(l => ({ label: l.lag === 0 ? 'gleicher Tag' : `nach ${l.lag} Tag(en)`, value: l.r }))} /><p className="muted tiny">Korrelation zwischen Tagesbelastung und Symptomen. Das Modell nutzt aktuell eine Verzögerung von {data.settings.lagDays} Tag(en).</p></> : <Empty>Ab ca. 10 Tagen mit Check-ins.</Empty>}
      </Card>
      <Card title="Vorhersage vs. tatsächlicher Verlauf">
        {nextDay.length >= 3 ? <>
          <LineChart labels={nextDay.map(c => fmtDate(new Date(c.k + 'T12:00').getTime()))} yMax={100} series={[
            { name: 'vorhergesagt (Vortag)', color: 'var(--muted)', values: nextDay.map(c => c.pred), dashed: true },
            { name: 'rückblickend berechnet', color: 'var(--red)', values: nextDay.map(c => c.actual) },
            { name: 'Symptome ×10', color: 'var(--yellow)', values: nextDay.map(c => (isNum(c.sym) ? c.sym * 10 : null)) },
          ]} />
          <p className="muted tiny">Mittlere Abweichung: {mae} Indexpunkte. Die Prognose wird täglich gespeichert und später mit dem tatsächlichen Verlauf verglichen.</p>
        </> : <Empty>Die App speichert jeden Tag ihre Prognose. Nach einigen Tagen siehst du hier, wie gut sie war.</Empty>}
      </Card>
    </div>
  );
}
