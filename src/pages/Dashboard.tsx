import React, { useMemo, useState } from 'react';
import { useStore } from '../store';
import { Btn, Card, COLORS, Dot, Sheet } from '../ui/common';
import { earlyWarnings, recommendations } from '../model/advice';
import { akkuColor, akkuHints, dayItems, foodSummary, pct, PlanItem, RISK_WORD, stillPossible, usedToday } from '../model/plan';
import { FOOD } from '../catalog';
import { fmtTime, round, wd, isNum, dayKey, addDays, dayStart, wdLong, fmtDate, HOUR } from '../util';
import { ActivityForm } from './Activities';
import { EventForm } from './Calendar';
import { GcalRefresh } from './GoogleCal';
import { MicIcon } from './Voice';

const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
export const longDate = (t: number) => `${wdLong(t)}, ${new Date(t).getDate()}. ${MONTHS[new Date(t).getMonth()]}`;

export function AkkuRing({ value, color, size = 132, muted }: { value: number; color: string; size?: number; muted?: boolean }) {
  const r = size / 2 - 10; const c = 2 * Math.PI * r; const f = Math.max(0, Math.min(1, value / 100));
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`Tagesakku ${Math.round(value)} Prozent`} className={muted ? 'faded' : ''}>
      <circle cx={size / 2} cy={size / 2} r={r} stroke="var(--track)" strokeWidth="12" fill="none" />
      <circle cx={size / 2} cy={size / 2} r={r} stroke={COLORS[color]} strokeWidth="12" fill="none" strokeLinecap="round" strokeDasharray={`${c * f} ${c}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} style={{ transition: 'stroke-dasharray .6s ease' }} />
      <text x="50%" y="50%" textAnchor="middle" dominantBaseline="central" className="akku-v">{Math.max(0, Math.round(value))}<tspan className="akku-u"> %</tspan></text>
    </svg>
  );
}

export function Dashboard({ go, quick, openDay }: { go: (p: string) => void; quick: (k: string) => void; openDay: (k: string) => void }) {
  const { data, r, ins, now, save, remove, toast } = useStore();
  const [editA, setEditA] = useState<PlanItem | null>(null);
  const [editE, setEditE] = useState<PlanItem | null>(null);
  const q = r.risk.quality; const grey = q < 0.3;
  const today = dayKey(now);
  const td = r.dayMap.get(today);
  const cur = r.current.overall;
  const hr = new Date(now).getHours();
  const evening = td && hr < 20 ? td.eEvening : cur;
  const used = usedToday(r, now);
  const recharge = td ? cur - td.eMorning + used : 0;
  const items = useMemo(() => dayItems(data, today, now), [data, today, now]);
  const yItems = useMemo(() => dayItems(data, dayKey(now - 24 * HOUR), now).filter(i => i.open), [data, now]);
  const plan = items.filter(i => !i.drink && (!i.food || i.cost >= 1));
  const food = foodSummary(data, today);
  const hints = akkuHints(data, r, now);
  const warns = earlyWarnings(data, r, ins);
  const recs = recommendations(data, r, ins).filter(a => !/^Günstiger für zusätzliche/.test(a.text));
  const tips: { text: string; level: string; day?: string; why?: string }[] = [
    ...warns.slice(0, 2).map(w => ({ text: `⚠︎ ${w}`, level: 'wichtig' })),
    ...hints, ...recs,
  ].slice(0, 3);
  const needCheck = !grey && !data.checkins.some(c => c.ts > now - 10 * 3600_000);
  const greet = hr < 11 ? 'Guten Morgen' : hr < 18 ? 'Hallo' : 'Guten Abend';
  const name = data.settings.name?.trim();

  const answer = async (it: PlanItem, v: 'ja' | 'nein' | 'anders') => {
    if (v === 'anders') { (it.kind === 'a' ? setEditA : setEditE)(it); return; }
    if (it.kind === 'a' && it.act) {
      if (v === 'ja') { await save('activities', { ...it.act, confirmed: true }); toast(`„${it.title}“ bestätigt`); }
      else { await remove('activities', it.id); toast(`„${it.title}“ entfernt`); }
    } else if (it.ev) {
      await save('events', { ...it.ev, status: v === 'ja' ? 'erledigt' : 'abgesagt' }); toast(v === 'ja' ? `„${it.title}“ als erledigt gespeichert` : `„${it.title}“ als ausgefallen markiert`);
    }
  };

  return (
    <div className="page">
      <div className="hello"><div className="muted small">{longDate(now)}</div><h2>{greet}{name ? ` ${name}` : ''}</h2></div>

      <Card className="akku-card">
        <div className="row between"><h3>Dein Tagesakku</h3><span className="risk-pill" style={{ color: COLORS[r.risk.color], borderColor: COLORS[r.risk.color] }}><Dot color={r.risk.color} /> Crash-Risiko: {RISK_WORD[r.risk.color]}</span></div>
        <div className="akku-row">
          {grey ? <div className="akku-none" aria-label="Tagesakku unbekannt">?</div> : <AkkuRing value={cur} color={akkuColor(cur)} />}
          <div className="akku-txt">
            {grey ? <>
              <div className="akku-big muted">–</div>
              <div className="small">Zu wenig aktuelle Daten</div>
              <div className="muted tiny">{data.checkins.length ? 'Seit über 3 Tagen kein Check-in. Wie es dir gerade geht, kann die App so nicht schätzen – fehlende Einträge heißen nicht, dass du erholt bist.' : 'Mach deinen ersten kurzen Check-in, dann kann die App deinen Akku schätzen.'}</div>
            </> : <>
              <div className="akku-big">{pct(cur)}</div>
              <div className="muted small">noch übrig für heute</div>
              {td && <div className="muted tiny">Gestartet mit {pct(td.eMorning)} · verbraucht ≈ {pct(used)}{recharge >= 2 ? ` · zwischendurch wieder aufgeladen ≈ ${pct(recharge)}` : recharge <= -2 ? ` · nach deinem Check-in um ${pct(-recharge)} nach unten korrigiert` : ''}</div>}
            </>}
          </div>
        </div>
        {grey ? <Btn onClick={() => quick('checkin')}>Check-in machen (≈ 30 s)</Btn> : <div className="small">{stillPossible(data, evening - 25)}</div>}
      </Card>

      {needCheck && (
        <Card className="cta"><div className="row between"><div><b>Kurzer {hr < 15 ? 'Morgen' : 'Abend'}-Check-in?</b><div className="muted tiny">≈ 30 Sekunden – macht den Akku genauer</div></div><Btn small onClick={() => quick(hr >= 15 ? 'review' : 'checkin')}>Los</Btn></div></Card>
      )}

      <div className="qbtns">
        <button onClick={() => quick(hr >= 18 && !data.checkins.some(c => c.ts > now - 8 * HOUR && new Date(c.ts).getHours() >= 16) ? 'review' : 'voice')}><span className="qi"><MicIcon /></span>Sprechen</button>
        <button onClick={() => quick('checkin')}><span className="qi">✓</span>Check-in</button>
        <button onClick={() => quick('plan')}><span className="qi">＋</span>Planen</button>
        <button onClick={() => quick('food')}><span className="qi">🍽</span>Essen</button>
      </div>

      <Card title="Deine Woche" right={<span className="muted tiny">Tippe auf einen Tag</span>}>
        <div className="wstrip">
          {r.forecast.map(f => {
            const d = r.dayMap.get(f.key); const v = f.key === today ? evening : d?.eEvening ?? 0; const g = f.risk.color === 'grey';
            return (
              <button key={f.key} className={`wcell ${f.key === today ? 'on' : ''} ${g ? 'faded' : ''}`} onClick={() => openDay(f.key)} aria-label={`${wdLong(f.t)}: abends etwa ${Math.round(v)} Prozent`}>
                <span className="tiny muted">{wd(f.t)}</span>
                <b style={{ color: COLORS[akkuColor(v, g)] }}>{g ? '–' : Math.max(0, Math.round(v))}</b>
                <i className="wbar"><i style={{ height: g ? '0%' : `${Math.max(4, Math.min(100, v))}%`, background: COLORS[akkuColor(v, g)] }} /></i>
                {f.events.length > 0 ? <span className="evdot" /> : <span className="evdot none" />}
              </button>
            );
          })}
        </div>
        <p className="muted tiny">{grey ? 'Für eine Prognose fehlen aktuelle Check-ins. Termine und Verbrauch siehst du trotzdem, wenn du auf einen Tag tippst.' : 'Zahl = Akku, der am Abend voraussichtlich übrig bleibt, wenn alles Geplante stattfindet. Punkt = Termin.'}</p>
      </Card>

      <Card title="Dein Tag heute" right={<button className="link" onClick={() => quick('plan')}>+ planen</button>}>
        <GcalRefresh compact />
        {[...yItems.map(i => ({ ...i, y: true })), ...plan.map(i => ({ ...i, y: false }))].map(it => (
          <div key={it.kind + it.id} className={`pitem ${it.open ? 'open' : ''}`}>
            <div className="row between">
              <div className="ptime">{it.y ? 'gestern' : fmtTime(it.t)}</div>
              <button className="pmain" onClick={() => (it.kind === 'a' ? setEditA : setEditE)(it)}>
                <b>{it.title}</b>
                <span className="muted tiny">{[it.kind === 'e' ? it.sub : it.food ? it.sub : it.status, it.kind === 'a' && !it.food ? it.sub : ''].filter(Boolean).join(' · ')}</span>
              </button>
              <span className="pcost">−{Math.max(1, Math.round(it.cost))} %</span>
            </div>
            {it.open && <div className="gemacht">
              <span>Gemacht?</span>
              <button onClick={() => answer(it, 'ja')}>Ja</button>
              <button onClick={() => answer(it, 'nein')}>Nein</button>
              <button onClick={() => answer(it, 'anders')}>anders</button>
              <div className="muted tiny full">Ohne Antwort zählt es als gemacht.</div>
            </div>}
          </div>
        ))}
        {!plan.length && !yItems.length && <div className="muted small">Für heute ist noch nichts eingetragen.</div>}
        {hr < 20 && td && !grey && <div className="small">Mit allem Geplanten bleiben heute Abend etwa <b style={{ color: COLORS[akkuColor(evening, grey)] }}>{pct(evening)}</b>.</div>}
      </Card>

      <Card title="Essen & Trinken heute" right={<button className="link" onClick={() => quick('food')}>+ eintragen</button>}>
        {food.items.length || food.liters ? <div className="chips">
          {food.liters > 0 && <span className="chip static">💧 getrunken {String(round(food.liters, 2)).replace('.', ',')} l</span>}
          {food.items.map(x => { const f = FOOD.find(y => y.id === x.id); return <span key={x.id} className={`chip static tone-${f?.tone || 'neutral'}`}>{f?.short || x.id} {x.n}×</span>; })}
        </div> : <div className="muted small">Noch nichts eingetragen.</div>}
        <p className="muted tiny">Wie stark dich Essen und Getränke belasten, lernt die App mit der Zeit aus deinen Einträgen.</p>
      </Card>

      <Card title="Für dich">
        {tips.map((a, i) => (
          <div key={i} className={`advice ${a.level}`} onClick={a.day ? () => openDay(a.day!) : undefined} role={a.day ? 'button' : undefined}>
            <div>{a.text}</div>{a.why && <div className="muted tiny">{a.why}</div>}
          </div>
        ))}
        <div className="muted tiny">Details und Berechnung findest du unter <button className="link" onClick={() => go('prognose')}>Prognose</button>.</div>
      </Card>

      <p className="muted tiny center">Der Tagesakku ist eine Schätzung aus deinen Einträgen, keine Messung. POTS Compass ersetzt keine ärztliche Untersuchung. Bei akuten schweren Beschwerden: Notruf 112.</p>

      <Sheet open={!!editA} onClose={() => setEditA(null)} title="Eintrag anpassen">{editA?.act && <ActivityForm entry={editA.act} confirmOnSave={editA.open} onDone={() => setEditA(null)} />}</Sheet>
      <Sheet open={!!editE} onClose={() => setEditE(null)} title="Termin">{editE?.ev && <EventForm ev0={editE.ev} doneOnSave={editE.open} onDone={() => setEditE(null)} />}</Sheet>
    </div>
  );
}
export { isNum, addDays, dayStart, fmtDate };
