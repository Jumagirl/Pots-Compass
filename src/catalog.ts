import type { ActivityType, Dims, EventKind, Position, Settings } from './types';

const T = (id: string, name: string, load: number, dims: Dims, position: Position, category: string, defaultMin: number, tags: string[] = [], favorite = false): ActivityType =>
  ({ id, name, load, dims, position, category, defaultMin, tags, favorite, custom: false, learnedOffset: 0 });

// Startschätzungen laut Auftrag – editierbar, nicht medizinisch validiert.
export const DEFAULT_TYPES: ActivityType[] = [
  T('liegen', 'Liegen und ausruhen', 0, { phys: 0, ortho: 0, cog: 0, emo: 0 }, 'liegend', 'Ruhe', 60, ['ruhe'], true),
  T('handy-liegen', 'Handy im Liegen', 1, { phys: 0, ortho: 0, cog: 3, emo: 1 }, 'liegend', 'Ruhe', 30, ['ruhe'], true),
  T('tv', 'Fernsehen', 1, { phys: 0, ortho: 1, cog: 2, emo: 1 }, 'liegend', 'Freizeit', 60),
  T('zaehne-sitz', 'Zähneputzen im Sitzen', 2, { phys: 2, ortho: 2, cog: 0, emo: 0 }, 'sitzend', 'Körperpflege', 5),
  T('essen', 'Essen', 2, { phys: 1, ortho: 3, cog: 1, emo: 0 }, 'sitzend', 'Alltag', 20, [], true),
  T('anziehen', 'Anziehen', 3, { phys: 4, ortho: 4, cog: 0, emo: 0 }, 'wechselnd', 'Körperpflege', 10),
  T('toilette', 'Toilettengang', 3, { phys: 3, ortho: 4, cog: 0, emo: 0 }, 'wechselnd', 'Alltag', 5, [], true),
  T('gaming-entspannt', 'Entspanntes Gaming', 3, { phys: 1, ortho: 3, cog: 4, emo: 2 }, 'sitzend', 'Freizeit', 60, [], true),
  T('gaming-konz', 'Konzentrationsintensives Gaming', 4, { phys: 1, ortho: 3, cog: 7, emo: 4 }, 'sitzend', 'Freizeit', 60),
  T('gaming-ranked', 'Ranked-Gaming', 5, { phys: 1, ortho: 3, cog: 8, emo: 7 }, 'sitzend', 'Freizeit', 60),
  T('sitzen-lang', 'Längeres aufrechtes Sitzen', 4, { phys: 2, ortho: 7, cog: 1, emo: 0 }, 'sitzend', 'Alltag', 90, ['sitzen']),
  T('zaehne-steh', 'Zähneputzen im Stehen', 4, { phys: 2, ortho: 7, cog: 0, emo: 0 }, 'stehend', 'Körperpflege', 5, ['stehen']),
  T('foehnen', 'Haare föhnen', 5, { phys: 5, ortho: 6, cog: 0, emo: 0 }, 'stehend', 'Körperpflege', 10, ['stehen', 'hitze']),
  T('kochen', 'Essen zubereiten', 5, { phys: 5, ortho: 7, cog: 3, emo: 0 }, 'stehend', 'Haushalt', 30, ['stehen']),
  T('telefon', 'Telefonate', 3, { phys: 0, ortho: 1, cog: 5, emo: 4 }, 'sitzend', 'Sozial', 20),
  T('besuch', 'Besuch empfangen', 5, { phys: 2, ortho: 4, cog: 5, emo: 5 }, 'wechselnd', 'Sozial', 120),
  T('aufraeumen', 'Wohnung aufräumen', 6, { phys: 7, ortho: 7, cog: 2, emo: 1 }, 'wechselnd', 'Haushalt', 30),
  T('arzt', 'Arzttermin', 7, { phys: 5, ortho: 6, cog: 5, emo: 6 }, 'wechselnd', 'Termine', 90),
  T('einkaufen', 'Einkaufen', 7, { phys: 7, ortho: 8, cog: 4, emo: 3 }, 'stehend', 'Termine', 60, ['stehen']),
  T('stehen-lang', 'Längeres Stehen', 8, { phys: 4, ortho: 10, cog: 1, emo: 1 }, 'stehend', 'Alltag', 20, ['stehen']),
  T('treppen', 'Treppensteigen', 9, { phys: 10, ortho: 8, cog: 0, emo: 0 }, 'stehend', 'Mobilität', 3, ['treppen']),
  T('duschen-warm', 'Warm duschen', 9, { phys: 6, ortho: 10, cog: 0, emo: 0 }, 'stehend', 'Körperpflege', 15, ['warmDuschen', 'hitze'], true),
  T('duschen-haare', 'Duschen inklusive Haarewaschen', 10, { phys: 8, ortho: 10, cog: 0, emo: 0 }, 'stehend', 'Körperpflege', 20, ['warmDuschen', 'hitze']),
];

