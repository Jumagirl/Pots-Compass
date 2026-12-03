// Zentrale Datentypen von POTS Compass

export type Position = 'liegend' | 'sitzend' | 'stehend' | 'wechselnd';
export type Dims = { phys: number; ortho: number; cog: number; emo: number };
export type DimKey = keyof Dims;

export interface ActivityType {
  id: string;
  name: string;
  load: number; // Start-Belastung 0–10 (editierbare Schätzung)
  learnedOffset: number; // vom Lernsystem angepasst, einsehbar & zurücksetzbar
  dims: Dims; // Verteilung auf Belastungsarten
  position: Position;
  category: string;
  favorite: boolean;
  custom: boolean;
  tags?: string[]; // z. B. 'warmDuschen', 'stehen', 'sitzen', 'treppen', 'ruhe'
  defaultMin: number;
}

export type Delayed = 'nein' | 'leicht' | 'deutlich';

export interface ActivityEntry {
  id: string;
  typeId: string;
  name: string;
  start: number; // ms
  durationMin: number;
  position: Position;
  load?: number; // optionale Gesamtbelastung 0–10 für diesen Eintrag
  dims?: Partial<Dims>;
  tempC?: number;
  hrAvg?: number;
  hrMax?: number;
  symBefore?: number;
  symDuring?: number;
  symAfter?: number;
  energyCost?: number; // subjektiver Energieverbrauch 0–10
  recoveryMin?: number;
  delayed?: Delayed;
  eventId?: string;
  note?: string;
  planned?: boolean; // im Voraus geplant (zählt für die Prognose)
  confirmed?: boolean; // nach dem geplanten Zeitpunkt bestätigt („Gemacht? Ja“ oder angepasst)
  amountL?: number; // Getränkemenge in Litern
  count?: number; // Anzahl (z. B. 2 Kaffee)
}

export type CheckKind = 'morgen' | 'abend' | 'ausfuehrlich';

export interface CheckIn {
  id: string;
  ts: number;
  kind: CheckKind;
  symptoms: Record<string, number>;
  sleepHours?: number;
  sleepQuality?: number;
  capacity?: number; // subjektive Belastbarkeit 0–10
  presyncope?: number;
  syncope?: number;
  syncopeSlowRecovery?: boolean;
  hrRest?: number;
  hrLying?: number;
  hrSitting?: number;
  hrStanding?: number;
  spo2?: number;
  bpSys?: number;
  bpDia?: number;
  fluidsL?: number;
  food?: 'ausreichend' | 'teilweise' | 'wenig';
  electrolytes?: boolean;
  period?: boolean;
  triggers: string[];
  warnings: string[];
  note?: string;
}

export interface StandTest {
  id: string;
  ts: number;
  lying?: number;
  m1?: number;
  m3?: number;
  m5?: number;
  m10?: number;
  spo2Lying?: number;
  spo2Stand?: number;
  bpSysLying?: number;
  bpSysStand?: number;
  aborted?: boolean;
  symptoms?: number;
  note?: string;
}

export type CrashCategory = 'akut-orthostatisch' | 'mehrtaegig' | 'moegliche-PEM' | 'unklar';
export type CrashStatus = 'bestaetigt' | 'erkannt' | 'verworfen';

export interface Crash {
  id: string;
  start: number;
  end?: number;
  severity: number; // 0–10
  onset: 'ploetzlich' | 'schleichend' | 'unbekannt';
  symptoms: string[];
  limitations?: string;
  bedbound: boolean;
  triggers: string[];
  category: CrashCategory;
  recoveryDays?: number;
  baselineReturn?: number;
  note?: string;
  auto: boolean;
  status: CrashStatus;
}

export type EventKind =
  | 'Arzttermin' | 'Betreuungstermin' | 'Einkauf' | 'Besuch' | 'Behördentermin'
  | 'Haushalt' | 'Duschen' | 'Gaming' | 'Sonstiges';

export interface CalEvent {
  id: string;
  title: string;
  kind: EventKind;
  start: number;
  durationMin: number;
  travelMin: number;
  walkMin: number;
  stairs: number; // Stockwerke
  waitMin: number;
  sitMin: number;
  standMin: number;
  phys: number;
  cog: number;
  emo: number;
  breaksPossible: boolean;
  aftereffect: number; // 0–3 erwartete Nachwirkungen
  medical: boolean; // medizinisch notwendig
  status: 'geplant' | 'erledigt' | 'erfasst' | 'abgesagt';
  source?: 'google'; // aus Google Kalender übernommen
  extId?: string; // Google-Ereignis-ID
  calName?: string;
  edited?: boolean; // Belastungsangaben von dir angepasst → beim Abgleich behalten
  allDay?: boolean;
  typeId?: string;
  note?: string;
}

export interface MedEntry {
  id: string;
  ts: number;
  name: string;
  change: string; // freier Text, keine Dosierungsempfehlungen
}

export interface Adjustment {
  id: string;
  ts: number;
  target: string; // 'activity:<id>' | 'trigger:<k>' | 'capacity' | 'pem' | 'lag' | 'risk:<k>'
  label: string;
  from: number;
  to: number;
  reason: string;
  active: boolean;
}

export interface Snapshot {
  id: string; // `${madeDay}_${forDay}`
  made: string;
  forDay: string;
  risk: number;
  energy: number;
}

export interface Settings {
  theme: 'dark' | 'light';
  simple: boolean;
  coreSymptoms: string[];
  sleepStart: number;
  sleepEnd: number;
  baseCapacity: number; // Belastungspunkte pro Tag
  pemSensitivity: number;
  lagDays: number;
  triggerWeights: Record<string, number>;
  riskWeights: Record<string, number>;
  cycleTracking: boolean;
  autoLearn: boolean;
  autoCrash: boolean;
  locks: string[];
  lastBackup?: number;
  lastLearn?: string;
  voiceConsent?: boolean;
  voicePause?: number; // Sekunden Stille bis zur Auswertung, 0 = nur per Knopf
  gcalClientId?: string;
  gcalEnabled?: boolean;
  gcalCalendars?: string[]; // ausgewählte Kalender-IDs (leer = alle eigenen)
  gcalLastSync?: number;
  gcalAllDay?: boolean; // ganztägige Termine übernehmen
  name?: string; // Vorname für die Begrüßung
  backupDays: number;
  onboarded: boolean;
  dismissedWarnings: string[];
}

export interface Data {
  types: ActivityType[];
  activities: ActivityEntry[];
  checkins: CheckIn[];
  standtests: StandTest[];
  crashes: Crash[];
  events: CalEvent[];
  meds: MedEntry[];
  adjustments: Adjustment[];
  snapshots: Snapshot[];
  settings: Settings;
}

export type StoreName = Exclude<keyof Data, 'settings'>;
