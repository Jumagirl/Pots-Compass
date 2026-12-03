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
  ['atemnot', W('atemnot|luftnot|kurzatmig\\w*|keine luft(?![a-zäöüß])|kaum luft(?![a-zäöüß])|schlecht luft(?![a-zäöüß])')],
  ['brustenge', W('brustenge|enge in der brust|druck auf der brust|brustschmerz\\w*|schmerzen in der brust')],
  ['kaelte', W('kälteintoleranz|friere|frier\\w*|mir ist kalt')],
  ['hitzeint', W('hitzeintoleranz|mir ist heiß|überhitzt')],
  ['kalteHaende', W('kalte hände|kalte füße|eisige hände|eisige füße')],
  ['schweiss', W('schweiß\\w*|schwitz\\w*')],
  ['konzentration', W('konzentration\\w*|kann mich nicht konzentrieren')],
  ['krankheitsgefuehl', W('krankheitsgefühl|fühle mich krank|grippig|elend')],
];

// ---------- Aktivitäten (spezifisch vor allgemein) ----------
const FOOD_IDS = new Set(['fastfood', 'mahlzeit-gross', 'mahlzeit-klein', 'snack-salzig', 'snack-suess']);
const FOOD_ANY = new Set([...FOOD_IDS, 'kaffee', 'energy', 'alkohol', 'elektrolyte', 'wasser']);
const FOOD_NOT_CONSUMED = /(?<![a-zäöüß])(gebacken|backen|gemacht|gekocht|kochen|koche|zubereitet|gekauft|eingekauft|bestellt für|mitgebracht|verschenkt|gerochen|gesehen)(?![a-zäöüß])/;
const CONSUMED = /(?<![a-zäöüß])(gegessen|esse|essen|gefuttert|getrunken|trinke|trank|genascht|probiert)(?![a-zäöüß])/;
const SMALL_FOOD = 'müsli|joghurt|obst|suppe|salat|brot|brötchen|toast|banane|apfel|cracker';
const ACT: [string, RegExp][] = [
  // Essen & Trinken (vor dem allgemeinen „Essen“)
  ['fastfood', W('mc ?donald\\w*|mäcces|mäckes|burger\\w*|pommes|pizza\\w*|döner\\w*|dürüm|fast ?food|currywurst|nuggets|kfc|lieferando')],
  ['mahlzeit-gross', W('(große|großes|grosse|grosses|riesige|riesiges|riesen|schwere|schweres|fettige|fettiges|üppige|üppiges) (portion|mahlzeit|essen|teller|mittagessen|abendessen|frühstück)|viel gegessen|zu viel gegessen|überfressen|vollgefressen|pappsatt|lasagne|schnitzel|raclette|buffet|schweinebraten')],
  ['mahlzeit-klein', W(`kleine (portion|mahlzeit)|kleinigkeit gegessen|(${SMALL_FOOD}) (\\S+ )?gegessen|gegessen (\\S+ ){0,2}(${SMALL_FOOD})(?![a-zäöüß])`)],
  ['snack-salzig', W('chips|brezel\\w*|salzstange\\w*|salzig\\w*|erdnüsse|nüsse|oliven|salzgurke\\w*|gewürzgurke\\w*|salzcracker')],
  ['snack-suess', W('schoki|schokolade\\w*|süßigkeit\\w*|süßes|kuchen|kekse|keks|gummibärchen|donut\\w*|eis gegessen|ein eis|nutella')],
  ['energy', W('energy( ?drinks?)?|red ?bull|monster energy')],
  ['kaffee', W('kaffee|cappuccino|latte|espresso|cola(?![a-zäöüß])|coke|mate|schwarztee|grüntee')],
  ['alkohol', W('bier|wein(?![a-zäöüß])|weinchen|sekt|alkohol\\w*|cocktail\\w*|schnaps|aperol|radler|glühwein')],
  ['elektrolyte', W('elektrolyt\\w*|iso ?drink\\w*|isotonisch\\w*|salztablette\\w*|rehydrat\\w*')],
  ['wasser', W('leitungswasser|mineralwasser|wasser|(?<![a-zäöüß])tee(?![a-zäöüß])|sprudel|schorle')],
  ['duschen-haare', W('haare gewaschen|haare waschen|haarwäsche|dusch\\w* (mit|und) haar\\w*')],
  ['duschen-warm', W('dusch\\w*|geduscht')],
  ['zaehne-sitz', W('zähne( \\S+)? im sitzen|im sitzen zähne')],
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
// Wunsch/Möglichkeit: nie als erledigt werten, auch wenn „hab/war“ im Satz steht
const IRREAL = /(?<![a-zäöüß])(hätte|hätt|wäre|würde|könnte)(?![a-zäöüß])/;
// „vielleicht/eventuell“: nur dann Absicht, wenn keine Vergangenheit im Teilsatz steht („ich hab vielleicht 20 Minuten geduscht“ zählt)
const MAYBE = /(?<![a-zäöüß])(vielleicht|eventuell|evtl)(?![a-zäöüß])/;
const ME = /(?<![a-zäöüß])(ich|hab|habe|bin|mich|mir)(?![a-zäöüß])/;
const TODAY = /(?<![a-zäöüß])(heute|jetzt|gerade|grad|eben|vorhin)(?![a-zäöüß])/;
// Tätigkeiten anderer Personen („meine Mutter hat gekocht“, „gekocht hat mein Freund“, „sie ist umgekippt“)
const PEOPLE = '(mutter|mama|vater|papa|freundin|freund|schwester|bruder|oma|opa|partner|partnerin|mann|frau|kollegin|kollege|nachbarin|nachbar|tochter|sohn|katze|hund|betreuerin|betreuer)';
const OTHER = new RegExp(`(?<![a-zäöüß])(mein|meine|meiner|unser|unsere|die|der) ${PEOPLE} (\\S+ )?(hat|ist|war|hatte|hatten|sind|wurde)(?![a-zäöüß])|(?<![a-zäöüß])(hat|ist|war|hatte) (mein|meine|unser|unsere) ${PEOPLE}|(^| )(sie|er|die|der|jemand|die anderen) (hat|ist|war|hatte)(?![a-zäöüß])`);
const PASTDAY = /(?<![a-zäöüß])(vorgestern|gestern)(?![a-zäöüß])/;
const LONGAGO = /(?<![a-zäöüß])((letzte|letzten|vorige|vorigen|vergangene|vergangenen) (woche|wochen|monat|tage)|vor (\S+) (tagen|wochen|monaten)|neulich|letztens)(?![a-zäöüß])/;
const TOMORROW = /(?<!heute |am |gestern |vorgestern )(?<![a-zäöüß])morgen(?![a-zäöüß])/;
const PAST = /(?<![a-zäöüß])(hab|habe|hatte|war|bin|gerade|grad|vorhin|eben)(?![a-zäöüß])/;
const NEG_CHUNK = /(?<![a-zäöüß])(nicht|kein|keine|keinen|nie|weder|ausgefallen|abgesagt|verschoben|ausgelassen|ausfallen|verzichtet|geschwänzt|vergessen)(?![a-zäöüß])/;
const DRINK_VERB = /(?<![a-zäöüß])(getrunken|trinke|trink|trinken|trank|glas|gläser|flasche|flaschen|tasse|tassen|becher|dose|dosen|liter|l)(?![a-zäöüß])/;
const DRINK_DEFAULT: Record<string, number> = { wasser: 0.25, elektrolyte: 0.5, kaffee: 0.25, energy: 0.25, alkohol: 0.33 };
/** Menge vor einem Getränk: „zwei Kaffee“, „eine Flasche Wasser“, „drei Gläser“, „1.5 liter wasser“ */
function drinkAmount(cl: string, idx: number, id: string): { count: number; liters: number } {
  const before = words(cl.slice(0, idx)).slice(-3);
  let count = 1; let unit: number | undefined;
  for (let i = 0; i < before.length; i++) {
    const w = before[i]; const n = toNum(w) ?? (ARTICLE.test(w) ? 1 : undefined);
    if (n !== undefined && n > 0 && n <= 12) count = n;
    if (/^(glas|gläser|tasse|tassen|becher)$/.test(w)) unit = 0.25;
    else if (/^(flasche|flaschen)$/.test(w)) unit = 0.5;
    else if (/^(dose|dosen)$/.test(w)) unit = 0.33;
    else if (/^(liter|l)$/.test(w)) unit = 1;
  }
  // „Wasser, zwei Liter“ – Literangabe direkt danach
  const after = words(cl.slice(idx)).slice(1, 4);
  for (let i = 0; i < after.length - 1; i++) { const n = toNum(after[i]) ?? (ARTICLE.test(after[i]) ? 1 : undefined); if (n !== undefined && n > 0 && n <= 6 && /^(liter|l)$/.test(after[i + 1])) return { count: 1, liters: n }; }
  const liters = Math.round(count * (unit ?? DRINK_DEFAULT[id] ?? 0.25) * 100) / 100;
  return { count: unit === 1 ? 1 : count, liters };
}

/** Ist das Wort an Position i verneint? (bis 3 Wörter davor, oder „… nicht“ danach im selben Teilsatz) */
const STOP = /^(nur|aber|und|sondern|dafür|doch|dann|jedoch)$/;
function negatedAt(ws: string[], i: number, after = 4, blocked?: Set<number>) {
  for (let j = i - 1; j >= Math.max(0, i - 3); j--) { if (STOP.test(ws[j]) || blocked?.has(j)) break; if (NEG.test(ws[j])) return !(ws[j] === 'nicht' && /^(so|mehr|ganz)$/.test(ws[j + 1] || '')); }
  for (let j = i + 1; j <= Math.min(ws.length - 1, i + after); j++) {
    if (/^(und|aber|dann|sondern)$/.test(ws[j])) break;
    if (NEG.test(ws[j]) && !/^(so|mehr|ganz)$/.test(ws[j + 1] || '')) return true;
  }
  return false;
}
const wordIndex = (s: string, charIdx: number) => words(s.slice(0, charIdx)).length;
/** „gestern “, „vorgestern “ oder Datum – heute bleibt leer */
export function dayWord(t: number, now: number) {
  const a = new Date(t); a.setHours(0, 0, 0, 0); const b = new Date(now); b.setHours(0, 0, 0, 0);
  const diff = Math.round((b.getTime() - a.getTime()) / 864e5);
  return diff === 0 ? '' : diff === 1 ? 'gestern ' : diff === 2 ? 'vorgestern ' : `${a.getDate()}.${a.getMonth() + 1}. `;
}

function durationOf(seg: string): number | undefined {
  if (/dreiviertel ?stunde/.test(seg)) return 45;
  if (/halbe (stunde|std)/.test(seg)) return 30;
  if (/viertel ?stunde/.test(seg)) return 15;
  const ws = words(seg);
  for (let i = 0; i < ws.length; i++) {
    const isH = /^(stunden|stunde|std|h)$/.test(ws[i]), isM = /^(minuten|minute|min)$/.test(ws[i]);
    if (!isH && !isM) continue;
    if (ws[i - 2] === 'vor' || ws[i - 1] === 'vor') continue; // „vor zwei Stunden“ ist ein Zeitpunkt
    const prev = ws[i - 1] || ''; let n = toNum(prev);
    if (n === undefined && ARTICLE.test(prev)) n = 1;
    if (n === undefined) continue;
    return isH ? n * 60 : n;
  }
  const m = seg.match(/(?<!vor )(\d+(?:\.\d+)?) ?h(?![a-zäöüß])/); if (m) return Number(m[1]) * 60;
  return undefined;
}

function timeOf(seg: string, now: number, shift = 0): number | undefined {
  const d = new Date(now); if (shift) d.setDate(d.getDate() + shift);
  const ref = shift ? d.getTime() + 24 * HOUR : now;
  const at = (h: number, mi = 0) => { const t = new Date(d); t.setHours(h, mi, 0, 0); if (!shift && t.getTime() > now + HOUR) t.setDate(t.getDate() - 1); return t.getTime(); };
  const pm = (h: number) => (h < 8 && d.getHours() >= 12 ? h + 12 : h);
  const ago = seg.match(/vor (\S+) (stunden|stunde|minuten|minute)(?![a-zäöüß])/);
  if (ago && !shift) { let n = toNum(ago[1]); if (n === undefined && ARTICLE.test(ago[1])) n = 1; if (n === undefined && /^(halben|halbe)$/.test(ago[1])) n = 0.5; if (n !== undefined) return now - n * (/stunde/.test(ago[2]) ? HOUR : 60000); }
  const half = seg.match(/um halb (\S+)/); if (half) { const n = toNum(half[1]); if (n !== undefined && n >= 1 && n <= 12) return at(pm(n - 1), 30); }
  const m = seg.match(/um (\d{1,2})(?:[:.](\d{2}))?(?: uhr)?/) || seg.match(/(\d{1,2}) uhr/) || seg.match(/um (\S+) uhr/);
  if (m) { const h = toNum(m[1]); const mi = Number(m[2] || 0); if (h !== undefined && h <= 23) return at(h <= 12 ? pm(h) : h, mi); }
  if (!shift && /gestern abend/.test(seg)) { const t = new Date(d); t.setDate(t.getDate() - 1); t.setHours(20, 0, 0, 0); return t.getTime(); }
  const cap = (h: number, mi = 0) => { const t = new Date(d); t.setHours(h, mi, 0, 0); return Math.min(t.getTime(), ref); };
  if (/(heute früh|heute morgen|morgens|am morgen|nach dem aufstehen|gestern (früh|morgen)|vorgestern (früh|morgen))/.test(seg)) return cap(9);
  if (/(vormittags|am vormittag|heute vormittag)/.test(seg)) return cap(10, 30);
  if (/nachmittags?(?![a-zäöüß])/.test(seg)) return cap(15);
  if (/(?<![a-zäöüß])mittags?(?![a-zäöüß])/.test(seg)) return cap(12, 30);
  if (/(?<![a-zäöüß])abends?(?![a-zäöüß])/.test(seg)) return cap(19);
  return undefined;
}

export function parseSpeech(text: string, data: Data, now = Date.now()): ParseResult {
  const T = norm(text);
  const lines: string[] = []; const warnings: string[] = [];
  const typeMap = new Map(data.types.map(t => [t.id, t]));
  const WS = words(T);
  // ---------- Aktivitäten ----------
  // Abschnitte (Satzzeichen, „aber“, „sondern“) teilen sich eine Verneinung; Teilsätze (und, dann …) haben eigene Zeitangaben
  const chunks = T.split(/,|(?<!\d)\.|\.(?!\d)| aber | sondern | doch | deshalb | daher | darum | weil | deswegen | sodass | also | nur /).map(s => ' ' + s.trim() + ' ').filter(s => s.trim());
  const activities: ActivityEntry[] = []; const durStated: boolean[] = []; const timeStated: boolean[] = [];
  const seen = new Set<string>();
  // Kontext läuft über den ganzen Text: „gestern …“ gilt, bis „heute/jetzt“ kommt; „meine Mutter hat …“ gilt, bis wieder „ich …“ kommt
  let dayCtx: number | 'skip' = 0; let subjOther = false;
  for (const chunk of chunks) {
    if (NEG_CHUNK.test(chunk) && !/nicht (so|mehr|ganz)/.test(chunk)) continue; // „heute nicht geduscht“, „weder … noch …“
    if (IRREAL.test(chunk)) continue; // Wunsch/Möglichkeit
    if (MAYBE.test(chunk) && !PAST.test(chunk)) continue; // „vielleicht gehe ich später noch einkaufen“
    let cursor = 0; let futureCarry = false; let chunkFood = false;
    const clauses = chunk.split(/ und dann | dann | danach | außerdem | und | später | anschließend | (?=(?:heute|gestern|vorgestern|jetzt) )/).map(s => ' ' + s.trim() + ' ').filter(s => s.trim());
    for (const cl of clauses) {
      if (/(?<![a-zäöüß])vorgestern(?![a-zäöüß])/.test(cl)) dayCtx = -2;
      else if (PASTDAY.test(cl)) dayCtx = -1;
      else if (LONGAGO.test(cl)) dayCtx = 'skip';
      else if (TOMORROW.test(cl)) dayCtx = 'skip'; // „morgen früh hab ich einen Arzttermin“
      else if (TODAY.test(cl)) dayCtx = 0;
      const visit = /(zu besuch|besuch gekommen|vorbeigekommen|vorbei gekommen)/.test(cl);
      if (OTHER.test(cl)) subjOther = true; else if (ME.test(cl)) subjOther = false;
      if (dayCtx === 'skip' || (subjOther && !visit)) continue; // länger her / andere Person
      // Absicht gilt auch für den nächsten Teilsatz („ich plane | heute abend zu kochen“), bis eine Vergangenheit kommt
      const intent = (FUTURE.test(cl) || TOMORROW.test(cl) || / zu [a-zäöüß]+en(?![a-zäöüß])/.test(cl)) && !PAST.test(cl);
      if (PAST.test(cl)) futureCarry = false;
      if (intent || futureCarry) { futureCarry = true; continue; }
      if (/(hab|habe|hätte) (ich )?(noch )?(einen|nen|'nen|ein) (arzt|\S*)?termin/.test(cl) && !/(war|hatte)/.test(cl)) continue; // anstehender Termin
      if (/(zugeschaut|zugesehen|zugehört|zuschauen)/.test(cl)) continue; // nur dabei gewesen
      if (MAYBE.test(cl) && !PAST.test(cl)) continue;
      const shift = dayCtx;
      const found: { id: string; idx: number }[] = []; const taken: [number, number][] = [];
      for (const t of data.types.filter(t => t.custom && t.name.length > 2)) { const i = cl.indexOf(t.name.toLowerCase()); if (i >= 0) { found.push({ id: t.id, idx: i }); taken.push([i, i + t.name.length]); } }
      for (const [id, re] of ACT) {
        if (!typeMap.has(id)) continue;
        const m = re.exec(cl); if (!m || m.index === undefined) continue;
        const a = m.index, b = a + m[0].length;
        if (/(?<![a-zäöüß])(statt|anstatt|ohne|ohne zu)( \S+)?\s*$/.test(cl.slice(Math.max(0, a - 18), a))) { taken.push([a, b]); continue; } // „statt einkaufen“, „ohne zu duschen“
        if (taken.some(([x, y]) => a < y && b > x)) continue;
        if (found.some(f => f.id.startsWith('duschen') && id.startsWith('duschen'))) continue;
        if (id === 'wasser' && !DRINK_VERB.test(cl)) continue; // „Wasser gekocht“ ist kein Trinken
        if (FOOD_ANY.has(id) && FOOD_NOT_CONSUMED.test(chunk) && !CONSUMED.test(chunk)) { taken.push([a, b]); continue; } // gebacken/gekocht/gekauft ≠ gegessen
        if (FOOD_ANY.has(id) && /(lust|appetit|hunger|bock|heißhunger) auf/.test(chunk)) { taken.push([a, b]); continue; } // nur Lust darauf
        if (id === 'essen' && chunkFood) { taken.push([a, b]); continue; } // „Pizza gemacht und gegessen“ nur einmal
        if (id === 'kochen' && /(kaffee|tee|wasser) (ge)?kocht|(kaffee|tee|wasser) (\S+ )?(gemacht|aufgesetzt)/.test(cl) && !/(essen|mittag|abendbrot|nudeln|suppe)/.test(cl)) { taken.push([a, b]); continue; }
        if ((id === 'essen' || FOOD_IDS.has(id)) && /(nichts|kaum|wenig|nicht viel)( \S+)? gegessen/.test(cl)) { taken.push([a, b]); continue; }
        if (id === 'essen' && found.some(f => FOOD_IDS.has(f.id))) { taken.push([a, b]); continue; } // „Pizza gegessen“ nur einmal
        found.push({ id, idx: a }); taken.push([a, b]);
      }
      found.sort((x, y) => x.idx - y.idx);
      if (found.some(f => FOOD_IDS.has(f.id))) chunkFood = true;
      // Dauer: bei mehreren Aktivitäten im Teilsatz gehört sie zur nächstgelegenen (bevorzugt der folgenden: „20 Minuten hingelegt“)
      const durAll = durationOf(cl);
      const dm = /(\S+ (stunden|stunde|std|minuten|minute|min)(?![a-zäöüß])|(dreiviertel|halbe|viertel) ?stunde)/.exec(cl);
      let durOwner = found.length === 1 ? 0 : -1;
      if (found.length > 1 && durAll !== undefined && dm) {
        let best = Infinity; found.forEach((f, i) => { const d = f.idx >= dm.index ? f.idx - dm.index : (dm.index - f.idx) * 1.5; if (d < best) { best = d; durOwner = i; } });
      }
      const atCl = timeOf(cl, now, shift); const at = atCl ?? (shift === 0 ? timeOf(chunk, now, 0) : undefined) ?? (shift ? (() => { const t = new Date(now); t.setDate(t.getDate() + shift); t.setHours(12, 0, 0, 0); return t.getTime(); })() : undefined);
      found.forEach((f, fi) => {
        const durSaid = fi === durOwner ? durAll : undefined;
        const t = typeMap.get(f.id) as ActivityType;
        let position: Position = t.position;
        if (/im sitzen|sitzend|hingesetzt/.test(cl)) position = 'sitzend'; else if (/im stehen|stehend/.test(cl)) position = 'stehend'; else if (/im liegen|liegend|im bett/.test(cl)) position = 'liegend';
        const dur = durSaid ?? t.defaultMin;
        let start = at ?? now - dur * 60000;
        // Zeit nur aus dem Abschnitt übernommen: nacheinander statt überlappend
        if (at !== undefined && atCl === undefined && cursor > start) start = cursor + 10 * 60000;
        if (at !== undefined) cursor = start + dur * 60000;
        const key = f.id + '|' + Math.round(start / 600000);
        if (seen.has(key)) return; seen.add(key);
        const e: ActivityEntry = { id: uid(), typeId: f.id, name: t.name, start, durationMin: dur, position, note: `Gesprochen: „${text.trim()}“` };
        if (f.id in DRINK_DEFAULT) { const am = drinkAmount(cl, f.idx, f.id); e.count = am.count; if (f.id !== 'alkohol') e.amountL = am.liters; }
        const temp = cl.match(/(\d{2}) ?grad/); if (temp) e.tempC = Number(temp[1]);
        if (found.length === 1) { const heavy = /(sehr|total|mega|richtig) anstrengend/.test(cl) ? 9 : /anstrengend/.test(cl) ? 7 : /(locker|entspannt|easy)/.test(cl) && f.id !== 'gaming-entspannt' ? 3 : undefined; if (heavy !== undefined) e.energyCost = heavy; }
        activities.push(e); durStated.push(durSaid !== undefined); timeStated.push(at !== undefined);
        if (t.category === 'Essen & Trinken') { lines.push(`${f.id in DRINK_DEFAULT ? 'Getränk' : 'Essen'}: ${t.name}${e.count && e.count > 1 ? ` · ${e.count}×` : ''}${e.amountL ? ` · ${String(e.amountL).replace('.', ',')} l` : ''}${at ? ` · ${dayWord(start, now)}${new Date(start).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} Uhr` : ''}`); return; }
        lines.push(`Aktivität: ${t.name} · ${dur} min · ${position}${at ? ` · ${dayWord(start, now)}${new Date(start).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} Uhr` : ''}`);
      });
    }
  }
  // ---------- Check-in ----------
  // Wortbereiche, die andere Personen oder zurückliegende Tage betreffen, zählen nicht für Symptome/Synkopen/Warnzeichen
  const masked = new Set<number>(); { let off = 0; for (const part of T.split(/(,|(?<!\d)\.|\.(?!\d)| aber | und | sondern | deshalb | weil | daher | darum )/)) { const n = words(part).length; if (part.trim() && (OTHER.test(' ' + part + ' ') || LONGAGO.test(part) || PASTDAY.test(part))) for (let k = off; k < off + n; k++) masked.add(k); off += n; } }
  const ck: CheckIn = { id: uid(), ts: now, kind: new Date(now).getHours() < 13 ? 'morgen' : 'abend', symptoms: {}, triggers: [], warnings: [], note: `Gesprochen: „${text.trim()}“` };
  let ckUsed = false;
  const hits: { key: string; pos: number; len: number }[] = [];
  for (const [key, re] of SYM) { const g = new RegExp(re.source, 'g'); let m: RegExpExecArray | null; while ((m = g.exec(T))) { const pos = wordIndex(T, m.index); if (!masked.has(pos)) { hits.push({ key, pos, len: words(m[0]).length }); break; } } }
  hits.sort((a, b) => a.pos - b.pos);
  const consumed = new Set<number>();
  const score = (j: number) => { const w = WS[j]; if (!w || ARTICLE.test(w)) return undefined; const n = toNum(w); if (n === undefined || n > 10) return undefined; if (WS[j + 1] && /^(minute|minuten|min|stunde|stunden|std|uhr|liter|l|prozent|mal|grad)$/.test(WS[j + 1])) return undefined; return n; };
  const vals = new Map<string, number>();
  hits.forEach((h, i) => { const next = hits[i + 1]?.pos ?? WS.length; for (let j = h.pos + h.len; j < Math.min(next, h.pos + h.len + 4); j++) { if (/^(und|aber)$/.test(WS[j])) break; const n = score(j); if (n !== undefined && !consumed.has(j)) { consumed.add(j); vals.set(h.key, n); break; } } });
  hits.forEach((h, i) => { if (vals.has(h.key)) return; const prev = i > 0 ? hits[i - 1].pos + hits[i - 1].len - 1 : -1; for (let j = h.pos - 1; j > Math.max(prev, h.pos - 4); j--) { const n = score(j); if (n !== undefined && !consumed.has(j)) { consumed.add(j); vals.set(h.key, n); break; } } });
  for (const h of hits) {
    let v = vals.get(h.key);
    const isLuft = h.key === 'atemnot' && /^(keine|kaum)$/.test(WS[h.pos]);
    const blocked = new Set<number>(); hits.forEach(o => { if (o !== h) for (let k = o.pos; k < o.pos + o.len; k++) blocked.add(k); });
    const afterW = WS.slice(h.pos + h.len, h.pos + h.len + 4).join(' ');
    if (v === undefined) {
      if (/(?<![a-zäöüß])(fast|beinahe|so gut wie) (weg|vorbei|verschwunden)/.test(afterW)) v = 1;
      else if (/(?<![a-zäöüß])(weg|vorbei|verschwunden|abgeklungen)(?![a-zäöüß])/.test(afterW)) v = 0;
      else if (/(?<![a-zäöüß])(besser|weniger)(?![a-zäöüß])/.test(afterW)) v = 3;
      else if (!isLuft && negatedAt(WS, h.pos, h.len + 3, blocked)) v = 0;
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
  const sq2 = T.match(/geschlafen,? aber (nicht (so )?gut|schlecht|unruhig)/);
  if (sq2) { ck.sleepQuality = 3; ckUsed = true; }
  else if (sq) { ck.sleepQuality = /nicht|schlecht|kaum|wenig|unruhig/.test(sq[1]) ? 2 : /okay|ok|mittel|geht so/.test(sq[1]) ? 5 : 8; ckUsed = true; }
  // Belastbarkeit
  const bel = /belastbar\w*/.exec(T); if (bel) { const p = wordIndex(T, bel.index); for (let j = p; j < p + 5; j++) { const n = score(j); if (n !== undefined) { ck.capacity = n; ckUsed = true; break; } } }
  // Präsynkopen / Synkopen (mit Verneinung)
  const pre = W('fast umgekippt|beinahe umgekippt|fast ohnmächtig|beinahe ohnmächtig|fast (das )?bewusstsein verloren|beinahe bewusstlos|präsynkope\\w*|schwarz vor augen').exec(T);
  if (pre && pre.index !== undefined && !masked.has(wordIndex(T, pre.index))) { const p = wordIndex(T, pre.index); if (negatedAt(WS, p, 5)) ck.presyncope = 0; else { const m = T.match(/ (\S+) ?mal /); ck.presyncope = (m && toNum(m[1])) || 1; } ckUsed = true; }
  const syn = W('umgekippt|ohnmächtig|ohnmacht|synkope\\w*|bewusstlos|bewusstsein verloren').exec(T);
  if (syn && syn.index !== undefined && !masked.has(wordIndex(T, syn.index)) && !(pre && Math.abs((pre.index ?? 0) - syn.index) < 15)) {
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
  if (el && !IRREAL.test(T) && !/(?<![a-zäöüß])(muss|müsste|sollte|will|werde|möchte)(?![a-zäöüß])/.test(T)) { const p2 = wordIndex(T, el.index); ck.electrolytes = !(negatedAt(WS, p2, 4) || /vergessen|ausgelassen/.test(T)); ckUsed = true; }
  const per = W('periode|meine tage|menstruation').exec(T);
  if (per && per.index !== undefined) { ck.period = !negatedAt(WS, wordIndex(T, per.index), 3) && !/(periode|tage|menstruation) (ist |sind )?(vorbei|zu ende|weg)|(periode|tage) (hat |haben )?aufgehört/.test(T); ckUsed = true; }
  // Trigger (nur unverneint)
  const TR: [string, string][] = [['hitze', 'hitze|heiß draußen|so heiß|sehr warm|schwül'], ['koffein', 'kaffee|koffein|cola|energy'], ['stress', 'stress|gestritten|aufgeregt|angst|nervös'], ['infekt', 'infekt|erkältet|erkältung|fieber|grippe|corona'], ['schmerzen', 'schmerzen|tut weh'], ['verdauung', 'verdauung|durchfall|verstopf\\w*|blähung\\w*'], ['reiz', 'reizüberflutung|zu laut|zu viel los|überreizt|reizüberflutet'], ['keinePausen', 'keine pause|ohne pause|keine pausen']];
  for (const [k, src] of TR) {
    const m = W(src).exec(T); if (!m || m.index === undefined) continue;
    const tp = wordIndex(T, m.index);
    if (masked.has(tp)) continue;
    if (k !== 'keinePausen' && WS.slice(Math.max(0, tp - 3), tp).some(w => NEG.test(w))) continue; // auch „nicht so heiß“
    if (k === 'schmerzen' && / in der brust/.test(T.slice(m.index, m.index + 25))) continue;
    if (k === 'koffein' && ((FOOD_NOT_CONSUMED.test(T) && !CONSUMED.test(T)) || /(lust|appetit|bock) auf/.test(T) || IRREAL.test(T))) continue;
    ck.triggers.push(k); ckUsed = true;
  }
  // Warnzeichen (nur unverneint)
  const warn = (src: string, key: string, label: string) => {
    const m = W(src).exec(T); if (!m || m.index === undefined) return;
    const pos = wordIndex(T, m.index);
    if (masked.has(pos)) return;
    if (WS.slice(Math.max(0, pos - 3), pos).some(w => NEG.test(w)) && !/^(keine|kaum)$/.test(WS[pos])) return;
    ck.warnings.push(key); warnings.push(label); ckUsed = true;
  };
  warn('(starke|heftige|massive|schlimme|sehr starke) (brustschmerz\\w*|schmerzen in der brust)|brustschmerz\\w* (sind )?(sehr )?(stark|heftig|schlimm)|schmerzen in der brust (sind )?(sehr )?(stark|heftig)', 'brustschmerz', 'Starke Brustschmerzen');
  warn('((kriege|bekomme|krieg|habe|hab) )?(keine|kaum) luft(?![a-zäöüß])|schwere atemnot|starke atemnot', 'atemnot', 'Schwere Atemnot');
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
    ck.spo2 ? `SpO₂ ${ck.spo2} %` : '', ck.fluidsL !== undefined ? `${String(ck.fluidsL).replace('.', ',')} l getrunken` : '', ck.food ? `gegessen: ${ck.food}` : '', ck.electrolytes !== undefined ? (ck.electrolytes ? 'Elektrolyte' : 'keine Elektrolyte') : '', ck.period !== undefined ? (ck.period ? 'Periode' : 'keine Periode') : '', ...ck.triggers.map(trigLabel)].filter(Boolean);
  if (extra.length) lines.push('Außerdem: ' + extra.join(', '));
  // ---------- Crash (nur unverneint, nicht in der Zukunft) ----------
  let crash: Crash | undefined;
  const cm = W('crash\\w*|gecrasht|zusammengebrochen|totaler absturz').exec(T);
  // Crash: pro Teilsatz prüfen – Gegenwart („bin im Crash“, „immer noch“) zählt, auch wenn ein anderer Teil verneint oder vergangen ist
  const CR = W('crash\\w*|gecrasht|zusammengebrochen|totaler absturz');
  let crashStart: number | undefined; let pastCrashTime: number | undefined; let crashPresent = false;
  for (const part of T.split(/,|(?<!\d)\.|\.(?!\d)| aber | und | sondern | doch /)) {
    const pt = ' ' + part.trim() + ' '; const m = CR.exec(pt); if (!m || m.index === undefined) continue;
    const pw = words(pt); const ci = wordIndex(pt, m.index);
    if (pw.slice(Math.max(0, ci - 3), ci).some(w => NEG.test(w)) || /angst vor|nicht crashen|vermeiden|hoffe/.test(pt) || OTHER.test(pt) || IRREAL.test(pt)) continue;
    if (/(?<![a-zäöüß])(fast|beinahe|knapp|kurz davor|kurz vor)(?![a-zäöüß])/.test(pt)) continue; // „fast einen Crash“
    if (FUTURE.test(pt.slice(0, m.index)) && !/(bin|immer noch|noch im|gerade|jetzt)/.test(pt)) continue;
    const present = /(?<![a-zäöüß])(crashe|immer noch|noch im|gerade|grad|jetzt|stecke)(?![a-zäöüß])/.test(pt) || /(?<![a-zäöüß])bin (\S+ ){0,2}(im|in einem|in nem) crash/.test(pt); // „bin gestern gecrasht“ ist Vergangenheit
    const over = /(vorbei|überstanden|vorüber|zu ende|gewesen|letzte|letzten|neulich|von letzter)/.test(pt);
    if (over && !present) continue;
    if (present) {
      // „seit gestern (abend)“, „seit drei Tagen“ → Beginn in der Vergangenheit
      const seit = pt.match(/seit (vorgestern|gestern|(\S+) tag(en)?)( (früh|morgen|mittag|nachmittag|abend))?/);
      let st = now;
      if (seit) { const n = seit[1] === 'vorgestern' ? 2 : seit[1] === 'gestern' ? 1 : (toNum(seit[2] || '') ?? (ARTICLE.test(seit[2] || '') ? 1 : 0)); if (n) st = timeOf(seit[4] ? seit[4] : ' ', now, -n) ?? (() => { const d = new Date(now); d.setDate(d.getDate() - n); d.setHours(12, 0, 0, 0); return d.getTime(); })(); }
      crashStart = Math.min(crashStart ?? st, st); crashPresent = true; continue;
    }
    if (/(?<![a-zäöüß])(hatte|war|hab|habe|bin)(?![a-zäöüß])/.test(pt)) {
      const sh = /vorgestern/.test(pt) ? -2 : /gestern/.test(pt) ? -1 : 0;
      if (sh === 0 && !/heute/.test(pt) && !timeOf(pt, now, 0)) { pastCrashTime = pastCrashTime ?? now; continue; }
      const t = timeOf(pt, now, sh) ?? (sh ? (() => { const d = new Date(now); d.setDate(d.getDate() + sh); d.setHours(12, 0, 0, 0); return d.getTime(); })() : now);
      pastCrashTime = Math.min(pastCrashTime ?? t, t); crashStart = crashStart ?? t; // „gestern hatte ich einen Crash“ → Beginn gestern
      continue;
    }
    crashStart = crashStart ?? now; crashPresent = true;
  }
  // „hatte gestern einen Crash und bin immer noch drin“ → Beginn gestern
  if (crashStart !== undefined && pastCrashTime !== undefined) crashStart = Math.min(crashStart, pastCrashTime);
  // „gestern gecrasht und liege immer noch flach“: dauert noch an
  if (crashStart !== undefined && /((ich|bin) (\S+ )?(immer noch|noch immer|weiterhin) (im crash|flach|platt|kaputt|bettlägerig|am boden|im bett)|liege (immer noch |noch immer )?flach|komme nicht aus dem bett|bettlägerig)/.test(T) && !/(geht (es |s )?(mir )?(wieder|besser)|wieder (gut|besser|fit)|aus dem crash raus|bin raus)/.test(T)) crashPresent = true;
  if (crashStart !== undefined) {
    const sev = Math.max(6, ...Object.values(ck.symptoms));
    const cStart = Math.min(now, crashStart);
    // Vergangener Crash ohne „immer noch/bin …“: als beendet speichern (Ende heute 0 Uhr bzw. jetzt)
    const cEnd = crashPresent ? undefined : (() => { const d = new Date(cStart); d.setHours(23, 59, 0, 0); return Math.min(d.getTime(), now); })(); // Ende am Tag des Crashs
    crash = { id: uid(), start: cStart, end: cEnd, severity: sev, onset: /plötzlich|auf einmal/.test(T) ? 'ploetzlich' : /schleichend|langsam/.test(T) ? 'schleichend' : 'unbekannt', symptoms: Object.entries(ck.symptoms).filter(([, v]) => v >= 5).map(([k]) => k), bedbound: /(bettlägerig|komme nicht aus dem bett|liege flach|nur im bett)/.test(T), triggers: [...ck.triggers], category: 'unklar', auto: false, status: 'bestaetigt', note: `Gesprochen: „${text.trim()}“` };
    lines.push(`Crash ab ${cStart < now - 30 * 60000 ? dayWord(cStart, now) + new Date(cStart).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) + ' Uhr' : 'jetzt'}${cEnd ? ' (vorbei)' : ''} · Schwere ${sev}${crash.bedbound ? ' · bettlägerig' : ''}`);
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
