// Google Kalender (nur lesen): Termine holen und als Kalendereinträge mit geschätzter Belastung übernehmen.
// Es werden keine Gesundheitsdaten an Google übertragen – nur Leseanfragen für Termine.
import type { CalEvent, Data, EventKind } from './types';
import { EVENT_TEMPLATES } from './catalog';
import { uid } from './util';

const SCOPE = 'https://www.googleapis.com/auth/calendar.readonly';
let token: { value: string; exp: number } | null = null;
let gisPromise: Promise<void> | null = null;

export const hasToken = () => !!token && token.exp > Date.now() + 60000;

function loadGis(): Promise<void> {
  if ((window as any).google?.accounts?.oauth2) return Promise.resolve();
  if (gisPromise) return gisPromise;
  gisPromise = new Promise((res, rej) => {
    const s = document.createElement('script'); s.src = 'https://accounts.google.com/gsi/client'; s.async = true;
    s.onload = () => res(); s.onerror = () => { gisPromise = null; rej(new Error('Google-Anmeldung konnte nicht geladen werden (offline?).')); };
    document.head.appendChild(s);
  });
  return gisPromise;
}

/** Holt ein Zugriffstoken. Muss durch einen Tipp ausgelöst werden (Google öffnet ein Anmeldefenster). */
export async function authorize(clientId: string, silent = false): Promise<void> {
  await loadGis();
  await new Promise<void>((res, rej) => {
    const client = (window as any).google.accounts.oauth2.initTokenClient({
      client_id: clientId.trim(), scope: SCOPE,
      callback: (r: any) => { if (r.error) return rej(new Error(errText(r.error))); token = { value: r.access_token, exp: Date.now() + (Number(r.expires_in) || 3600) * 1000 }; res(); },
      error_callback: (e: any) => rej(new Error(e?.type === 'popup_closed' ? 'Anmeldung abgebrochen.' : e?.type === 'popup_failed_to_open' ? 'Das Anmeldefenster wurde blockiert. Bitte Pop-ups für diese Seite erlauben.' : 'Anmeldung fehlgeschlagen.')),
    });
    client.requestAccessToken({ prompt: silent ? '' : 'consent' });
  });
}
function errText(e: string) {
  return e === 'access_denied' ? 'Zugriff wurde nicht erlaubt.' : e === 'invalid_client' ? 'Die Client-ID stimmt nicht.' : `Google meldet: ${e}`;
}
export function disconnect() {
  try { if (token) (window as any).google?.accounts?.oauth2?.revoke(token.value, () => undefined); } catch { /* */ }
  token = null;
}

async function api(path: string) {
  if (!hasToken()) throw new Error('nicht angemeldet');
  let r: Response;
  try { r = await fetch('https://www.googleapis.com/calendar/v3/' + path, { headers: { Authorization: 'Bearer ' + token!.value } }); }
  catch { throw new Error('Keine Internetverbindung – bitte später aktualisieren.'); }
  if (r.status === 401) { token = null; throw new Error('Anmeldung abgelaufen – bitte erneut verbinden.'); }
  if (!r.ok) throw new Error(`Google Kalender antwortet mit Fehler ${r.status}.`);
  return r.json();
}

export interface GCal { id: string; name: string; primary: boolean; color?: string }
export async function listCalendars(): Promise<GCal[]> {
  const j = await api('users/me/calendarList?minAccessRole=reader');
  return (j.items || []).map((c: any) => ({ id: c.id, name: c.summaryOverride || c.summary, primary: !!c.primary, color: c.backgroundColor }));
}

