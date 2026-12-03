// Versteht frei gesprochene oder getippte Sätze (Deutsch) und macht daraus Einträge – komplett lokal, regelbasiert.
import type { ActivityEntry, ActivityType, CheckIn, Crash, Data, Position } from '../types';
import { symLabel, trigLabel } from '../catalog';
import { clamp, HOUR, uid } from '../util';

export interface ParseResult {
  activities: ActivityEntry[];
  durStated: boolean[]; // wurde die Dauer genannt?
  timeStated: boolean[]; // wurde eine Uhrzeit/Tageszeit genannt?
  checkin?: CheckIn;
  crash?: Crash;
  lines: string[]; // verständliche Zusammenfassung
  warnings: string[];
  understood: boolean;
}

const NUMS: Record<string, number> = {
  null: 0, kein: 0, keine: 0, eins: 1, ein: 1, eine: 1, einen: 1, einer: 1, zwei: 2, drei: 3, vier: 4, fünf: 5, sechs: 6, sieben: 7, acht: 8, neun: 9, zehn: 10,
  elf: 11, zwölf: 12, fünfzehn: 15, zwanzig: 20, fünfundzwanzig: 25, dreißig: 30, vierzig: 40, fünfundvierzig: 45, fünfzig: 50, sechzig: 60, neunzig: 90, hundert: 100,
};
function norm(t: string) {
  return ' ' + t.toLowerCase().replace(/ß/g, 'ß').replace(/[„“"!?;:]/g, ' ').replace(/(\d),(\d)/g, '$1.$2').replace(/\s+/g, ' ').trim() + ' ';
}
function toNum(w: string): number | undefined {
  if (/^\d+(\.\d+)?$/.test(w)) return Number(w);
  if (w in NUMS) return NUMS[w];
  return undefined;
}
const INTENSITY: [RegExp, number][] = [[/\b(extrem|unerträglich|massiv)\b/, 9], [/\b(sehr stark|richtig stark|sehr|heftig|krass|total|mega|voll)\b/, 8], [/\b(stark|ziemlich|deutlich)\b/, 7], [/\b(mittel|mäßig|einigermaßen|etwas mehr)\b/, 5], [/\b(leicht|bisschen|wenig|etwas)\b/, 3], [/\b(gar nicht|nicht|kein|keine|weg)\b/, 0]];

// ---------- Symptome ----------
const SYM: [string, RegExp][] = [
  ['erschoepfung', /(erschöpf\w*|müde|müdigkeit|fatigue|kaputt|platt| k\.? ?o\.? )/],
  ['schwindel', /(schwindel\w*|schwummrig|dreht sich)/],
  ['herzrasen', /(herzrasen|herz rast|puls rast|tachy\w*)/],
  ['herzklopfen', /(herzklopfen|herzstolpern|herz klopft)/],
  ['benommenheit', /(benommen\w*)/],
  ['brainfog', /(brain ?fog|brainfog|nebel im kopf|benebelt|matschig im kopf|kopf ist matsch)/],
  ['kopfdruck', /(kopfdruck|druck im kopf)/],
  ['kopfschmerzen', /(kopfschmerz\w*|kopfweh|migräne)/],
  ['uebelkeit', /(übel\w*|schlecht im magen)/],
  ['bauchschmerzen', /(bauchschmerz\w*|bauchweh|magenschmerz\w*)/],
  ['muskelschmerzen', /(muskelschmerz\w*|gliederschmerz\w*)/],
  ['muskelschwaeche', /(muskelschwäche|schwache beine|beine sind schwach|wackelige beine|wacklige beine)/],
  ['zittrigkeit', /(zittrig\w*|zitter\w*)/],
  ['atemnot', /(atemnot|luftnot|kurzatmig\w*|keine luft|schlecht luft)/],
  ['brustenge', /(brustenge|enge in der brust|druck auf der brust|brustschmerz\w*)/],
  ['kaelte', /(kälteintoleranz|friere|frier\w*|mir ist kalt)/],
  ['hitzeint', /(hitzeintoleranz|mir ist heiß|überhitzt)/],
  ['kalteHaende', /(kalte hände|kalte füße|eisige hände|eisige füße)/],
  ['schweiss', /(schweiß\w*|schwitz\w*)/],
  ['konzentration', /(konzentration\w*|kann mich nicht konzentrieren)/],
  ['krankheitsgefuehl', /(krankheitsgefühl|fühle mich krank|grippig|elend)/],
];

// ---------- Aktivitäten (Reihenfolge: spezifisch vor allgemein) ----------
const ACT: [string, RegExp][] = [
  ['duschen-haare', /(haare gewaschen|haare waschen|haarwäsche|dusch\w* (mit|und) haar\w*)/],
  ['duschen-warm', /(dusch\w*|geduscht)/],
  ['zaehne-sitz', /(zähne\w* im sitzen|zähne geputzt im sitzen|im sitzen zähne)/],
  ['zaehne-steh', /(zähne\w*|zähneputzen)/],
  ['foehnen', /(föhn\w*|geföhnt)/],
  ['kochen', /(gekocht|kochen|koche|essen gemacht|essen zubereitet|essen zubereiten)/],
  ['essen', /(gegessen|essen|frühstück\w*|mittagessen|abendessen)/],
  ['anziehen', /(angezogen|anziehen|umgezogen)/],
  ['toilette', /(toilette|klo|bad gegangen)/],
  ['gaming-ranked', /(ranked)/],
  ['gaming-konz', /(konzentriert gezockt|konzentriert gespielt|schwer\w* gespielt|competitive)/],
  ['gaming-entspannt', /(gezockt|zocken|gaming|gespielt|spiele[n]?|playstation|ps5|switch|pc gespielt)/],
  ['handy-liegen', /(handy|am telefon gescrollt|social media|tiktok|instagram|youtube im bett)/],
  ['tv', /(fernseh\w*|fern gesehen|serie|film|netflix|tv)/],
  ['telefon', /(telefoniert|telefonat|angerufen|telefonieren)/],
  ['besuch', /(besuch|besucht worden|freunde da|jemand da)/],
  ['aufraeumen', /(aufgeräumt|aufräumen|geputzt|putzen|haushalt|wäsche|gespült|abwasch|staubgesaugt)/],
  ['arzt', /(arzt|ärztin|praxis|kardiolog\w*|neurolog\w*|termin beim)/],
  ['einkaufen', /(eingekauft|einkaufen|einkauf|supermarkt|rewe|edeka|aldi|lidl|penny|netto)/],
  ['treppen', /(treppe\w*|stockwerk\w*)/],
  ['stehen-lang', /(lange gestanden|längere zeit gestanden|gestanden|anstehen|angestanden)/],
  ['sitzen-lang', /(lange gesessen|aufrecht gesessen|am schreibtisch gesessen|gesessen)/],
  ['liegen', /(hingelegt|gelegen|ausgeruht|liegen|pause im bett|ruhepause|mittagsschlaf|nickerchen|gedöst)/],
];

export function findNumberNear(words: string[], idx: number, range = 4, max = 10): number | undefined {
  for (let d = 1; d <= range; d++) {
    for (const j of [idx + d, idx - d]) {
      const w = words[j]; if (!w) continue;
      const n = toNum(w); if (n !== undefined && n <= max) {
        if (words[j + 1] && /^(minute|minuten|min|stunde|stunden|std|uhr|liter|l|prozent|%)$/.test(words[j + 1])) continue;
        return n;
      }
    }
  }
  return undefined;
}

function duration(seg: string): number | undefined {
  const s = seg;
  if (/(anderthalb|eineinhalb) stunden?/.test(s)) return 90;
  if (/(halbe stunde|halbe std)/.test(s)) return 30;
  if (/viertelstunde|viertel stunde/.test(s)) return 15;
  if (/dreiviertel stunde|dreiviertelstunde/.test(s)) return 45;
  const m = s.match(/(\d+(?:\.\d+)?|[a-zäöüß]+) ?(stunden|stunde|std|h)\b/);
  if (m) { const n = toNum(m[1]); if (n !== undefined) return n * 60; }
  const mm = s.match(/(\d+|[a-zäöüß]+) ?(minuten|minute|min)\b/);
  if (mm) { const n = toNum(mm[1]); if (n !== undefined) return n; }
  return undefined;
}

function timeOf(seg: string, now: number): number | undefined {
  const d = new Date(now);
  const m = seg.match(/um (\d{1,2})(?:[:.](\d{2}))?(?: uhr)?/) || seg.match(/(\d{1,2}) uhr/);
  if (m) { const h = Number(m[1]), mi = Number(m[2] || 0); if (h <= 23) { const t = new Date(d); t.setHours(h, mi, 0, 0); if (t.getTime() > now + HOUR) t.setDate(t.getDate() - 1); return t.getTime(); } }
  const at = (h: number, mi = 0) => { const t = new Date(d); t.setHours(h, mi, 0, 0); return Math.min(t.getTime(), now); };
  if (/\b(morgens|am morgen|früh am morgen|nach dem aufstehen)\b/.test(seg)) return at(9);
  if (/\b(vormittags|am vormittag)\b/.test(seg)) return at(10, 30);
  if (/\b(mittags|am mittag|zum mittag)\b/.test(seg)) return at(12, 30);
  if (/\b(nachmittags|am nachmittag)\b/.test(seg)) return at(15);
  if (/\b(abends|am abend|heute abend)\b/.test(seg)) return at(19);
  if (/heute (früh|morgen)|heute vormittag/.test(seg)) { const t = new Date(d); t.setHours(9, 0, 0, 0); return Math.min(t.getTime(), now); }
  if (/heute mittag/.test(seg)) { const t = new Date(d); t.setHours(12, 30, 0, 0); return Math.min(t.getTime(), now); }
  if (/heute nachmittag/.test(seg)) { const t = new Date(d); t.setHours(15, 0, 0, 0); return Math.min(t.getTime(), now); }
  if (/gestern abend/.test(seg)) { const t = new Date(d); t.setDate(t.getDate() - 1); t.setHours(20, 0, 0, 0); return t.getTime(); }
  return undefined;
}

export function parseSpeech(text: string, data: Data, now = Date.now()): ParseResult {
  const T = norm(text);
  const lines: string[] = []; const warnings: string[] = [];
  const typeMap = new Map(data.types.map(t => [t.id, t]));
  // Sätze in Abschnitte teilen
  const segs = T.split(/(?:[.,]| und dann | dann | danach | außerdem | und | später | anschließend )/).map(s => ' ' + s.trim() + ' ').filter(s => s.trim());
  // ---------- Aktivitäten ----------
  const activities: ActivityEntry[] = []; const durStated: boolean[] = []; const timeStated: boolean[] = [];
  const used = new Set<string>();
  for (const seg of segs) {
    let typeId: string | undefined;
    // eigene Aktivitäten zuerst (Name kommt im Satz vor)
    for (const t of data.types.filter(t => t.custom)) if (t.name.length > 2 && seg.includes(t.name.toLowerCase())) { typeId = t.id; break; }
    if (!typeId) for (const [id, re] of ACT) if (re.test(seg) && typeMap.has(id)) { typeId = id; break; }
    if (!typeId) continue;
    // "nicht geduscht", "will gleich duschen" ignorieren
    if ((/\b(nicht|nie|kein|keine|will|werde|möchte|gleich noch|übermorgen)\b/.test(seg) || /(^| )(?<!heute |am )morgen /.test(seg)) && !/\b(hab|habe|war|bin|gerade|grad|vorhin)\b/.test(seg)) continue;
    let t = typeMap.get(typeId) as ActivityType;
    let position: Position = t.position;
    if (/im sitzen|sitzend|hingesetzt/.test(seg)) position = 'sitzend';
    else if (/im stehen|stehend/.test(seg)) position = 'stehend';
    else if (/im liegen|liegend|im bett/.test(seg)) position = 'liegend';
    const durSaid = duration(seg);
    const dur = durSaid ?? t.defaultMin;
    const at = timeOf(seg, now);
    const start = at ?? now - dur * 60000;
    const key = typeId + Math.round(start / 60000);
    if (used.has(key)) continue; used.add(key);
    const e: ActivityEntry = { id: uid(), typeId, name: t.name, start, durationMin: dur, position, note: `Gesprochen: „${text.trim()}“` };
    const temp = seg.match(/(\d{2}) ?grad/); if (temp) e.tempC = Number(temp[1]);
    const heavy = seg.match(/(sehr anstrengend|total anstrengend|mega anstrengend)/) ? 9 : /anstrengend/.test(seg) ? 7 : /(locker|entspannt|easy|leicht)/.test(seg) && typeId !== 'gaming-entspannt' ? 3 : undefined;
    if (heavy !== undefined) e.energyCost = heavy;
    activities.push(e); durStated.push(durSaid !== undefined); timeStated.push(at !== undefined);
    lines.push(`Aktivität: ${t.name} · ${dur} min · ${position}${at ? ` · ${new Date(start).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}` : ''}`);
  }
  // ---------- Check-in ----------
  const ck: CheckIn = { id: uid(), ts: now, kind: new Date(now).getHours() < 13 ? 'morgen' : 'abend', symptoms: {}, triggers: [], warnings: [], note: `Gesprochen: „${text.trim()}“` };
  let ckUsed = false;
  const words = T.trim().split(' ');
  const wordIdx = (charIdx: number) => T.slice(0, charIdx).trim().split(' ').filter(Boolean).length;
  // Positionen aller genannten Symptome bestimmen, dann jeder Zahl genau ein Symptom zuordnen
  const hits: { key: string; pos: number }[] = [];
  for (const [key, re] of SYM) { const m = T.match(re); if (m && m.index !== undefined) hits.push({ key, pos: wordIdx(m.index) }); }
  hits.sort((a, b) => a.pos - b.pos);
  const consumed = new Set<number>();
  const isScore = (j: number) => { const w = words[j]; if (!w) return undefined; const n = toNum(w); if (n === undefined || n > 10) return undefined; if (words[j + 1] && /^(minute|minuten|min|stunde|stunden|std|uhr|liter|l|prozent|mal)$/.test(words[j + 1])) return undefined; return n; };
  const vals = new Map<string, number>();
  hits.forEach((h, i) => {
    const next = hits[i + 1]?.pos ?? words.length; const kwLen = 3;
    for (let j = h.pos; j < Math.min(next, h.pos + kwLen + 4); j++) { const n = isScore(j); if (n !== undefined && !consumed.has(j)) { consumed.add(j); vals.set(h.key, n); break; } }
  });
  hits.forEach((h, i) => {
    if (vals.has(h.key)) return; const prev = i > 0 ? hits[i - 1].pos : -1;
    for (let j = h.pos - 1; j > Math.max(prev, h.pos - 4); j--) { const n = isScore(j); if (n !== undefined && !consumed.has(j)) { consumed.add(j); vals.set(h.key, n); break; } }
  });
  for (const h of hits) {
    let v = vals.get(h.key);
    if (v === undefined) {
      const win = words.slice(Math.max(0, h.pos - 2), h.pos + 3).join(' ');
      const before = words.slice(Math.max(0, h.pos - 2), h.pos).join(' ');
      if ((/\b(nicht|kein|keinen|keine)$/.test(before) || /^\S+ (ist )?(weg|vorbei)\b/.test(words.slice(h.pos, h.pos + 3).join(' '))) && h.key !== 'atemnot') v = 0;
      else for (const [r, n] of INTENSITY) if (r.test(win) && n > 0) { v = n; break; }
      if (v === undefined) v = 5;
    }
    ck.symptoms[h.key] = clamp(Math.round(v), 0, 10); ckUsed = true;
  }
  // Schlaf
  const sl = T.match(/(\d+(?:\.\d+)?|[a-zäöüß]+) stunden geschlafen/) || T.match(/geschlafen[^.]{0,20}?(\d+(?:\.\d+)?|[a-zäöüß]+) stunden/);
  if (sl) { const n = toNum(sl[1]); if (n !== undefined && n <= 16) { ck.sleepHours = n; ckUsed = true; } }
  if (/(schlecht|kaum|wenig|unruhig) geschlafen/.test(T)) { ck.sleepQuality = 2; ckUsed = true; }
  else if (/(gut|super|toll|durch)geschlafen|(gut|super|toll) geschlafen/.test(T)) { ck.sleepQuality = 8; ckUsed = true; }
  else if (/(okay|ok|mittel|geht so) geschlafen/.test(T)) { ck.sleepQuality = 5; ckUsed = true; }
  // Belastbarkeit
  const bel = T.match(/belastbar\w*/); if (bel) { const pos = T.slice(0, bel.index).trim().split(' ').length; const n = findNumberNear(words, pos, 4, 10); if (n !== undefined) { ck.capacity = n; ckUsed = true; } }
  // Präsynkopen / Synkopen
  if (/(fast umgekippt|beinahe umgekippt|fast ohnmächtig|beinahe ohnmächtig|präsynkope|schwarz vor augen)/.test(T)) { const m = T.match(/(\d+|[a-zäöüß]+) ?(mal|präsynkopen)/); ck.presyncope = (m && toNum(m[1])) || 1; ckUsed = true; }
  else if (/(umgekippt|ohnmächtig geworden|ohnmacht|synkope|bewusstlos)/.test(T)) { ck.syncope = 1; ckUsed = true; if (/(lange|nicht wieder|immer noch|nicht richtig)/.test(T)) ck.syncopeSlowRecovery = true; }
  // Puls / SpO2
  const p = T.match(/puls (?:im |beim )?(liegen|sitzen|stehen)?\w* ?(?:bei |von |ist |war |auf )?(\d{2,3})/);
  if (p) { const v = Number(p[2]); if (p[1] === 'liegen') ck.hrLying = v; else if (p[1] === 'sitzen') ck.hrSitting = v; else if (p[1] === 'stehen') ck.hrStanding = v; else ck.hrRest = v; ckUsed = true; }
  const o = T.match(/(sättigung|spo2|sauerstoff\w*)[^0-9]{0,15}(\d{2,3})/); if (o) { ck.spo2 = Number(o[2]); ckUsed = true; }
  // Trinken / Essen
  const l = T.match(/(\d+(?:\.\d+)?|[a-zäöüß]+) liter/); if (l && /(getrunken|trinken)/.test(T)) { const n = toNum(l[1]); if (n !== undefined) { ck.fluidsL = n; ckUsed = true; } }
  else if (/wenig getrunken|kaum getrunken/.test(T)) { ck.fluidsL = 1; ckUsed = true; }
  if (/(wenig|kaum|nichts) gegessen/.test(T)) { ck.food = 'wenig'; ckUsed = true; }
  if (/elektrolyt\w*/.test(T)) { ck.electrolytes = !/(keine|nicht|vergessen)\s+\w*\s*elektrolyt|elektrolyt\w* vergessen/.test(T); ckUsed = true; }
  if (/(periode|meine tage|menstruation)/.test(T)) { ck.period = true; ckUsed = true; }
  // Trigger
  const TR: [string, RegExp][] = [['hitze', /(hitze|heiß draußen|so heiß|sehr warm|schwül)/], ['koffein', /(kaffee|koffein|cola|energy)/], ['stress', /(stress|gestritten|aufgeregt|angst|nervös)/], ['infekt', /(infekt|erkältet|erkältung|fieber|grippe|corona)/], ['schmerzen', /( schmerzen | tut weh)/], ['verdauung', /(verdauung|durchfall|verstopf\w*|blähung\w*)/], ['reiz', /(reizüberflutung|zu laut|zu viel los|überreizt|reizüberflutet)/], ['keinePausen', /(keine pause|ohne pause|keine pausen)/]];
  for (const [k, re] of TR) if (re.test(T)) { ck.triggers.push(k); ckUsed = true; }
  // Warnzeichen
  if (/(starke|heftige|massive) brustschmerz\w*|brustschmerz\w* (stark|heftig)/.test(T)) { ck.warnings.push('brustschmerz'); warnings.push('Starke Brustschmerzen'); ckUsed = true; }
  if (/(kriege|bekomme|krieg|habe|hab)? ?keine luft|schwere atemnot|starke atemnot/.test(T)) { ck.warnings.push('atemnot'); warnings.push('Schwere Atemnot'); ckUsed = true; }
  if (/(starke|heftige) blutung|blute stark/.test(T)) { ck.warnings.push('blutung'); warnings.push('Starke Blutung'); ckUsed = true; }
  if (ck.syncopeSlowRecovery) warnings.push('Ohnmacht ohne rasche Erholung');
  if (/(lähmung|kann nicht sprechen|sehstörung|gesicht hängt)/.test(T)) { ck.warnings.push('neuro'); warnings.push('Neurologische Ausfälle'); ckUsed = true; }
  // dokumentierte Warnzeichen: zugehörige Symptome mindestens 8
  if (ck.warnings.includes('brustschmerz')) ck.symptoms.brustenge = Math.max(8, ck.symptoms.brustenge ?? 0);
  if (ck.warnings.includes('atemnot')) ck.symptoms.atemnot = Math.max(8, ck.symptoms.atemnot ?? 0);
  const symL = Object.entries(ck.symptoms).map(([k, v]) => `${symLabel(k)} ${v}`);
  if (symL.length) lines.push('Symptome: ' + symL.join(', '));
  const extra = [ck.sleepHours !== undefined ? `Schlaf ${ck.sleepHours} h` : '', ck.sleepQuality !== undefined ? `Schlafqualität ${ck.sleepQuality}` : '', ck.capacity !== undefined ? `Belastbarkeit ${ck.capacity}` : '',
    ck.presyncope ? `${ck.presyncope} Präsynkope(n)` : '', ck.syncope ? 'Synkope' : '', ck.hrRest ? `Puls ${ck.hrRest}` : '', ck.hrLying ? `Puls liegend ${ck.hrLying}` : '', ck.hrSitting ? `Puls sitzend ${ck.hrSitting}` : '', ck.hrStanding ? `Puls stehend ${ck.hrStanding}` : '',
    ck.spo2 ? `SpO₂ ${ck.spo2} %` : '', ck.fluidsL !== undefined ? `${ck.fluidsL} l getrunken` : '', ck.food ? 'wenig gegessen' : '', ck.electrolytes !== undefined ? (ck.electrolytes ? 'Elektrolyte' : 'keine Elektrolyte') : '', ck.period ? 'Periode' : '', ...ck.triggers.map(trigLabel)].filter(Boolean);
  if (extra.length) lines.push('Außerdem: ' + extra.join(', '));
  // ---------- Crash ----------
  let crash: Crash | undefined;
  if (/\b(crash|crashe|gecrasht|zusammengebrochen|bin im crash|totaler absturz)\b/.test(T) && !/\b(kein crash|nicht gecrasht)\b/.test(T)) {
    const sev = Math.max(6, ...Object.values(ck.symptoms));
    crash = { id: uid(), start: now, severity: sev, onset: /plötzlich|auf einmal/.test(T) ? 'ploetzlich' : /schleichend|langsam/.test(T) ? 'schleichend' : 'unbekannt', symptoms: Object.entries(ck.symptoms).filter(([, v]) => v >= 5).map(([k]) => k), bedbound: /(bettlägerig|komme nicht aus dem bett|liege flach|nur im bett)/.test(T), triggers: [...ck.triggers], category: 'unklar', auto: false, status: 'bestaetigt', note: `Gesprochen: „${text.trim()}“` };
    lines.push(`Crash ab jetzt · Schwere ${sev}${crash.bedbound ? ' · bettlägerig' : ''}`);
  }
  return { activities, durStated, timeStated, checkin: ckUsed ? ck : undefined, crash, lines, warnings, understood: activities.length > 0 || ckUsed || !!crash };
}

export const VOICE_EXAMPLES = [
  'Hab gerade 20 Minuten warm geduscht, Schwindel 6',
  'Erschöpfung 7, Brain Fog stark, Kopfdruck 4',
  'Eine Stunde gezockt und danach hingelegt',
  'Schlecht geschlafen, 5 Stunden, Belastbarkeit 3',
  'Puls im Stehen 128, Sättigung 97',
  'Zwei Liter getrunken, Periode, Kopfschmerzen leicht',
  'Ich bin im Crash, komme nicht aus dem Bett',
];

// ---------------- Gesprächsmodus (Tagesrückblick) ----------------
export const isSkip = (t: string) => /(überspring|weiß nicht|weiss nicht|keine ahnung|egal|weiter|später|nächste)/i.test(t);
export const isEnd = (t: string) => /\b(fertig|das wars|das war's|das war es|stopp|stop|ende|schluss|reicht)\b/i.test(t);
export function yesNo(t: string): boolean | undefined {
  const x = ' ' + t.toLowerCase() + ' ';
  if (/ (nein|nö|nee|ne|nicht|keine|kein|gar nicht|nichts) /.test(x)) return false;
  if (/ (ja|jap|jo|jawohl|genau|stimmt|hab ich|habe ich|klar|schon|doch) /.test(x)) return true;
  return undefined;
}
export function numbersIn(t: string, max = 10): number[] {
  // „ein/eine/einen“ sind meist Artikel, keine Zahlen; Zahlen mit Einheit (Stunden, Liter …) zählen nicht als Skalenwert
  const w = norm(t).trim().split(' ').map(x => x.replace(/[^0-9a-zäöüß.]/g, ''));
  const out: number[] = [];
  w.forEach((x, i) => { if (/^(ein|eine|einen|einer|kein|keine)$/.test(x)) return; if (w[i + 1] && /^(minute|minuten|min|stunde|stunden|std|liter|l|uhr|mal)$/.test(w[i + 1])) return; const n = toNum(x); if (n !== undefined && n <= max) out.push(n); });
  return out;
}
export function durationIn(t: string) { return duration(norm(t)); }
export function litersIn(t: string): number | undefined {
  const T = norm(t);
  if (/(anderthalb|eineinhalb)/.test(T)) return 1.5;
  if (/(halben liter|halber liter)/.test(T)) return 0.5;
  if (/(wenig|kaum)/.test(T)) return 1;
  const m = T.match(/(\d+(?:\.\d+)?|[a-zäöüß]+)(?: komma (\d))? ?(liter|l)?\b/g);
  for (const w of T.trim().split(' ')) { const n = toNum(w); if (n !== undefined && n > 0 && n <= 6) return n; }
  return m ? undefined : undefined;
}