export const SYMPTOMS: { key: string; label: string }[] = [
  { key: 'erschoepfung', label: 'Erschöpfung' },
  { key: 'herzrasen', label: 'Herzrasen' },
  { key: 'herzklopfen', label: 'Herzklopfen' },
  { key: 'schwindel', label: 'Schwindel' },
  { key: 'benommenheit', label: 'Benommenheit' },
  { key: 'brainfog', label: 'Brain Fog' },
  { key: 'kopfdruck', label: 'Kopfdruck' },
  { key: 'kopfschmerzen', label: 'Kopfschmerzen' },
  { key: 'uebelkeit', label: 'Übelkeit' },
  { key: 'bauchschmerzen', label: 'Bauchschmerzen' },
  { key: 'muskelschmerzen', label: 'Muskelschmerzen' },
  { key: 'muskelschwaeche', label: 'Muskelschwäche' },
  { key: 'zittrigkeit', label: 'Zittrigkeit' },
  { key: 'atemnot', label: 'Atemnot' },
  { key: 'brustenge', label: 'Brustenge' },
  { key: 'kaelte', label: 'Kälteintoleranz' },
  { key: 'hitzeint', label: 'Hitzeintoleranz' },
  { key: 'kalteHaende', label: 'Kalte Hände und Füße' },
  { key: 'schweiss', label: 'Schweißausbrüche' },
  { key: 'konzentration', label: 'Konzentrationsprobleme' },
  { key: 'krankheitsgefuehl', label: 'Allgemeines Krankheitsgefühl' },
];
export const symLabel = (k: string) => SYMPTOMS.find(s => s.key === k)?.label ?? k;
export const DEFAULT_CORE = ['erschoepfung', 'schwindel', 'herzrasen', 'brainfog', 'kopfdruck', 'krankheitsgefuehl'];

// Trigger & Einflussfaktoren. "derived" = wird aus anderen Einträgen abgeleitet.
export const TRIGGERS: { key: string; label: string; derived?: boolean; recovery?: boolean }[] = [
  { key: 'hitze', label: 'Hitze', recovery: true },
  { key: 'warmDuschen', label: 'Warme Dusche', derived: true },
  { key: 'stehen', label: 'Längeres Stehen', derived: true },
  { key: 'sitzen', label: 'Längeres aufrechtes Sitzen', derived: true },
  { key: 'treppen', label: 'Treppensteigen', derived: true },
  { key: 'wenigTrinken', label: 'Wenig getrunken', recovery: true },
  { key: 'wenigEssen', label: 'Wenig gegessen', recovery: true },
  { key: 'keineElektrolyte', label: 'Keine Elektrolyte' },
  { key: 'schlafmangel', label: 'Schlafmangel', recovery: true },
  { key: 'periode', label: 'Menstruation', recovery: true },
  { key: 'schmerzen', label: 'Schmerzen', recovery: true },
  { key: 'verdauung', label: 'Verdauungsbeschwerden', recovery: true },
  { key: 'koffein', label: 'Koffein' },
  { key: 'infekt', label: 'Infekt', recovery: true },
  { key: 'stress', label: 'Emotionaler Stress', recovery: true },
  { key: 'reiz', label: 'Reizüberflutung' },
  { key: 'keinePausen', label: 'Fehlende Erholungspausen' },
  { key: 'mehrereTage', label: 'Mehrere belastende Tage', derived: true },
  { key: 'medikation', label: 'Medikamente geändert', derived: true },
];
export const trigLabel = (k: string) => TRIGGERS.find(t => t.key === k)?.label ?? k;
// Trigger, die man im Check-in direkt antippen kann
export const TAP_TRIGGERS = ['hitze', 'koffein', 'schmerzen', 'verdauung', 'infekt', 'stress', 'reiz', 'keinePausen'];

export const WARNINGS: { key: string; label: string }[] = [
  { key: 'brustschmerz', label: 'Starke Brustschmerzen' },
  { key: 'atemnot', label: 'Schwere Atemnot' },
  { key: 'blutung', label: 'Starke Blutung' },
  { key: 'ohnmacht', label: 'Ohnmacht ohne rasche Erholung' },
  { key: 'neuro', label: 'Plötzliche Lähmung, Sprach- oder Sehstörung' },
];

export const EVENT_KINDS: EventKind[] = ['Arzttermin', 'Betreuungstermin', 'Einkauf', 'Besuch', 'Behördentermin', 'Haushalt', 'Duschen', 'Gaming', 'Sonstiges'];