// ---------- Zuordnung Titel → Termin-Art ----------
// Muster gelten nur am Wortanfang (verhindert „labor“ in „Kollaboration“, „date“ in „Update“, „amt“ in „Gesamtschule“).
const B = (src: string) => new RegExp('(?<![a-zäöüß])(?:' + src + ')', 'i');
const NOT_HUMAN = B('tier|tierarzt|tierklinik|tüv|kfz|auto|werkstatt|hund|katze');
const MED_SRC = '\\S*arzt|\\S*ärzt|heilprakti|medizinisch|praxis|mvz|klinik|krankenhaus|ambulanz|notaufnahme|dr\\.|doktor|sprechstunde|videosprechstunde|tele-?sprechstunde|termin bei dr|' +
  'kardio|neuro|ortho|derma|hautarzt|hautklinik|hno(?![a-zäöüß])|gyn|uro(?![a-zäöüß])|urolog|endokrin|gastro|pneumo|lungenfunktion|spirometrie|rheuma|onko|radiolog|internist|zahn|kieferorth|pzr|' +
  'tilt|schlaflabor|augenklinik|augen lasern|augenheilkunde|kontrolltermin|check-?up|krankmeldung|hebamme|akupunktur|ernährungsberatung|gesundheitsamt|krankschreibung|au abholen|au-bescheinigung|arbeitsunfähig|' +
  '\\S*log(e|in|ie)(?![a-zäöüß])|blutabnahme|blutentnahme|blutbild|' +
  '\\S*therapie|\\S*therapeut|physio|ergotherap|logopäd|krankengymnastik|osteopath|manuelle|lymph|massage|psychiater|psycholog|psychotherap|reha|' +
  '\\S*untersuchung|ekg|herzecho|herzultraschall|sonografie|sono(?![a-zäöüß])|mrt|ct(?![a-zäöüß])|röntgen|szinti|schellong|kipptisch|langzeit|holter|infusion|impfung|spritze|op(?![a-zäöüß])|operation|nachsorge|vorsorge|' +
  'begutachtung|md(k)?(?![a-zäöüß])|pflegegrad|gutachter|sanitätshaus|hilfsmittel|selbsthilfe|rezept|befund';
const MEDICAL_STRONG = B(MED_SRC);
// Kurzwörter zählen nur allein (max. 2 Wörter) oder mit medizinischem Zusammenhang („Logo entwerfen“, „1 KG Kartoffeln“ nicht)
const SHORT = B('logo|echo|kg|ergo|labor|ultraschall|physio|reha|op')
const SHORT_END = /(?<![a-zäöüß])(logo|echo|kg|ergo|labor|ultraschall|physio|reha|op)(?![a-zäöüß])/i;
const MED_CONTEXT = B('frau|herr|termin|praxis|dr\\.|herz|befund|ergebnis|blut|arzt|ärzt|klinik|kontrolle|nachsorge|sport|schulter|knie|rücken|bein');
const MEDICAL = { test: (t: string) => {
  if (MEDICAL_STRONG.test(t)) return true;
  if (SHORT_END.test(t) && SHORT.test(t)) { const w = t.trim().split(/\s+/).filter(Boolean); return w.length === 1 || (w.length === 2 && /^[A-ZÄÖÜ]/.test(w[1])) || MED_CONTEXT.test(t); } // „Physio Müller“ ja, „Logo entwerfen“ nein
  return false;
} };
const KIND_RULES: [EventKind, RegExp][] = [
  ['Arzttermin', MEDICAL],
  ['Behördentermin', B('\\S*amt(?![a-zäöüß])|amtsgericht|\\S*gericht|ämter|jobcenter|behörde|bürgerbüro|bürgeramt|sozialamt|wohngeld|krankenkasse|viactiv|aok|tk(?![a-zäöüß])|rentenversicherung|versorgungsamt|gericht|anwalt|anwältin|notar|bank(?![a-zäöüß])|bankberatung|bankfiliale|sparkasse|volksbank|commerzbank|post(?![a-zäöüß])|postbank|postfiliale|rathaus|wbs|wohnungsbesichtigung|besichtigung|vermieter')],
  ['Betreuungstermin', B('betreuung|betreuer|assistenz|pflegedienst|alltagshilfe|haushaltshilfe|sozialarbeit|eingliederungshilfe')],
  ['Einkauf', B('einkauf|einkaufen|supermarkt|rewe|edeka|aldi|lidl|penny|netto|kaufland|drogerie|dm(?![a-zäöüß])|rossmann|apotheke|shoppen')],
  ['Besuch', B('besuch|treffen|kaffee (trinken|mit)|café|geburtstagsfeier|geburtstag bei|party|essen gehen|date(?![a-zäöüß])|theater|kino|konzert|verabredung')],
  ['Haushalt', B('putzen|wäsche|aufräumen|staubsaugen|haushalt')],
  ['Duschen', B('duschen|haare waschen|(?<!-)baden(?![a-zäöüß-])')],
  ['Gaming', B('gaming|zocken|raid|ranked|stream|discord')],
];
const PHONE = B('telefon|telefonat|anruf|anrufen|video|online|zoom|teams|tele-?sprechstunde|videosprechstunde');
const UNCLEAR_APPOINTMENT = { test: (t: string) => /^\s*(termin|kontrolle|untersuchung|nachsorge|vorsorge|sprechstunde)\s*$/i.test(t) || (B('termin|kontrolle|untersuchung').test(t) && B('dr\\.|befund|ergebnis|blut|herz|nachsorge|vorsorge').test(t)) };

