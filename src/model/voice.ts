// Versteht frei gesprochene oder getippte Sätze (Deutsch) und macht daraus Einträge – komplett lokal, regelbasiert.
// Grundsatz: lieber etwas nicht eintragen als etwas Falsches. Verneinte und zukünftige Aussagen werden nicht als erledigt gewertet.
import type { ActivityEntry, ActivityType, CheckIn, Crash, Data, Position } from '../types';
import { symLabel, trigLabel } from '../catalog';
import { clamp, HOUR, uid } from '../util';

export interface ParseResult {
  activities: ActivityEntry[];
  durStated: boolean[];
  timeStated: boolean[];
  checkin?: CheckIn;
  crash?: Crash;
  lines: string[];
  warnings: string[];
  understood: boolean;
}

const NUMS: Record<string, number> = {
  null: 0, eins: 1, zwei: 2, drei: 3, vier: 4, fünf: 5, sechs: 6, sieben: 7, acht: 8, neun: 9, zehn: 10,
  elf: 11, zwölf: 12, dreizehn: 13, vierzehn: 14, fünfzehn: 15, zwanzig: 20, fünfundzwanzig: 25, dreißig: 30, vierzig: 40, fünfundvierzig: 45, fünfzig: 50, sechzig: 60, neunzig: 90, hundert: 100,
};
// Artikel zählen nur vor Zeiteinheiten als 1 („eine Stunde“), nie als Skalenwert
const ARTICLE = /^(ein|eine|einen|einer|ne|'ne)$/;
const NEG = /^(nicht|kein|keine|keinen|keiner|keinem|nie|ohne|weder|nichts)$/;

function toNum(w: string): number | undefined {
  if (/^\d+(\.\d+)?$/.test(w)) return Number(w);
  return w in NUMS ? NUMS[w] : undefined;
}
function norm(t: string) {
  let s = ' ' + t.toLowerCase().replace(/[„“"!?;:()]/g, ' ').replace(/(\d),(\d)/g, '$1.$2').replace(/\s+/g, ' ').trim() + ' ';
  // „zwei komma fünf“ → 2.5
  s = s.replace(/ (\S+) komma (\S+)(?= )/g, (m, a, b) => { const x = toNum(a), y = toNum(b); return x !== undefined && y !== undefined && y < 10 ? ` ${x + y / 10}` : m; });
  s = s.replace(/ (anderthalb|eineinhalb)(?= )/g, ' 1.5').replace(/ zweieinhalb(?= )/g, ' 2.5');
  return s;
}
const words = (s: string) => s.trim().split(' ').filter(Boolean);
/** Muster nur am Wortanfang (verhindert z. B. „essen“ in „vergessen“, „besuch“ in „Arztbesuch“) */
const W = (src: string) => new RegExp('(?<![a-zäöüß])(?:' + src + ')');

const INTENSITY: [RegExp, number][] = [[/(?<![a-zäöüß])(extrem|unerträglich|massiv)/, 9], [/(?<![a-zäöüß])(sehr stark|richtig stark|sehr|heftig|krass|total|mega|voll|richtig)(?![a-zäöüß])/, 8], [/(?<![a-zäöüß])(stark|ziemlich|deutlich)/, 7], [/(?<![a-zäöüß])(mittel|mäßig|einigermaßen)(?![a-zäöüß])/, 5], [/(?<![a-zäöüß])(leicht|bisschen|wenig|etwas|kaum)(?![a-zäöüß])/, 3]];

// ---------- Symptome ----------
const SYM: [string, RegExp][] = [
  ['erschoepfung', W('erschöpf\\w*|müde|müdigkeit|fatigue|platt|bin (total |völlig |echt |so )?(kaputt|fertig|durch)|k\\.? ?o\\.?(?![a-zäöüß])')],
  ['schwindel', W('schwindel\\w*|schwummrig|alles dreht sich')],
  ['herzrasen', W('herzrasen|herz rast|puls rast|tachy\\w*')],
  ['herzklopfen', W('herzklopfen|herzstolpern|herz klopft')],
  ['benommenheit', W('benommen\\w*')],
  ['brainfog', W('brain ?fog|nebel im kopf|benebelt|matschig im kopf|kopf ist matsch')],
  ['kopfdruck', W('kopfdruck|druck im kopf')],
  ['kopfschmerzen', W('kopfschmerz\\w*|kopfweh|migräne')],
  ['uebelkeit', W('übel\\w*|schlecht im magen')],
  ['bauchschmerzen', W('bauchschmerz\\w*|bauchweh|magenschmerz\\w*')],
  ['muskelschmerzen', W('muskelschmerz\\w*|gliederschmerz\\w*')],
  ['muskelschwaeche', W('muskelschwäche|schwache beine|beine sind schwach|wack(e)?lige beine')],
  ['zittrigkeit', W('zittrig\\w*|zitter\\w*')],
  ['atemnot', W('atemnot|luftnot|kurzatmig\\w*|keine luft|kaum luft|schlecht luft')],
  ['brustenge', W('brustenge|enge in der brust|druck auf der brust|brustschmerz\\w*|schmerzen in der brust')],
  ['kaelte', W('kälteintoleranz|friere|frier\\w*|mir ist kalt')],
  ['hitzeint', W('hitzeintoleranz|mir ist heiß|überhitzt')],
  ['kalteHaende', W('kalte hände|kalte füße|eisige hände|eisige füße')],
  ['schweiss', W('schweiß\\w*|schwitz\\w*')],
  ['konzentration', W('konzentration\\w*|kann mich nicht konzentrieren')],
  ['krankheitsgefuehl', W('krankheitsgefühl|fühle mich krank|grippig|elend')],
];

// ---------- Aktivitäten (spezifisch vor allgemein) ----------
const ACT: [string, RegExp][] = [
  ['duschen-haare', W('haare gewaschen|haare waschen|haarwäsche|dusch\\w* (mit|und) haar\\w*')],
  ['duschen-warm', W('dusch\\w*|geduscht')],
  ['zaehne-sitz', W('zähne\\w* im sitzen|im sitzen zähne')],
  ['zaehne-steh', W('zähne geputzt|zähneputzen|zähne putzen')],
  ['foehnen', W('föhn\\w*|geföhnt')],
  ['kochen', W('gekocht|kochen|koche|essen gemacht|essen zubereitet|essen zubereiten')],
  ['essen', W('gegessen|essen|frühstück\\w*|gefrühstückt|mittagessen|abendessen')],
  ['anziehen', W('angezogen|anziehen|umgezogen')],
  ['toilette', W('toilette|klo(?![a-zäöüß])')],
  ['gaming-ranked', W('ranked')],
  ['gaming-konz', W('konzentriert gezockt|konzentriert gespielt|competitive')],
  ['gaming-entspannt', W('gezockt|zocken|gaming|gespielt|playstation|ps5|switch')],
  ['handy-liegen', W('am handy|handy (geschaut|gespielt|benutzt|im bett)|gescrollt|social media|tiktok|instagram')],
  ['tv', W('fernseh\\w*|ferngesehen|fern gesehen|serie\\w*|film|netflix|tv(?![a-zäöüß])')],
  ['telefon', W('telefoniert|telefonat|angerufen|telefonieren|am telefon')],
  ['arzt', W('arzt\\w*|ärztin|praxis|kardiolog\\w*|neurolog\\w*|termin beim')],
  ['besuch', W('besuch(?![a-zäöüß])|freunde da|jemand da war')],
  ['aufraeumen', W('aufgeräumt|aufräumen|geputzt|putzen|haushalt|wäsche|gespült|abwasch|staubgesaugt')],
  ['einkaufen', W('eingekauft|einkaufen|einkauf(?![a-zäöüß])|supermarkt|rewe|edeka|aldi|lidl|penny|netto')],
  ['treppen', W('treppe\\w*|stockwerk\\w*')],
  ['stehen-lang', W('lange gestanden|längere zeit gestanden|gestanden|angestanden')],
  ['sitzen-lang', W('lange gesessen|aufrecht gesessen|am schreibtisch gesessen')],
  ['liegen', W('hingelegt|gelegen|ausgeruht|ruhepause|mittagsschlaf|nickerchen|gedöst|pause im bett')],
];

const FUTURE = /(?<![a-zäöüß])(gleich|nachher|will|wollte|werde|werd|möchte|muss|müsste|sollte|plane|vorhaben|übermorgen)(?![a-zäöüß])/;
const TOMORROW = /(?<!heute |am )(?<![a-zäöüß])morgen(?![a-zäöüß])/;
const PAST = /(?<![a-zäöüß])(hab|habe|hatte|war|bin|gerade|grad|vorhin|eben)(?![a-zäöüß])/;
const NEG_CHUNK = /(?<![a-zäöüß])(nicht|kein|keine|keinen|nie|weder|ausgefallen|abgesagt|verschoben)(?![a-zäöüß])/;

/** Ist das Wort an Position i verneint? (bis 3 Wörter davor, oder „… nicht“ danach im selben Teilsatz) */
function negatedAt(ws: string[], i: number, after = 4) {
  for (let j = Math.max(0, i - 3); j < i; j++) if (NEG.test(ws[j])) return !(ws[j] === 'nicht' && /^(so|mehr|ganz)$/.test(ws[j + 1] || ''));
  for (let j = i + 1; j <= Math.min(ws.length - 1, i + after); j++) {
    if (/^(und|aber|dann|sondern)$/.test(ws[j])) break;
    if (NEG.test(ws[j]) && !/^(so|mehr|ganz)$/.test(ws[j + 1] || '')) return true;
  }
  return false;
}
const wordIndex = (s: string, charIdx: number) => words(s.slice(0, charIdx)).length;

function durationOf(seg: string): number | undefined {
  if (/dreiviertel ?stunde/.test(seg)) return 45;
  if (/halbe (stunde|std)/.test(seg)) return 30;
  if (/viertel ?stunde/.test(seg)) return 15;
  const ws = words(seg);
  for (let i = 0; i < ws.length; i++) {
    const isH = /^(stunden|stunde|std|h)$/.test(ws[i]), isM = /^(minuten|minute|min)$/.test(ws[i]);
    if (!isH && !isM) continue;
    const prev = ws[i - 1] || ''; let n = toNum(prev);
    if (n === undefined && ARTICLE.test(prev)) n = 1;
    if (n === undefined) continue;
    return isH ? n * 60 : n;
  }
  const m = seg.match(/(\d+(?:\.\d+)?) ?h(?![a-zäöüß])/); if (m) return Number(m[1]) * 60;
  return undefined;
}

function timeOf(seg: string, now: number): number | undefined {
  const d = new Date(now);
  const at = (h: number, mi = 0) => { const t = new Date(d); t.setHours(h, mi, 0, 0); if (t.getTime() > now + HOUR) t.setDate(t.getDate() - 1); return t.getTime(); };
  const pm = (h: number) => (h < 8 && d.getHours() >= 12 ? h + 12 : h);
  const half = seg.match(/um halb (\S+)/); if (half) { const n = toNum(half[1]); if (n !== undefined && n >= 1 && n <= 12) return at(pm(n - 1), 30); }
  const m = seg.match(/um (\d{1,2})(?:[:.](\d{2}))?(?: uhr)?/) || seg.match(/(\d{1,2}) uhr/) || seg.match(/um (\S+) uhr/);
  if (m) { const h = toNum(m[1]); const mi = Number(m[2] || 0); if (h !== undefined && h <= 23) return at(h <= 12 ? pm(h) : h, mi); }
  if (/gestern abend/.test(seg)) { const t = new Date(d); t.setDate(t.getDate() - 1); t.setHours(20, 0, 0, 0); return t.getTime(); }
  const cap = (h: number, mi = 0) => { const t = new Date(d); t.setHours(h, mi, 0, 0); return Math.min(t.getTime(), now); };
  if (/(heute früh|heute morgen|morgens|am morgen|nach dem aufstehen)/.test(seg)) return cap(9);
  if (/(vormittags|am vormittag|heute vormittag)/.test(seg)) return cap(10, 30);
  if (/(heute nachmittag|nachmittags|am nachmittag)/.test(seg)) return cap(15);
  if (/(heute mittag|(?<![a-zäöüß])mittags|am mittag|zum mittag)/.test(seg)) return cap(12, 30);
  if (/(heute abend|abends|am abend)/.test(seg)) return cap(19);
  return undefined;
}

export function parseSpeech(text: string, data: Data, now = Date.now()): ParseResult {
  const T = norm(text);
  const lines: string[] = []; const warnings: string[] = [];
  const typeMap = new Map(data.types.map(t => [t.id, t]));
  const WS = words(T);
  // ---------- Aktivitäten ----------
  // Abschnitte (Satzzeichen, „aber“, „sondern“) teilen sich eine Verneinung; Teilsätze (und, dann …) haben eigene Zeitangaben
  const chunks = T.split(/[.,]| aber | sondern | doch /).map(s => ' ' + s.trim() + ' ').filter(s => s.trim());
  const activities: ActivityEntry[] = []; const durStated: boolean[] = []; const timeStated: boolean[] = [];
  const seen = new Set<string>();
  for (const chunk of chunks) {
    if (NEG_CHUNK.test(chunk) && !/nicht (so|mehr|ganz)/.test(chunk)) continue; // „heute nicht geduscht“, „weder … noch …“
    const clauses = chunk.split(/ und dann | dann | danach | außerdem | und | später | anschließend /).map(s => ' ' + s.trim() + ' ').filter(s => s.trim());
    for (const cl of clauses) {
      if ((FUTURE.test(cl) || TOMORROW.test(cl)) && !PAST.test(cl)) continue;
      const found: { id: string; idx: number }[] = []; const taken: [number, number][] = [];
      for (const t of data.types.filter(t => t.custom && t.name.length > 2)) { const i = cl.indexOf(t.name.toLowerCase()); if (i >= 0) { found.push({ id: t.id, idx: i }); taken.push([i, i + t.name.length]); } }
      for (const [id, re] of ACT) {
        if (!typeMap.has(id)) continue;
        const m = re.exec(cl); if (!m || m.index === undefined) continue;
        const a = m.index, b = a + m[0].length;
        if (taken.some(([x, y]) => a < y && b > x)) continue;
        if (found.some(f => f.id.startsWith('duschen') && id.startsWith('duschen'))) continue;
        found.push({ id, idx: a }); taken.push([a, b]);
      }
      found.sort((x, y) => x.idx - y.idx);
      // Dauer: bei mehreren Aktivitäten im Teilsatz gehört sie zur nächstgelegenen (bevorzugt der folgenden: „20 Minuten hingelegt“)
      const durAll = durationOf(cl);
      const dm = /(\S+ (stunden|stunde|std|minuten|minute|min)(?![a-zäöüß])|(dreiviertel|halbe|viertel) ?stunde)/.exec(cl);
      let durOwner = found.length === 1 ? 0 : -1;
      if (found.length > 1 && durAll !== undefined && dm) {
        let best = Infinity; found.forEach((f, i) => { const d = f.idx >= dm.index ? f.idx - dm.index : (dm.index - f.idx) * 1.5; if (d < best) { best = d; durOwner = i; } });
      }
      const at = timeOf(cl, now) ?? timeOf(chunk, now);
      found.forEach((f, fi) => {
        const durSaid = fi === durOwner ? durAll : undefined;
        const t = typeMap.get(f.id) as ActivityType;
        let position: Position = t.position;
        if (/im sitzen|sitzend|hingesetzt/.test(cl)) position = 'sitzend'; else if (/im stehen|stehend/.test(cl)) position = 'stehend'; else if (/im liegen|liegend|im bett/.test(cl)) position = 'liegend';
        const dur = durSaid ?? t.defaultMin;
        const start = at ?? now - dur * 60000;
        const key = f.id + '|' + Math.round(start / 600000);
        if (seen.has(key)) return; seen.add(key);
        const e: ActivityEntry = { id: uid(), typeId: f.id, name: t.name, start, durationMin: dur, position, note: `Gesprochen: „${text.trim()}“` };
        const temp = cl.match(/(\d{2}) ?grad/); if (temp) e.tempC = Number(temp[1]);
        if (found.length === 1) { const heavy = /(sehr|total|mega|richtig) anstrengend/.test(cl) ? 9 : /anstrengend/.test(cl) ? 7 : /(locker|entspannt|easy)/.test(cl) && f.id !== 'gaming-entspannt' ? 3 : undefined; if (heavy !== undefined) e.energyCost = heavy; }
        activities.push(e); durStated.push(durSaid !== undefined); timeStated.push(at !== undefined);
        lines.push(`Aktivität: ${t.name} · ${dur} min · ${position}${at ? ` · ${new Date(start).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}` : ''}`);
      });
    }
  }
  // ---------- Check-in ----------
  const ck: CheckIn = { id: uid(), ts: now, kind: new Date(now).getHours() < 13 ? 'morgen' : 'abend', symptoms: {}, triggers: [], warnings: [], note: `Gesprochen: „${text.trim()}“` };
  let ckUsed = false;
  const hits: { key: string; pos: number; len: number }[] = [];
  for (const [key, re] of SYM) { const m = re.exec(T); if (m && m.index !== undefined) hits.push({ key, pos: wordIndex(T, m.index), len: words(m[0]).length }); }
  hits.sort((a, b) => a.pos - b.pos);
  const consumed = new Set<number>();
  const score = (j: number) => { const w = WS[j]; if (!w || ARTICLE.test(w)) return undefined; const n = toNum(w); if (n === undefined || n > 10) return undefined; if (WS[j + 1] && /^(minute|minuten|min|stunde|stunden|std|uhr|liter|l|prozent|mal|grad)$/.test(WS[j + 1])) return undefined; return n; };
  const vals = new Map<string, number>();
  hits.forEach((h, i) => { const next = hits[i + 1]?.pos ?? WS.length; for (let j = h.pos + h.len; j < Math.min(next, h.pos + h.len + 4); j++) { if (/^(und|aber)$/.test(WS[j])) break; const n = score(j); if (n !== undefined && !consumed.has(j)) { consumed.add(j); vals.set(h.key, n); break; } } });
  hits.forEach((h, i) => { if (vals.has(h.key)) return; const prev = i > 0 ? hits[i - 1].pos + hits[i - 1].len - 1 : -1; for (let j = h.pos - 1; j > Math.max(prev, h.pos - 4); j--) { const n = score(j); if (n !== undefined && !consumed.has(j)) { consumed.add(j); vals.set(h.key, n); break; } } });
  for (const h of hits) {
    let v = vals.get(h.key);
    const isLuft = h.key === 'atemnot' && /^(keine|kaum)$/.test(WS[h.pos]);
    if (v === undefined) {
      if (!isLuft && negatedAt(WS, h.pos, h.len + 3)) v = 0;
      else {
        const win = WS.slice(Math.max(0, h.pos - 2), h.pos + h.len + 2).join(' ');
        if (/nicht (mehr |ganz )?so/.test(win)) v = 3;
        else for (const [r, n] of INTENSITY) if (r.test(win)) { v = n; break; }
        if (isLuft && WS[h.pos] === 'keine') v = Math.max(v ?? 0, 8);
        if (v === undefined) v = 5;
      }
    }
    ck.symptoms[h.key] = clamp(Math.round(v), 0, 10); ckUsed = true;
  }
  // Schlaf
  const sl = T.match(/ (\S+) stunden geschlafen/) || T.match(/geschlafen[^.]{0,20}? (\S+) stunden/);
  if (sl) { const n = toNum(sl[1]); if (n !== undefined && n <= 16) { ck.sleepHours = n; ckUsed = true; } }
  const sq = T.match(/(nicht (so )?gut|schlecht|kaum|wenig|unruhig|okay|ok|mittel|geht so|gut|super|toll|durch) ?geschlafen/);
  if (sq) { ck.sleepQuality = /nicht|schlecht|kaum|wenig|unruhig/.test(sq[1]) ? 2 : /okay|ok|mittel|geht so/.test(sq[1]) ? 5 : 8; ckUsed = true; }
  // Belastbarkeit
  const bel = /belastbar\w*/.exec(T); if (bel) { const p = wordIndex(T, bel.index); for (let j = p; j < p + 5; j++) { const n = score(j); if (n !== undefined) { ck.capacity = n; ckUsed = true; break; } } }
  // Präsynkopen / Synkopen (mit Verneinung)
  const pre = W('fast umgekippt|beinahe umgekippt|fast ohnmächtig|beinahe ohnmächtig|präsynkope\\w*|schwarz vor augen').exec(T);
  if (pre && pre.index !== undefined) { const p = wordIndex(T, pre.index); if (negatedAt(WS, p, 5)) ck.presyncope = 0; else { const m = T.match(/ (\S+) ?mal /); ck.presyncope = (m && toNum(m[1])) || 1; } ckUsed = true; }
  const syn = W('umgekippt|ohnmächtig|ohnmacht|synkope\\w*|bewusstlos').exec(T);
  if (syn && syn.index !== undefined && !(pre && Math.abs((pre.index ?? 0) - syn.index) < 15)) {
    const p = wordIndex(T, syn.index);
    if (negatedAt(WS, p, 7)) ck.syncope = 0; else { ck.syncope = 1; if (/(lange|nicht wieder|immer noch|nicht richtig) (zu mir|wach|erholt)|lange bewusstlos/.test(T)) ck.syncopeSlowRecovery = true; }
    ckUsed = true;
  }
  // Puls / SpO2
  const p = T.match(/puls (?:im |beim |bei )?(liegen|sitzen|stehen|aufstehen)?\S* ?(?:bei |von |ist |war |auf |so )?(\d{2,3})/);
  if (p) { const v = Number(p[2]); if (p[1] === 'liegen') ck.hrLying = v; else if (p[1] === 'sitzen') ck.hrSitting = v; else if (p[1] === 'stehen' || p[1] === 'aufstehen') ck.hrStanding = v; else ck.hrRest = v; ckUsed = true; }
  const o = T.match(/(sättigung|spo2|sauerstoff\S*)[^0-9]{0,15}(\d{2,3})/); if (o) { ck.spo2 = Number(o[2]); ckUsed = true; }
  // Trinken / Essen
  const l = T.match(/ (\S+) (liter|l) /);
  if (l && /(getrunken|trinken|wasser)/.test(T)) { const n = toNum(l[1]); if (n !== undefined && n <= 6) { ck.fluidsL = n; ckUsed = true; } }
  else if (/(wenig|kaum|nicht viel) getrunken/.test(T)) { ck.fluidsL = 1; ckUsed = true; }
  if (/((wenig|kaum|nichts|nicht viel|nicht genug) gegessen|nichts essen können)/.test(T)) { ck.food = 'wenig'; ckUsed = true; }
  else if (/(genug|ausreichend|normal) gegessen/.test(T)) { ck.food = 'ausreichend'; ckUsed = true; }
  const el = /elektrolyt\w*/.exec(T);
  if (el) { const p2 = wordIndex(T, el.index); ck.electrolytes = !(negatedAt(WS, p2, 4) || /vergessen|ausgelassen/.test(T)); ckUsed = true; }
  const per = W('periode|meine tage|menstruation').exec(T);
  if (per && per.index !== undefined) { ck.period = !negatedAt(WS, wordIndex(T, per.index), 3); ckUsed = true; }
  // Trigger (nur unverneint)
  const TR: [string, string][] = [['hitze', 'hitze|heiß draußen|so heiß|sehr warm|schwül'], ['koffein', 'kaffee|koffein|cola|energy'], ['stress', 'stress|gestritten|aufgeregt|angst|nervös'], ['infekt', 'infekt|erkältet|erkältung|fieber|grippe|corona'], ['schmerzen', 'schmerzen|tut weh'], ['verdauung', 'verdauung|durchfall|verstopf\\w*|blähung\\w*'], ['reiz', 'reizüberflutung|zu laut|zu viel los|überreizt|reizüberflutet'], ['keinePausen', 'keine pause|ohne pause|keine pausen']];
  for (const [k, src] of TR) {
    const m = W(src).exec(T); if (!m || m.index === undefined) continue;
    if (k !== 'keinePausen' && negatedAt(WS, wordIndex(T, m.index), 2)) continue;
    if (k === 'schmerzen' && / in der brust/.test(T.slice(m.index, m.index + 25))) continue;
    ck.triggers.push(k); ckUsed = true;
  }
  // Warnzeichen (nur unverneint)
  const warn = (src: string, key: string, label: string) => {
    const m = W(src).exec(T); if (!m || m.index === undefined) return;
    const pos = wordIndex(T, m.index);
    if (WS.slice(Math.max(0, pos - 3), pos).some(w => NEG.test(w)) && !/^(keine|kaum)$/.test(WS[pos])) return;
    ck.warnings.push(key); warnings.push(label); ckUsed = true;
  };
  warn('(starke|heftige|massive|schlimme|sehr starke) (brustschmerz\\w*|schmerzen in der brust)|brustschmerz\\w* (sind )?(sehr )?(stark|heftig|schlimm)|schmerzen in der brust (sind )?(sehr )?(stark|heftig)', 'brustschmerz', 'Starke Brustschmerzen');
  warn('((kriege|bekomme|krieg|habe|hab) )?(keine|kaum) luft|schwere atemnot|starke atemnot', 'atemnot', 'Schwere Atemnot');
  warn('(starke|heftige) blutung|blute stark', 'blutung', 'Starke Blutung');
  warn('lähmung|kann nicht (mehr )?sprechen|sehstörung|gesicht hängt', 'neuro', 'Neurologische Ausfälle');
  // Brustschmerz zusammen mit Atemnot gilt immer als Warnzeichen
  if (!ck.warnings.includes('brustschmerz') && !ck.warnings.includes('atemnot') && (ck.symptoms.brustenge ?? 0) >= 5 && (ck.symptoms.atemnot ?? 0) >= 5) { ck.warnings.push('brustschmerz'); warnings.push('Brustschmerzen zusammen mit Atemnot'); }
  if (ck.syncopeSlowRecovery) { ck.warnings.push('ohnmacht'); warnings.push('Ohnmacht ohne rasche Erholung'); }
  if (ck.warnings.includes('brustschmerz')) ck.symptoms.brustenge = Math.max(8, ck.symptoms.brustenge ?? 0);
  if (ck.warnings.includes('atemnot')) ck.symptoms.atemnot = Math.max(8, ck.symptoms.atemnot ?? 0);
  const symL = Object.entries(ck.symptoms).map(([k, v]) => `${symLabel(k)} ${v}`);
  if (symL.length) lines.push('Symptome: ' + symL.join(', '));
  const extra = [ck.sleepHours !== undefined ? `Schlaf ${ck.sleepHours} h` : '', ck.sleepQuality !== undefined ? `Schlafqualität ${ck.sleepQuality}` : '', ck.capacity !== undefined ? `Belastbarkeit ${ck.capacity}` : '',
    ck.presyncope !== undefined ? `Präsynkopen ${ck.presyncope}` : '', ck.syncope !== undefined ? `Synkopen ${ck.syncope}` : '', ck.hrRest ? `Puls ${ck.hrRest}` : '', ck.hrLying ? `Puls liegend ${ck.hrLying}` : '', ck.hrSitting ? `Puls sitzend ${ck.hrSitting}` : '', ck.hrStanding ? `Puls stehend ${ck.hrStanding}` : '',
    ck.spo2 ? `SpO₂ ${ck.spo2} %` : '', ck.fluidsL !== undefined ? `${ck.fluidsL} l getrunken` : '', ck.food ? `gegessen: ${ck.food}` : '', ck.electrolytes !== undefined ? (ck.electrolytes ? 'Elektrolyte' : 'keine Elektrolyte') : '', ck.period !== undefined ? (ck.period ? 'Periode' : 'keine Periode') : '', ...ck.triggers.map(trigLabel)].filter(Boolean);
  if (extra.length) lines.push('Außerdem: ' + extra.join(', '));
  // ---------- Crash (nur unverneint, nicht in der Zukunft) ----------
  let crash: Crash | undefined;
  const cm = W('crash\\w*|gecrasht|zusammengebrochen|totaler absturz').exec(T);
  if (cm && cm.index !== undefined && !negatedAt(WS, wordIndex(T, cm.index), 3) && !FUTURE.test(T.slice(Math.max(0, cm.index - 25), cm.index)) && !/angst vor (einem )?crash/.test(T)) {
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
const FILL = /^(äh|ähm|ehm|also|bitte|ok|okay|danke|jetzt|mal)$/;
const core = (t: string) => words(norm(t)).filter(w => !FILL.test(w)).join(' ');
/** Nur kurze, eindeutige Antworten zählen als „überspringen“/„fertig“ – nicht Sätze wie „ich bin total fertig“. */
export const isSkip = (t: string) => /^(überspringen|überspring|skip|weiß (ich )?nicht|weiss (ich )?nicht|keine ahnung|egal|weiter|nächste( frage)?|später)$/.test(core(t));
export const isEnd = (t: string) => /^(fertig|das wars|das war's|das war es|das war alles|stopp|stop|ende|schluss|das reicht|reicht)$/.test(core(t));
export function yesNo(t: string): boolean | undefined {
  const x = ' ' + core(t) + ' ';
  if (/^ (ja|jo|jap|genau|stimmt) /.test(x)) return true;
  if (/ (nein|nö|nee|ne|nicht|keine|kein|gar nicht|nichts|vergessen|leider nicht) /.test(x)) return false;
  if (/ (ja|jap|jo|jawohl|genau|stimmt|hab ich|habe ich|klar|schon|doch) /.test(x)) return true;
  return undefined;
}
export function numbersIn(t: string, max = 10): number[] {
  const w = words(norm(t)).map(x => x.replace(/[^0-9a-zäöüß.]/g, ''));
  const out: number[] = [];
  w.forEach((x, i) => { if (ARTICLE.test(x)) return; if (w[i + 1] && /^(minute|minuten|min|stunde|stunden|std|liter|l|uhr|mal)$/.test(w[i + 1])) return; const n = toNum(x); if (n !== undefined && n <= max) out.push(n); });
  return out;
}
export function durationIn(t: string) { return durationOf(norm(t)); }
export function litersIn(t: string): number | undefined {
  const T = norm(t);
  if (/(halben liter|halber liter)/.test(T)) return 0.5;
  if (/(ein|einen) liter/.test(T) && !/\d/.test(T)) return 1;
  if (/(wenig|kaum|nicht viel)/.test(T)) return 1;
  for (const w of words(T)) { const n = toNum(w); if (n !== undefined && n > 0 && n <= 6) return n; }
  return undefined;
}