type Tpl = { durationMin: number; travelMin: number; walkMin: number; stairs: number; waitMin: number; sitMin: number; standMin: number; phys: number; cog: number; emo: number; breaksPossible: boolean; aftereffect: number; medical: boolean; typeId?: string };
export const EVENT_TEMPLATES: Record<EventKind, Tpl> = {
  Arzttermin: { durationMin: 30, travelMin: 40, walkMin: 10, stairs: 0, waitMin: 30, sitMin: 50, standMin: 10, phys: 3, cog: 5, emo: 5, breaksPossible: false, aftereffect: 2, medical: true },
  Betreuungstermin: { durationMin: 60, travelMin: 0, walkMin: 0, stairs: 0, waitMin: 0, sitMin: 60, standMin: 0, phys: 1, cog: 6, emo: 4, breaksPossible: true, aftereffect: 1, medical: false },
  Einkauf: { durationMin: 45, travelMin: 20, walkMin: 15, stairs: 0, waitMin: 5, sitMin: 0, standMin: 40, phys: 6, cog: 4, emo: 3, breaksPossible: false, aftereffect: 2, medical: false, typeId: 'einkaufen' },
  Besuch: { durationMin: 120, travelMin: 0, walkMin: 0, stairs: 0, waitMin: 0, sitMin: 100, standMin: 20, phys: 2, cog: 5, emo: 5, breaksPossible: true, aftereffect: 1, medical: false, typeId: 'besuch' },
  'Behördentermin': { durationMin: 45, travelMin: 40, walkMin: 10, stairs: 1, waitMin: 30, sitMin: 45, standMin: 15, phys: 3, cog: 7, emo: 7, breaksPossible: false, aftereffect: 2, medical: false },
  Haushalt: { durationMin: 30, travelMin: 0, walkMin: 0, stairs: 0, waitMin: 0, sitMin: 0, standMin: 30, phys: 7, cog: 2, emo: 1, breaksPossible: true, aftereffect: 1, medical: false, typeId: 'aufraeumen' },
  Duschen: { durationMin: 20, travelMin: 0, walkMin: 0, stairs: 0, waitMin: 0, sitMin: 0, standMin: 20, phys: 8, cog: 0, emo: 0, breaksPossible: false, aftereffect: 2, medical: false, typeId: 'duschen-haare' },
  Gaming: { durationMin: 120, travelMin: 0, walkMin: 0, stairs: 0, waitMin: 0, sitMin: 120, standMin: 0, phys: 1, cog: 5, emo: 3, breaksPossible: true, aftereffect: 0, medical: false, typeId: 'gaming-entspannt' },
  Sonstiges: { durationMin: 60, travelMin: 0, walkMin: 0, stairs: 0, waitMin: 0, sitMin: 30, standMin: 30, phys: 4, cog: 4, emo: 3, breaksPossible: true, aftereffect: 1, medical: false },
};

export const RISK_KEYS = ['akut', 'last24', 'last72', 'ueberschreitung', 'energie', 'symptome', 'erschoepfungTrend', 'puls', 'praesynkopen', 'trigger', 'nachwirkung', 'trotzRuhe', 'belastbarkeitSinkt', 'erholungLaenger'] as const;
export const RISK_LABELS: Record<string, string> = {
  akut: 'Belastung der letzten 6–12 h',
  last24: 'Belastung der letzten 24 h',
  last72: 'Belastung der letzten 48–72 h',
  ueberschreitung: 'Wiederholte Grenzüberschreitung (7 Tage)',
  energie: 'Niedrige Energiereserve',
  symptome: 'Symptome über deinem Normalniveau',
  erschoepfungTrend: 'Erschöpfung steigt seit Tagen',
  puls: 'Puls höher als gewohnt',
  praesynkopen: 'Mehr Präsynkopen',
  trigger: 'Mehrere Trigger gleichzeitig',
  nachwirkung: 'Ausstehende zeitverzögerte Nachwirkungen',
  trotzRuhe: 'Verschlechterung trotz Ruhe',
  belastbarkeitSinkt: 'Sinkende Belastbarkeit',
  erholungLaenger: 'Längere Erholungszeiten',
};

export function defaultSettings(): Settings {
  return {
    theme: 'dark', simple: false, coreSymptoms: [...DEFAULT_CORE], sleepStart: 23, sleepEnd: 7,
    baseCapacity: 60, pemSensitivity: 0.5, lagDays: 1,
    triggerWeights: Object.fromEntries(TRIGGERS.map(t => [t.key, 1])),
    riskWeights: Object.fromEntries(RISK_KEYS.map(k => [k, 1])),
    cycleTracking: true, autoLearn: true, autoCrash: true, locks: [], backupDays: 7, onboarded: false, dismissedWarnings: [],
  };
}
