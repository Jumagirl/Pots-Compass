import React, { useEffect, useRef, useState } from 'react';
import { useStore, daysSince } from '../store';
import type { ActivityType, Data, MedEntry } from '../types';
import { Btn, Card, Chips, Details, Num, Sheet, Text, Toggle, Empty } from '../ui/common';
import { TypeForm } from './Activities';
import { DEFAULT_TYPES, defaultSettings, RISK_KEYS, RISK_LABELS, SYMPTOMS, symLabel, TRIGGERS } from '../catalog';
import { learn, revertPatch } from '../model/learning';
import { typeLoad } from '../model/load';
import { STORES } from '../db';
import { dayKey, fmtDateY, fmtDT, round, uid } from '../util';
import { ModelDoc } from './ModelDoc';
import { GoogleCalCard } from './GoogleCal';

function download(name: string, text: string, mime: string) {
  const b = new Blob([text], { type: mime }); const u = URL.createObjectURL(b);
  const a = document.createElement('a'); a.href = u; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 2000);
}
function toCSV(rows: any[]): string {
  if (!rows.length) return '';
  const flat = rows.map(r => { const o: Record<string, any> = {}; for (const [k, v] of Object.entries(r)) { if (v && typeof v === 'object' && !Array.isArray(v)) for (const [k2, v2] of Object.entries(v)) o[`${k}.${k2}`] = v2; else o[k] = Array.isArray(v) ? v.join('|') : v; } for (const k of Object.keys(o)) if (/^(ts|start|end|baselineReturn)$/.test(k) && typeof o[k] === 'number') o[k + '_datum'] = new Date(o[k]).toLocaleString('de-DE'); return o; });
  const cols = [...new Set(flat.flatMap(o => Object.keys(o)))];
  const esc = (v: any) => { if (v === undefined || v === null) return ''; const s = String(v); return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return '﻿' + [cols.join(';'), ...flat.map(o => cols.map(c => esc(o[c])).join(';'))].join('\n');
}

let deferredPrompt: any = null;
if (typeof window !== 'undefined') window.addEventListener('beforeinstallprompt', (e: any) => { e.preventDefault(); deferredPrompt = e; });

export function Settings() {
  const st = useStore(); const { data, setSettings, save, saveMany, toast, demo, switchDemo, replace, wipe, r } = st;
  const s = data.settings;
  const [editType, setEditType] = useState<ActivityType | null>(null);
  const [doc, setDoc] = useState(false);
  const [del, setDel] = useState('');
  const [med, setMed] = useState<MedEntry>({ id: uid(), ts: Date.now(), name: '', change: '' });
  const [canInstall, setCanInstall] = useState(!!deferredPrompt);
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => { const h = () => setCanInstall(true); window.addEventListener('beforeinstallprompt', h); return () => window.removeEventListener('beforeinstallprompt', h); }, []);
  const adjs = [...data.adjustments].sort((a, b) => b.ts - a.ts);
  const exportJSON = async () => { download(`pots-compass-backup-${dayKey(Date.now())}${demo ? '-DEMO' : ''}.json`, JSON.stringify({ app: 'pots-compass', version: 1, exported: new Date().toISOString(), demo, data }, null, 1), 'application/json'); if (!demo) await setSettings({ lastBackup: Date.now() }); toast('Backup heruntergeladen'); };
  const importJSON = async (f: File) => {
    try {
      const j = JSON.parse(await f.text()); const d: Data = j.data || j;
      if (!Array.isArray(d.checkins) || !Array.isArray(d.activities)) throw new Error('Keine POTS-Compass-Sicherung');
      if (j.demo && !demo && !confirm('Achtung: Diese Datei ist ein Backup der DEMO mit fiktiven Daten. Wirklich in deine echten Daten einspielen?')) return;
      if (!j.demo && demo && !confirm('Diese Datei enthält echte Daten, du bist aber im Demo-Modus. Trotzdem in die Demo einspielen?')) return;
      if (!confirm(`Backup vom ${j.exported ? new Date(j.exported).toLocaleString('de-DE') : 'unbekannt'} einspielen? Die aktuellen Daten${demo ? ' (Demo)' : ''} werden ersetzt.`)) return;
      for (const k of STORES) if (!Array.isArray((d as any)[k])) (d as any)[k] = k === 'types' ? DEFAULT_TYPES : [];
      await replace(d); toast('Backup wiederhergestellt');
    } catch (e: any) { alert('Import fehlgeschlagen: ' + e.message); }
  };
  const resetLearning = async () => {
    if (!confirm('Alle automatischen Anpassungen zurücksetzen? Deine Einträge bleiben erhalten.')) return;
    await saveMany('types', data.types.map(t => ({ ...t, learnedOffset: 0 })));
    await saveMany('adjustments', data.adjustments.map(a => ({ ...a, active: false })));
    const d = defaultSettings();
    await setSettings({ triggerWeights: d.triggerWeights, riskWeights: d.riskWeights, baseCapacity: d.baseCapacity, pemSensitivity: d.pemSensitivity, lagDays: d.lagDays, locks: [], lastLearn: dayKey(Date.now()) });
    toast('Lernsystem zurückgesetzt');
  };
  const learnNow = async () => {
    const L = learn(data, r);
    if (L.types.length) await saveMany('types', L.types);
    if (L.adjustments.length) await saveMany('adjustments', L.adjustments);
    await setSettings({ ...L.settings, lastLearn: dayKey(Date.now()) });
    toast(L.adjustments.length ? `${L.adjustments.length} Anpassung(en) vorgenommen` : 'Keine neuen Anpassungen – noch zu wenige oder eindeutige Daten');
  };
  return (
    <div className="page">
      {demo && <div className="alert info small"><b>Demo-Modus:</b> Du siehst fiktive Beispieldaten. Deine echten Daten sind getrennt gespeichert und unverändert.</div>}
      <Card title="Darstellung">
        <NameField />
        <Chips options={['dark', 'light'] as const as any} value={s.theme} onChange={v => v && setSettings({ theme: v })} labels={{ dark: 'Dunkel', light: 'Hell' }} />
        <Toggle label="Einfach-Modus" hint="Für Brain-Fog-Tage: größere Schrift und Schaltflächen, Details eingeklappt." value={s.simple} onChange={v => setSettings({ simple: v })} />
      </Card>
      <Card title="Sprachmodus">
        <Toggle label="Spracherkennung von Chrome nutzen" hint="Nur der gesprochene Satz wird zur Erkennung an Google übertragen, deine gespeicherten Daten nicht. Ohne Zustimmung kannst du tippen oder mit dem Tastatur-Mikrofon diktieren." value={!!s.voiceConsent} onChange={v => setSettings({ voiceConsent: v })} />
        <div className="label">Pause, bis ausgewertet wird</div>
        <Chips options={[3, 6, 10, 15, 0]} value={s.voicePause ?? 6} onChange={v => v !== undefined && setSettings({ voicePause: v })} labels={{ 3: '3 s', 6: '6 s', 10: '10 s', 15: '15 s', 0: 'nur per Knopf' }} />
        <p className="muted tiny">So lange darfst du beim Sprechen schweigen, bevor die App auswertet. Bei kurzen Nachfragen im Tagesrückblick wartet sie höchstens 3,5 s. Du kannst jederzeit aufs Mikrofon tippen, um fertig zu sein.</p>
        <p className="muted tiny">Schnellstart: App-Symbol lange drücken → „Sprechen“. Oder „Hey Google, öffne POTS Compass“ und oben auf das Mikrofon tippen.</p>
      </Card>
      <GoogleCalCard />
      <Card title="Check-in">
        <div className="label">Kernsymptome (im 30-Sekunden-Check-in)</div>
        <Chips multi options={SYMPTOMS.map(x => x.key)} value={s.coreSymptoms} onChange={v => v.length && setSettings({ coreSymptoms: v })} labels={Object.fromEntries(SYMPTOMS.map(x => [x.key, x.label]))} />
        <div className="grid2"><Num label="Schlafenszeit" unit="Uhr" value={s.sleepStart} min={18} max={23} onChange={v => isFinite(v as number) && setSettings({ sleepStart: Math.max(0, Math.min(23, v as number)) })} /><Num label="Aufwachen" unit="Uhr" value={s.sleepEnd} min={3} max={14} onChange={v => isFinite(v as number) && setSettings({ sleepEnd: Math.max(0, Math.min(23, v as number)) })} /></div>
        <Toggle label="Menstruationszyklus erfassen" value={s.cycleTracking} onChange={v => setSettings({ cycleTracking: v })} />
      </Card>
      <Card title="Modell & Lernsystem">
        <Num label="Basis-Belastbarkeit (interner Wert)" unit="Punkte/Tag" value={s.baseCapacity} onChange={v => v && setSettings({ baseCapacity: v })} />
        <Num label="Empfindlichkeit für verzögerte Nachwirkungen" unit="0,2–1,2" step={0.05} value={s.pemSensitivity} onChange={v => v !== undefined && setSettings({ pemSensitivity: Math.max(0, Math.min(1.5, v)) })} />
        <Num label="Verzögerung der Nachwirkungen" unit="Tage" value={s.lagDays} onChange={v => v && setSettings({ lagDays: Math.max(1, Math.min(3, Math.round(v))) })} />
        <Toggle label="Automatisch lernen" hint="Passt Belastungswerte, Triggergewichte und Belastbarkeit schrittweise (max. 1× täglich) an deine Daten an." value={s.autoLearn} onChange={v => setSettings({ autoLearn: v })} />
        <Toggle label="Crashs automatisch erkennen" hint="Schlägt Crashs vor, wenn deine Werte deutlich über deinem Normalniveau liegen. Du kannst bestätigen oder verwerfen." value={s.autoCrash} onChange={v => setSettings({ autoCrash: v })} />
        <div className="row gap wrap"><Btn small kind="soft" onClick={learnNow}>Jetzt lernen</Btn><Btn small kind="ghost" onClick={resetLearning}>Alles zurücksetzen</Btn><Btn small kind="ghost" onClick={() => setDoc(true)}>Wie rechnet die App?</Btn></div>
        <Details summary={`Automatische Anpassungen (${adjs.filter(a => a.active).length})`}>
          {!adjs.length && <Empty>Noch keine Anpassungen. Das Lernsystem wird erst mit genügend Einträgen aktiv.</Empty>}
          {adjs.slice(0, 60).map(a => (
            <div key={a.id} className={`item ${a.active ? '' : 'faded'}`}>
              <div className="row between"><b className="small">{a.label}</b>{a.active && <button className="link" onClick={async () => { const p = revertPatch(data, a); if (p.type) await save('types', p.type); await save('adjustments', { ...a, active: false }); if (p.settings) await setSettings(p.settings); toast('Rückgängig gemacht und gesperrt'); }}>Rückgängig</button>}</div>
              <div className="muted tiny">{fmtDT(a.ts)} · {a.from} → {a.to} · {a.reason}{a.active ? '' : ' · zurückgenommen'}</div>
            </div>
          ))}
          {s.locks.length > 0 && <div className="row between small"><span className="muted">{s.locks.length} gesperrte Werte (werden nicht mehr automatisch geändert)</span><button className="link" onClick={() => setSettings({ locks: [] })}>Sperren aufheben</button></div>}
        </Details>
        <Details summary="Triggergewichte">
          {TRIGGERS.map(t => (
            <label key={t.key} className="range"><span>{t.label}</span><input type="range" min={0.3} max={2.5} step={0.05} value={s.triggerWeights[t.key] ?? 1} onChange={e => setSettings({ triggerWeights: { ...s.triggerWeights, [t.key]: Number(e.target.value) }, locks: [...new Set([...s.locks, 'trigger:' + t.key])] })} /><b>{round(s.triggerWeights[t.key] ?? 1, 2)}</b></label>
          ))}
          <p className="muted tiny">Manuell geänderte Gewichte werden für das automatische Lernen gesperrt.</p>
        </Details>
        <Details summary="Gewichte der Risikofaktoren">
          {RISK_KEYS.map(k => (
            <label key={k} className="range"><span>{RISK_LABELS[k]}</span><input type="range" min={0} max={2} step={0.05} value={s.riskWeights[k] ?? 1} onChange={e => setSettings({ riskWeights: { ...s.riskWeights, [k]: Number(e.target.value) }, locks: [...new Set([...s.locks, 'risk:' + k])] })} /><b>{round(s.riskWeights[k] ?? 1, 2)}</b></label>
          ))}
        </Details>
      </Card>
      <Card title="Aktivitätskatalog">
        {data.types.map(t => <button key={t.id} className="row between item btn-row" onClick={() => setEditType(t)}><span>{t.favorite ? '★ ' : ''}{t.name}</span><span className="muted small">{round(typeLoad(t), 1)}{t.learnedOffset ? ` (Start ${t.load})` : ''}</span></button>)}
        <div className="row gap wrap"><Btn small kind="soft" onClick={() => setEditType({ id: uid(), name: '', load: 3, learnedOffset: 0, dims: { phys: 3, ortho: 3, cog: 3, emo: 1 }, position: 'sitzend', category: 'Eigene', favorite: true, custom: true, defaultMin: 30, tags: [] })}>+ Eigene Aktivität</Btn>
          <Btn small kind="ghost" onClick={async () => { if (confirm('Startwerte der vorgegebenen Aktivitäten wiederherstellen? Eigene Aktivitäten bleiben.')) { await saveMany('types', DEFAULT_TYPES.map(t => ({ ...t, favorite: data.types.find(x => x.id === t.id)?.favorite ?? t.favorite }))); toast('Startwerte wiederhergestellt'); } }}>Startwerte wiederherstellen</Btn></div>
      </Card>
      <Card title="Medikamente & Änderungen">
        <p className="muted tiny">Nur zur Dokumentation (z. B. „neu begonnen“, „abgesetzt“). Die App gibt keine Dosierungsempfehlungen.</p>
        {[...data.meds].sort((a, b) => b.ts - a.ts).map(m => <div key={m.id} className="row between item"><div><b>{m.name}</b><div className="muted tiny">{fmtDateY(m.ts)} · {m.change}</div></div><button className="link danger" onClick={() => confirm('Eintrag löschen?') && st.remove('meds', m.id)}>✕</button></div>)}
        <Text label="Medikament" value={med.name} onChange={v => setMed({ ...med, name: v })} />
        <Text label="Änderung" value={med.change} onChange={v => setMed({ ...med, change: v })} placeholder="z. B. neu begonnen" />
        <label className="field"><span>Datum</span><input type="date" value={dayKey(med.ts)} onChange={e => setMed({ ...med, ts: new Date(e.target.value + 'T12:00').getTime() })} /></label>
        <Btn small onClick={async () => { if (!med.name.trim()) return; await save('meds', med); setMed({ id: uid(), ts: Date.now(), name: '', change: '' }); toast('Gespeichert'); }}>Hinzufügen</Btn>
      </Card>
      <Card title="Daten & Backup">
        <p className="small">Alle Daten bleiben auf diesem Gerät (IndexedDB). Ohne deine Zustimmung wird nichts an externe Dienste übertragen. Ausnahmen nur, wenn du sie einschaltest: Spracherkennung (das Gesprochene geht zur Erkennung an Google) und Google Kalender (Termine werden nur gelesen). {s.lastBackup ? `Letztes Backup: ${fmtDateY(s.lastBackup)}.` : 'Noch kein Backup.'}</p>
        <div className="row gap wrap"><Btn onClick={exportJSON}>Backup (JSON) speichern</Btn><Btn kind="soft" onClick={() => file.current?.click()}>Backup einspielen</Btn></div>
        <input ref={file} type="file" accept="application/json,.json" hidden onChange={e => { const f = e.target.files?.[0]; if (f) importJSON(f); e.target.value = ''; }} />
        <div className="label">CSV-Export (z. B. für Tabellen oder Arzttermine)</div>
        <div className="chips">{(['activities', 'checkins', 'standtests', 'crashes', 'events', 'meds'] as const).map(k => <button key={k} className="chip" onClick={() => { const rows = (data as any)[k]; if (!rows.length) return toast('Keine Einträge'); download(`pots-compass-${k}-${dayKey(Date.now())}.csv`, toCSV(rows), 'text/csv'); }}>{({ activities: 'Aktivitäten', checkins: 'Check-ins', standtests: 'Stehtests', crashes: 'Crashs', events: 'Termine', meds: 'Medikamente' } as any)[k]}</button>)}
          <button className="chip" onClick={() => download(`pots-compass-tage-${dayKey(Date.now())}.csv`, toCSV(r.days.filter(d => !d.future).map(d => ({ datum: d.key, belastung: round(d.lp, 1), belastbarkeit: round(d.capacity), energie_morgens: round(d.eMorning), symptome: d.symMean !== undefined ? round(d.symMean, 2) : '', risiko: r.retroRisk.get(d.key)?.index ?? '', trigger: d.triggers.join('|') }))), 'text/csv')}>Tagesübersicht</button></div>
        <Num label="An Backup erinnern alle" unit="Tage" value={s.backupDays} onChange={v => v && setSettings({ backupDays: v })} />
        <Details summary="Alle Daten löschen">
          <p className="small">Löscht {demo ? 'alle Demo-Daten' : 'alle deine Gesundheitsdaten auf diesem Gerät'} unwiderruflich. Mach vorher ein Backup, falls du sie behalten möchtest.</p>
          <Text label="Zur Bestätigung LÖSCHEN eingeben" value={del} onChange={setDel} />
          <Btn kind="danger" disabled={del !== 'LÖSCHEN'} onClick={async () => { await wipe(); setDel(''); toast('Alle Daten gelöscht'); }}>Endgültig löschen</Btn>
        </Details>
      </Card>
      <Card title="Demo">
        <Toggle label="Demo-Modus mit fiktiven Daten" hint="Getrennte Datenbank. Beim Ausschalten siehst du wieder deine echten Daten." value={demo} onChange={v => switchDemo(v)} />
      </Card>
      <Card title="App">
        {canInstall ? <Btn onClick={async () => { deferredPrompt?.prompt(); await deferredPrompt?.userChoice; deferredPrompt = null; setCanInstall(false); }}>Als App installieren</Btn>
          : <p className="small">Installieren: im Chrome-Menü (⋮) „App installieren“ bzw. „Zum Startbildschirm hinzufügen“ wählen. Danach funktioniert POTS Compass auch offline.</p>}
        <p className="muted tiny">POTS Compass ersetzt keine ärztliche Untersuchung, stellt keine Diagnosen und gibt keine Medikamentendosierungen vor. Bei akuten schweren Beschwerden: Notruf 112.</p>
      </Card>
      <Sheet open={!!editType} onClose={() => setEditType(null)} title="Aktivität bearbeiten">{editType && <TypeForm type={data.types.some(t => t.id === editType.id) ? editType : undefined} onDone={() => setEditType(null)} />}</Sheet>
      <Sheet open={doc} onClose={() => setDoc(false)} title="So rechnet POTS Compass"><ModelDoc /></Sheet>
    </div>
  );
}
export { symLabel, daysSince };

function NameField() {
  const { data, setSettings } = useStore();
  const [v, setV] = useState(data.settings.name || '');
  return (
    <label className="field"><span>Dein Vorname (für die Begrüßung, optional)</span>
      <input value={v} onChange={e => setV(e.target.value)} onBlur={() => v.trim() !== (data.settings.name || '') && setSettings({ name: v.trim() })} placeholder="Vorname" />
    </label>
  );
}
