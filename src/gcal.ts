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
  const r = await fetch('https://www.googleapis.com/calendar/v3/' + path, { headers: { Authorization: 'Bearer ' + token!.value } });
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
const KIND_RULES: [EventKind, RegExp][] = [
  ['Arzttermin', /(arzt|ärztin|praxis|mvz|klinik|krankenhaus|ambulanz|dr\.|doktor|kardiolog|neurolog|internist|hausarzt|zahnarzt|labor|blutabnahme|therapie|therapeut|physio|ergo|logopäd|psychiater|psycholog|reha|untersuchung|ekg|mrt|röntgen|impfung)/i],
  ['Behördentermin', /(amt|jobcenter|behörde|bürgerbüro|bürgeramt|krankenkasse|viactiv|rentenversicherung|versorgungsamt|gericht|anwalt|bank|post|wbs|wohnungsbesichtigung|besichtigung)/i],
  ['Betreuungstermin', /(betreuung|betreuer|assistenz|pflegedienst|ambulant|alltagshilfe|haushaltshilfe|sozialarbeit)/i],
  ['Einkauf', /(einkauf|einkaufen|supermarkt|rewe|edeka|aldi|lidl|penny|netto|drogerie|dm |rossmann|apotheke)/i],
  ['Besuch', /(besuch|treffen|kaffee|geburtstag|feier|party|essen gehen|date|freund|freundin|mama|papa|familie|theater|kino|konzert)/i],
  ['Haushalt', /(putzen|wäsche|aufräumen|staubsaugen|haushalt)/i],
  ['Duschen', /(duschen|haare waschen|baden)/i],
  ['Gaming', /(gaming|zocken|raid|ranked|stream|discord)/i],
];
const MEDICAL = /(arzt|ärztin|praxis|mvz|klinik|krankenhaus|ambulanz|dr\.|doktor|kardiolog|neurolog|internist|hausarzt|zahnarzt|labor|blutabnahme|therapie|physio|ergo|logopäd|psychiater|reha|untersuchung|ekg|mrt|röntgen|impfung)/i;

export function kindOf(title: string, location = ''): EventKind {
  const t = `${title} ${location}`;
  for (const [k, re] of KIND_RULES) if (re.test(t)) return k;
  return 'Sonstiges';
}

/** Google-Ereignis → Kalendereintrag mit Vorlage der erkannten Art. Dauer und Zeit kommen aus Google. */
export function mapEvent(g: any, calName: string): CalEvent | null {
  if (g.status === 'cancelled') return null;
  const allDay = !!g.start?.date && !g.start?.dateTime;
  const start = new Date(g.start?.dateTime || g.start?.date + 'T00:00:00').getTime();
  const end = new Date(g.end?.dateTime || g.end?.date + 'T00:00:00').getTime();
  if (!Number.isFinite(start)) return null;
  const title = (g.summary || 'Termin').trim();
  const kind = kindOf(title, g.location || '');
  const tpl = EVENT_TEMPLATES[kind];
  const dur = allDay ? tpl.durationMin : Math.max(5, Math.round((end - start) / 60000));
  // ohne Ort gilt die Vorlage (Einkauf/Arzt = unterwegs); „zuhause/online/Telefon“ = keine Wege
  const home = !!g.location && /(zuhause|zu hause|daheim|online|telefon|video|zoom|teams)/i.test(g.location);
  const travel = home ? 0 : g.location && !tpl.travelMin ? 30 : tpl.travelMin;
  // Bei sehr langen Terminen Sitz-/Stehanteil an die Dauer anpassen
  const scale = tpl.durationMin ? Math.min(4, dur / tpl.durationMin) : 1;
  return {
    id: 'g_' + g.id, extId: g.id, source: 'google', calName, title, kind, start: allDay ? start + 10 * 3600_000 : start,
    ...tpl, durationMin: dur, travelMin: travel, walkMin: home ? 0 : tpl.walkMin, waitMin: home ? 0 : tpl.waitMin,
    sitMin: Math.round(tpl.sitMin * scale), standMin: Math.round(tpl.standMin * scale),
    medical: MEDICAL.test(title) || tpl.medical, status: 'geplant', allDay,
    note: [g.location ? `Ort: ${g.location}` : '', 'Aus Google Kalender übernommen – Belastung geschätzt aus dem Titel.'].filter(Boolean).join(' · '),
  } as CalEvent;
}

/** Abgleich: neue Termine anlegen, geänderte aktualisieren (deine Belastungsangaben bleiben, wenn du sie angepasst hast), in Google gelöschte zukünftige Termine entfernen. */
export function merge(data: Data, incoming: CalEvent[], fromTs: number) {
  const byExt = new Map(data.events.filter(e => e.source === 'google').map(e => [e.extId, e]));
  const save: CalEvent[] = []; const remove: string[] = [];
  const seen = new Set<string>();
  for (const n of incoming) {
    seen.add(n.extId!);
    const old = byExt.get(n.extId);
    if (!old) { save.push(n); continue; }
    const keep = old.edited ? { ...old, title: n.title, start: n.start, durationMin: n.durationMin, calName: n.calName } : { ...n, id: old.id, status: old.status === 'abgesagt' || old.status === 'erledigt' || old.status === 'erfasst' ? old.status : n.status };
    if (JSON.stringify(keep) !== JSON.stringify(old)) save.push(keep);
  }
  for (const [ext, e] of byExt) if (!seen.has(ext!) && e.start >= fromTs) remove.push(e.id);
  return { save, remove };
}

export async function fetchEvents(calIds: string[], cals: GCal[], from: number, to: number, allDay: boolean): Promise<CalEvent[]> {
  const out: CalEvent[] = [];
  for (const id of calIds) {
    const name = cals.find(c => c.id === id)?.name || 'Google';
    let page = '';
    for (let i = 0; i < 5; i++) {
      const j = await api(`calendars/${encodeURIComponent(id)}/events?singleEvents=true&orderBy=startTime&maxResults=250&timeMin=${new Date(from).toISOString()}&timeMax=${new Date(to).toISOString()}${page ? '&pageToken=' + page : ''}`);
      for (const g of j.items || []) { const e = mapEvent(g, name); if (e && (allDay || !e.allDay)) out.push(e); }
      if (!j.nextPageToken) break; page = j.nextPageToken;
    }
  }
  return out;
}

export const newId = uid;