export function kindOf(title: string, location = ''): EventKind {
  const t = `${title} ${location}`;
  if (/geburtstag/i.test(t) && !/(praxis|sprechstunde)/i.test(t)) return 'Besuch';
  if (/besuch/i.test(t) && /(krankenhaus|klinik|pflegeheim|altenheim)/i.test(t) && !/(arzt|termin|untersuchung)/i.test(t)) return 'Besuch';
  for (const [k, re] of KIND_RULES) {
    if (k === 'Arzttermin' && NOT_HUMAN.test(t)) continue;
    if (re.test(t)) return k;
  }
  return 'Sonstiges';
}
/** Im Zweifel medizinisch: echte Arzt-/Therapiebegriffe oder unklare „Termin/Untersuchung/Kontrolle“ ohne andere Zuordnung. */
export function isMedical(title: string, location = '', kind = kindOf(title, location)) {
  const t = `${title} ${location}`;
  if (NOT_HUMAN.test(t) && !/(?<![a-zäöüß])(arzt|praxis|klinik)/i.test(t.replace(/tierarzt|tierklinik/gi, ''))) return false;
  if (/geburtstag/i.test(t) && !/(?<![a-zäöüß])(praxis|termin)/i.test(t)) return false;
  return kind === 'Arzttermin' || (kind === 'Sonstiges' && UNCLEAR_APPOINTMENT.test(t));
}

/** Google-Ereignis → Kalendereinträge (ganztägige über mehrere Tage: je ein Eintrag pro Tag, max. 14). */
export function mapEvent(g: any, calName: string): CalEvent | null {
  return mapEventAll(g, calName)[0] ?? null;
}
export function mapEventAll(g: any, calName: string): CalEvent[] {
  if (g.status === 'cancelled') return [];
  const allDay = !!g.start?.date && !g.start?.dateTime;
  const start = new Date(g.start?.dateTime || g.start?.date + 'T00:00:00').getTime();
  const end = new Date(g.end?.dateTime || g.end?.date + 'T00:00:00').getTime();
  if (!Number.isFinite(start)) return [];
  const title = (g.summary || 'Termin').trim();
  const loc = (g.location || '').trim();
  const kind = kindOf(title, loc);
  const tpl = EVENT_TEMPLATES[kind];
  const dur = allDay ? tpl.durationMin : Math.max(5, Math.round((end - start) / 60000));
  // ohne Ort gilt die Vorlage (Einkauf/Arzt = unterwegs); Telefon/Video/zuhause (auch im Titel) = keine Wege
  const home = PHONE.test(title) || (!!loc && /(zuhause|zu hause|daheim|online|telefon|video|zoom|teams)/i.test(loc));
  const travel = home ? 0 : loc && !tpl.travelMin ? 30 : tpl.travelMin;
  const scale = tpl.durationMin ? Math.min(4, dur / tpl.durationMin) : 1;
  const base = {
    extId: g.id, source: 'google' as const, calName, title, kind,
    ...tpl, durationMin: dur, travelMin: travel, walkMin: home ? 0 : tpl.walkMin, waitMin: home ? 0 : tpl.waitMin,
    sitMin: Math.round(tpl.sitMin * scale), standMin: Math.round(tpl.standMin * scale),
    medical: isMedical(title, loc, kind), status: 'geplant' as const, allDay,
    note: [loc ? `Ort: ${loc}` : '', 'Aus Google Kalender übernommen – Belastung geschätzt aus dem Titel.'].filter(Boolean).join(' · '),
  };
  if (!allDay) return [{ id: 'g_' + g.id, start, ...base } as CalEvent];
  const days = Math.max(1, Math.min(14, Math.round((end - start) / 86400000)));
  return Array.from({ length: days }, (_, i) => ({ id: `g_${g.id}_${i}`, ...base, extId: `${g.id}#${i}`, start: start + i * 86400000 + 10 * 3600_000 } as CalEvent));
}

