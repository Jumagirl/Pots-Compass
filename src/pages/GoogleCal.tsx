import React, { useState } from 'react';
import { useStore } from '../store';
import { Btn, Card, Details, Text, Toggle } from '../ui/common';
import { authorize, disconnect, fetchEvents, GCal, hasToken, listCalendars, merge } from '../gcal';
import { DAY, fmtDT } from '../util';

const SKIP_CAL = /(#holiday@|#contacts@|#weeknum@|feiertag|geburtstag)/i;

/** Abgleich mit Google Kalender. interactive = durch Tipp ausgelöst (darf das Anmeldefenster öffnen). */
export function useGcalSync() {
  const st = useStore(); const { data, saveMany, remove, setSettings, toast } = st;
  const [busy, setBusy] = useState(false);
  const [cals, setCals] = useState<GCal[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const s = data.settings;
  const sync = async (opts: { firstTime?: boolean } = {}) => {
    if (!s.gcalClientId?.trim()) { setErr('Bitte zuerst die Client-ID eintragen.'); return; }
    setBusy(true); setErr(null);
    try {
      if (!navigator.onLine) throw new Error('Keine Internetverbindung – bitte später aktualisieren.');
      if (!hasToken()) await authorize(s.gcalClientId, !opts.firstTime && !!s.gcalLastSync);
      const list = await listCalendars(); setCals(list);
      const ids = s.gcalCalendars ? s.gcalCalendars.filter(id => list.some(c => c.id === id)) : list.filter(c => !SKIP_CAL.test(c.id + ' ' + c.name)).map(c => c.id);
      if (!ids.length) throw new Error('Kein Kalender ausgewählt – bitte unter „Welche Kalender?“ mindestens einen einschalten.');
      const now = Date.now(); const from = now - DAY; const to = now + 35 * DAY;
      const incoming = await fetchEvents(ids, list, from, to, !!s.gcalAllDay);
      const { save, remove: rm, linked } = merge(data, incoming, from);
      if (save.length) await saveMany('events', save);
      for (const id of rm) await remove('events', id);
      await setSettings({ gcalEnabled: true, gcalLastSync: Date.now(), ...(s.gcalCalendars ? {} : { gcalCalendars: ids }) });
      toast(`Google Kalender: ${incoming.length} Termin(e) abgeglichen${save.length ? `, ${save.length} neu/geändert` : ''}${rm.length ? `, ${rm.length} entfernt` : ''}${linked ? `, ${linked} mit vorhandenen Einträgen verknüpft` : ''}`);
    } catch (e: any) { setErr(e?.message || 'Abgleich fehlgeschlagen.'); }
    setBusy(false);
  };
  return { sync, busy, cals, err, setCals };
}

export function GoogleCalCard() {
  const { data, setSettings, remove, toast } = useStore();
  const s = data.settings;
  const { sync, busy, cals, err } = useGcalSync();
  const [cid, setCid] = useState(s.gcalClientId || '');
  const imported = data.events.filter(e => e.source === 'google');
  return (
    <Card title="Google Kalender">
      <p className="small">POTS Compass liest deine Termine aus Google (nur lesen) und erstellt dafür Belastungsschätzung und Prognose. Es werden <b>keine</b> Gesundheitsdaten an Google übertragen.</p>
      <p className="muted tiny">Tipp: Stell in deiner Handy-Kalender-App einmal deinen Google-Kalender als Standard ein. Dann landen auch Termine, die du dort einträgst, bei Google und damit hier.</p>
      <Text label="Google OAuth-Client-ID" value={cid} placeholder="…apps.googleusercontent.com" onChange={setCid} />
      {cid.trim() !== (s.gcalClientId || '') && <Btn small kind="soft" onClick={async () => { await setSettings({ gcalClientId: cid.trim() }); toast('Client-ID gespeichert'); }}>Client-ID speichern</Btn>}
      <div className="row gap wrap">
        <Btn disabled={busy || !s.gcalClientId} onClick={() => sync({ firstTime: !s.gcalLastSync })}>{busy ? 'Hole Termine …' : s.gcalLastSync ? 'Termine jetzt aktualisieren' : 'Verbinden & Termine holen'}</Btn>
        {s.gcalEnabled && <Btn kind="ghost" small onClick={async () => {
          disconnect();
          const fut = imported.filter(e => e.start > Date.now());
          if (fut.length && confirm(`Verbindung trennen. Sollen die ${fut.length} übernommenen zukünftigen Termine aus POTS Compass entfernt werden?`)) for (const e of fut) await remove('events', e.id);
          await setSettings({ gcalEnabled: false }); toast('Google Kalender getrennt');
        }}>Trennen</Btn>}
      </div>
      {err && <div className="alert abklaeren small">{err}</div>}
      {s.gcalLastSync && <p className="muted tiny">Zuletzt abgeglichen: {fmtDT(s.gcalLastSync)} · {imported.length} übernommene Termine. Abgeglichen werden die nächsten 5 Wochen.</p>}
      {cals && <Details summary="Welche Kalender?" open>
        {cals.map(c => (
          <Toggle key={c.id} label={c.name + (c.primary ? ' (Hauptkalender)' : '')} value={(s.gcalCalendars || []).includes(c.id)}
            onChange={v => setSettings({ gcalCalendars: v ? [...new Set([...(s.gcalCalendars || []), c.id])] : (s.gcalCalendars || []).filter(x => x !== c.id) })} />
        ))}
        <p className="muted tiny">Änderungen gelten beim nächsten Aktualisieren.</p>
      </Details>}
      <Toggle label="Ganztägige Termine übernehmen" hint="z. B. Urlaub oder Erinnerungen – meist ohne Belastung, daher standardmäßig aus." value={!!s.gcalAllDay} onChange={v => setSettings({ gcalAllDay: v })} />
      <Details summary="Einmalige Einrichtung bei Google (ca. 10 min)">
        <ol className="list small">
          <li>Öffne <b>console.cloud.google.com</b> (mit deinem Google-Konto) und lege oben ein neues Projekt an, z. B. „POTS Compass“.</li>
          <li>Suche oben nach <b>Google Calendar API</b> und tippe auf <b>Aktivieren</b>.</li>
          <li>Öffne <b>Google Auth Platform</b> → <b>Branding</b>: App-Name „POTS Compass“, deine E-Mail als Support-Adresse, speichern. Bei <b>Zielgruppe</b>: „Extern“, dann unter <b>Testnutzer</b> deine eigene Gmail-Adresse hinzufügen.</li>
          <li>Unter <b>Clients</b> → <b>Client erstellen</b> → Typ <b>Webanwendung</b>. Bei „Autorisierte JavaScript-Quellen“ eintragen: <b>https://jumagirl.github.io</b> → Erstellen.</li>
          <li>Die angezeigte <b>Client-ID</b> (endet auf „.apps.googleusercontent.com“) kopieren, oben einfügen und speichern. Dann „Verbinden & Termine holen“.</li>
        </ol>
        <p className="muted tiny">Google zeigt beim ersten Verbinden ggf. „Google hat diese App nicht überprüft“ – das ist bei selbst eingerichteten Apps normal: „Weiter“ wählen. Die App fragt nur Leserechte für Kalender an.</p>
      </Details>
    </Card>
  );
}

/** Kleiner Hinweis auf Dashboard/Kalender, wenn der letzte Abgleich älter ist. */
export function GcalRefresh({ compact }: { compact?: boolean }) {
  const { data } = useStore(); const s = data.settings;
  const { sync, busy, err } = useGcalSync();
  if (!s.gcalEnabled || !s.gcalClientId) return null;
  const age = s.gcalLastSync ? (Date.now() - s.gcalLastSync) / 3600_000 : Infinity;
  if (compact && age < 6) return null;
  return (
    <div className="row between gcal-refresh">
      <span className="muted small">Google Kalender{s.gcalLastSync ? ` · zuletzt ${fmtDT(s.gcalLastSync)}` : ''}{err ? ` · ${err}` : ''}</span>
      <Btn small kind="soft" disabled={busy} onClick={() => sync()}>{busy ? '…' : 'Aktualisieren'}</Btn>
    </div>
  );
}
