import React from 'react';
import { useStore } from '../store';
import { Bar, Btn, Card, COLORS, Dot, Ring } from '../ui/common';
import { COLOR_LABEL, DIM_LABEL, DIMS, energyColor } from '../model/engine';
import { earlyWarnings, recommendations } from '../model/advice';
import { eventCounts, eventLP, lpLevel } from '../model/load';
import { fmtTime, relDay, round, wd, fmtDate, isNum } from '../util';
import { symLabel, trigLabel } from '../catalog';
import { GcalRefresh } from './GoogleCal';

export function Dashboard({ go, quick }: { go: (p: string) => void; quick: (k: string) => void }) {
  const { data, r, ins, now } = useStore();
  const q = r.risk.quality; const grey = q < 0.3;
  const eCol = energyColor(r.current.overall, q);
  const cap = r.current.capacityToday; const used = r.current.usedToday;
  const capLeft = Math.max(0, cap - used);
  const recs = recommendations(data, r, ins);
  const warns = earlyWarnings(data, r, ins);
  const lastCk = [...data.checkins].sort((a, b) => b.ts - a.ts).find(c => data.settings.coreSymptoms.some(k => isNum(c.symptoms[k])));
  const lastCore = lastCk ? data.settings.coreSymptoms.map(k => lastCk.symptoms[k]).filter(isNum) : [];
  const sev = lastCore.length ? round(lastCore.reduce((a, b) => a + b, 0) / lastCore.length, 1) : null;
  const upcoming = data.events.filter(e => eventCounts(e) && e.start > now).sort((a, b) => a.start - b.start).slice(0, 4);
  const hr = new Date(now).getHours();
  const needCheck = !data.checkins.some(c => c.ts > now - 10 * 3600_000);
  const loadCol = (v: number, days: number) => { const x = v / (Math.max(1, cap) * days); return grey ? 'grey' : x < 0.6 ? 'green' : x < 0.9 ? 'yellow' : x < 1.1 ? 'orange' : 'red'; };

  return (
    <div className="page">
      {needCheck && (
        <Card className="cta">
          <div className="row between"><div><b>{hr < 13 ? 'Guten Morgen' : hr < 18 ? 'Hallo' : 'Guten Abend'}!</b><div className="muted">Kurzer {hr < 15 ? 'Morgen' : 'Abend'}-Check-in (≈ 30 s)?</div></div><div className="row gap"><Btn kind="soft" onClick={() => quick('checkin')}>Tippen</Btn><Btn onClick={() => quick(hr >= 15 ? 'review' : 'voice')}>🎙 Sprechen</Btn></div></div>
        </Card>
      )}
      <div className="rings">
        <Ring value={grey ? null : r.current.overall} color={eCol} label="Energiereserve" sub="geschätzt" />
        <Ring value={grey ? null : r.risk.index} color={r.risk.color} label="Crash-Risikoindex" sub={grey ? 'zu wenig Daten' : `± ${r.risk.uncertainty}`} />
      </div>
      <p className="muted tiny center">Energiereserve = subjektives Modell, keine messbare Größe. Risikoindex = heuristische Einschätzung ({COLOR_LABEL[r.risk.color]}), keine Wahrscheinlichkeit und keine Garantie. Datengrundlage: <b>{r.risk.qualityLabel}</b>.</p>

      <Card title="Heutige Belastbarkeit" right={<span className="muted">{round(used)} / {round(cap)} BP</span>}>
        {grey && <div className="muted tiny">Noch Startschätzung – wird mit deinen Check-ins und Aktivitäten persönlicher.</div>}
        <Bar value={used} max={cap} color={used > cap ? 'red' : used > cap * 0.75 ? 'orange' : 'green'} />
        <div className="muted small">{used > cap ? 'Die geschätzte Tagesbelastbarkeit ist heute bereits überschritten.' : `Noch etwa ${round(capLeft)} Belastungspunkte – das entspricht z. B. ${examples(capLeft)}.`}</div>
        <div className="dims">
          {DIMS.map(d => <div key={d}><span>{DIM_LABEL[d]}</span><Bar value={r.current.e[d]} color={energyColor(r.current.e[d], q)} /></div>)}
        </div>
      </Card>

      <div className="grid3">
        {([['24 h', r.current.load.h24, 1], ['48 h', r.current.load.h48, 2], ['72 h', r.current.load.h72, 3]] as const).map(([l, v, dd]) => (
          <Card key={l} className="mini"><div className="muted tiny">Belastung {l}</div><div className="big" style={{ color: COLORS[loadCol(v, dd)] }}>{round(v)}</div><div className="muted tiny">{round(v / (cap * dd) * 100)} % der Kapazität</div></Card>
        ))}
      </div>

      <div className="grid2">
        <Card className="mini" onClick={() => go('symptome')}><div className="muted tiny">Symptomschwere</div><div className="big">{sev ?? '–'}<small>/10</small></div><div className="muted tiny">{lastCk ? `${relDay(lastCk.ts, now)} ${fmtTime(lastCk.ts)}` : 'noch kein Eintrag'}</div></Card>
        <Card className="mini"><div className="muted tiny">Regeneration</div><div className="mid"><Dot color={r.current.regen.color} /> {r.current.regen.label}</div><div className="muted tiny">{r.current.regen.text}</div></Card>
      </div>

      {warns.length > 0 && (
        <Card title="Frühwarnzeichen">
          <ul className="list">{warns.map((w, i) => <li key={i}>⚠︎ {w}</li>)}</ul>
        </Card>
      )}

      <Card title="Warum dieser Risikoindex?" right={<button className="link" onClick={() => go('prognose')}>Details</button>}>
        {r.risk.contributions.filter(c => c.points > 0).slice(0, 3).map(c => (
          <div key={c.key} className="contrib"><div className="row between"><span>{c.label}</span><b>+{c.points}</b></div><div className="muted tiny">{c.text}</div></div>
        ))}
        {!r.risk.contributions.some(c => c.points > 0) && <div className="muted">Aktuell tragen keine Faktoren nennenswert bei.</div>}
        {r.riskDelta.length > 0 && <div className="muted small">Seit gestern: {r.riskDelta.slice(0, 3).map(d => `${d.label} ${d.diff > 0 ? '↑' : '↓'}`).join(' · ')}</div>}
        {r.risk.contributions.some(c => c.missing) && <div className="muted tiny">Fehlende Daten werden nicht als Symptomfreiheit gewertet, sondern erhöhen die Unsicherheit.</div>}
      </Card>

      <Card title="Nächste 7 Tage" right={<button className="link" onClick={() => go('prognose')}>Prognose</button>}>
        <div className="week">
          {r.forecast.map(f => (
            <div key={f.key} className="wday">
              <span className="muted tiny">{wd(f.t)}</span>
              <i style={{ background: COLORS[f.risk.color] }} title={`Risiko ${f.risk.index} ± ${f.risk.uncertainty}`} />
              <b>{f.risk.color === 'grey' ? '–' : f.risk.index}</b>
              <span className="tiny muted">E {round(f.eMorning)}</span>
              {f.events.length > 0 && <span className="evdot" />}
            </div>
          ))}
        </div>
      </Card>

      <Card title="Anstehende Termine" right={<button className="link" onClick={() => go('kalender')}>Kalender</button>}>
        <GcalRefresh compact />
        {upcoming.length ? upcoming.map(e => { const lp = eventLP(e, data.types); const lv = lpLevel(lp, cap); return (
          <div key={e.id} className="row between item"><div><b>{e.title}</b><div className="muted tiny">{relDay(e.start, now)} {fmtTime(e.start)} · {e.kind}</div></div><span className="pill" style={{ borderColor: COLORS[lv.color], color: COLORS[lv.color] }}>{lv.label} · {round(lp)} BP</span></div>
        ); }) : <div className="muted">Keine Termine geplant.</div>}
      </Card>

      <Card title="Für dich">
        {recs.slice(0, 5).map((a, i) => <div key={i} className={`advice ${a.level}`}><div>{a.text}</div>{a.why && <div className="muted tiny">{a.why}</div>}</div>)}
      </Card>

      {r.activeTriggers.length > 0 && <div className="muted tiny center">Aktive Einflussfaktoren (24–48 h): {r.activeTriggers.map(trigLabel).join(', ')}</div>}
      <p className="muted tiny center">POTS Compass ersetzt keine ärztliche Untersuchung und stellt keine Diagnosen. Bei akuten schweren Beschwerden: Notruf 112.</p>
    </div>
  );
}

function examples(bp: number) {
  // grobe Orientierung mit Startwerten (15–30 min)
  if (bp >= 30) return 'einen kurzen Termin oder Einkauf';
  if (bp >= 12) return 'eine Dusche oder 30 min Kochen';
  if (bp >= 5) return 'Anziehen und eine Stunde entspanntes Gaming';
  return 'nur noch leichte Tätigkeiten im Liegen oder Sitzen';
}
export { symLabel, fmtDate };