/** Abgleich: neue Termine anlegen, geänderte aktualisieren (deine Belastungsangaben und Notizen bleiben), in Google gelöschte zukünftige Termine entfernen.
 *  Ein schon von Hand eingetragener Termin zur gleichen Zeit wird mit dem Google-Termin verknüpft statt verdoppelt. */
export function merge(data: Data, incoming: CalEvent[], fromTs: number) {
  const byExt = new Map(data.events.filter(e => e.source === 'google').map(e => [e.extId, e]));
  const manual = data.events.filter(e => e.source !== 'google');
  const save: CalEvent[] = []; const remove: string[] = []; let linked = 0;
  const seen = new Set<string>(); const usedManual = new Set<string>();
  const similar = (a: string, b: string) => { const n = (x: string) => x.toLowerCase().replace(/[^a-zäöüß]/g, ''); const x = n(a), y = n(b); if (x.length < 3 || y.length < 3) return false; return x.slice(0, 5) === y.slice(0, 5) || (y.length >= 5 && x.includes(y.slice(0, 5))) || (x.length >= 5 && y.includes(x.slice(0, 5))); };
  for (const n of incoming) {
    if (seen.has(n.extId!)) continue; seen.add(n.extId!);
    const old = byExt.get(n.extId);
    if (!old) {
      // nur bei ähnlichem Titel und höchstens 30 min Abstand verknüpfen; sonst beide behalten (mögliche Doppelung wird im Kalender markiert)
      const m = manual.find(e => !usedManual.has(e.id) && Math.abs(e.start - n.start) <= 30 * 60000 && similar(e.title, n.title));
      if (m) { usedManual.add(m.id); linked++; save.push({ ...m, source: 'google', extId: n.extId, calName: n.calName, title: n.title, start: n.start, durationMin: n.durationMin, edited: true, medical: m.medical || n.medical }); continue; }
      save.push(n); continue;
    }
    const keepStatus = old.status === 'abgesagt' || old.status === 'erledigt' || old.status === 'erfasst' ? old.status : n.status;
    const keep = old.edited
      ? { ...old, title: n.title, start: n.start, durationMin: n.durationMin, calName: n.calName }
      : { ...n, id: old.id, status: keepStatus, note: old.note ?? n.note };
    if (JSON.stringify(keep) !== JSON.stringify(old)) save.push(keep);
  }
  for (const [ext, e] of byExt) if (!seen.has(ext!) && e.start >= fromTs) remove.push(e.id);
  return { save, remove, linked };
}

export async function fetchEvents(calIds: string[], cals: GCal[], from: number, to: number, allDay: boolean): Promise<CalEvent[]> {
  const out: CalEvent[] = [];
  for (const id of calIds) {
    const name = cals.find(c => c.id === id)?.name || 'Google';
    let page = '';
    for (let i = 0; i < 5; i++) {
      const j = await api(`calendars/${encodeURIComponent(id)}/events?singleEvents=true&orderBy=startTime&maxResults=250&timeMin=${new Date(from).toISOString()}&timeMax=${new Date(to).toISOString()}${page ? '&pageToken=' + page : ''}`);
      for (const g of j.items || []) for (const e of mapEventAll(g, name)) if (allDay || !e.allDay) out.push(e);
      if (!j.nextPageToken) break; page = j.nextPageToken;
    }
  }
  return out;
}

export const newId = uid;
