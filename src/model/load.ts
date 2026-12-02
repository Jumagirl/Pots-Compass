// Belastungspunkte (BP): wandelt Aktivitäten und Termine in vergleichbare Belastungen um.
import type { ActivityEntry, ActivityType, CalEvent, Dims, Position } from '../types';
import { clamp } from '../util';

export const POS_FACTOR: Record<Position, number> = { liegend: 0.7, sitzend: 1.0, wechselnd: 1.1, stehend: 1.25 };

/** Ein Belastungssegment auf der Zeitachse. */
export interface Segment {
  start: number; end: number; lp: number; shares: Dims; intensity: number; position: Position;
  restRate: number; // Erholung/h während des Segments (nur bei sehr leichten Tätigkeiten im Liegen/Sitzen)
  source: string; label: string; tags: string[]; aftereffect?: number;
}

/**
 * Belastungspunkte = 20 · (Intensität/10)^1.8 · (Dauer/30 min)^0.75 · Positionsfaktor · Hitzefaktor
 * Hohe Intensität wird überproportional gewichtet, lange Dauer unterproportional.
 * So zählt 15 min Duschen (≈12 BP) mehr als 3 h Fernsehen (≈1 BP).
 */
export function loadPoints(intensity: number, durationMin: number, posFactor = 1, heat = 1) {
  if (intensity <= 0 || durationMin <= 0) return 0;
  return 20 * Math.pow(clamp(intensity, 0, 10) / 10, 1.8) * Math.pow(durationMin / 30, 0.75) * posFactor * heat;
}

export function sharesOf(d: Dims): Dims {
  const s = d.phys + d.ortho + d.cog + d.emo;
  if (s <= 0) return { phys: 0.25, ortho: 0.25, cog: 0.25, emo: 0.25 };
  return { phys: d.phys / s, ortho: d.ortho / s, cog: d.cog / s, emo: d.emo / s };
}

export const typeLoad = (t?: ActivityType) => (t ? clamp(t.load + (t.learnedOffset || 0), 0, 10) : 3);

function restRateFor(intensity: number, pos: Position) {
  if (pos === 'liegend') return Math.max(0, 2.5 * (1 - intensity / 4));
  if (pos === 'sitzend') return Math.max(0, 1.2 * (1 - intensity / 4));
  return 0;
}

export function activitySegment(a: ActivityEntry, type?: ActivityType): Segment {
  const typePos = type?.position ?? a.position;
  const intensity = a.load ?? typeLoad(type);
  const baseDims = { ...(type?.dims ?? { phys: 3, ortho: 3, cog: 3, emo: 1 }), ...(a.dims || {}) } as Dims;
  // Position verändert v. a. die orthostatische Komponente
  const pf = POS_FACTOR[a.position] / POS_FACTOR[typePos];
  const dims = { ...baseDims, ortho: clamp(baseDims.ortho * pf, 0, 10) };
  const heat = a.tempC && a.tempC > 25 ? 1 + 0.04 * Math.min(10, a.tempC - 25) : 1;
  const lp = loadPoints(intensity, a.durationMin, pf, heat);
  const tags = [...(type?.tags ?? [])];
  if (a.position === 'stehend' && a.durationMin >= 15 && !tags.includes('stehen') && !tags.includes('warmDuschen')) tags.push('stehen');
  if (a.position === 'sitzend' && a.durationMin >= 120 && intensity >= 2 && !tags.includes('sitzen')) tags.push('sitzen');
  if (heat > 1) tags.push('hitze');
  return {
    start: a.start, end: a.start + a.durationMin * 60000, lp, shares: sharesOf(dims), intensity, position: a.position,
    restRate: restRateFor(intensity, a.position), source: 'a:' + a.id, label: a.name, tags,
  };
}

/** Ein Termin wird in Anfahrt, Gehstrecke, Treppen, Wartezeit und Hauptteil zerlegt. */
export function eventSegments(e: CalEvent, types: ActivityType[]): Segment[] {
  const segs: Segment[] = [];
  let t = e.start;
  const push = (min: number, intensity: number, dims: Dims, pos: Position, label: string, tags: string[] = []) => {
    if (min <= 0) return;
    const lp = loadPoints(intensity, min, POS_FACTOR[pos]) * (e.breaksPossible ? 0.85 : 1);
    segs.push({ start: t, end: t + min * 60000, lp, shares: sharesOf(dims), intensity, position: pos, restRate: 0, source: 'e:' + e.id, label: `${e.title}: ${label}`, tags, aftereffect: e.aftereffect });
    t += min * 60000;
  };
  const halfTravel = e.travelMin / 2;
  push(halfTravel, 4, { phys: 2, ortho: 4, cog: 3, emo: 2 }, 'sitzend', 'Hinweg');
  push(e.walkMin / 2, 6, { phys: 6, ortho: 6, cog: 1, emo: 1 }, 'stehend', 'Gehstrecke', ['stehen']);
  push(e.stairs * 1.5, 9, { phys: 10, ortho: 8, cog: 0, emo: 0 }, 'stehend', 'Treppen', ['treppen']);
  push(e.waitMin, 3 + e.emo * 0.2, { phys: 1, ortho: 5, cog: 3, emo: Math.max(1, e.emo) }, 'sitzend', 'Wartezeit', e.waitMin >= 60 ? ['sitzen'] : []);
  const type = e.typeId ? types.find(x => x.id === e.typeId) : undefined;
  const total = Math.max(1, e.sitMin + e.standMin);
  const standShare = e.standMin / total;
  const ortho = clamp(3 + 6 * standShare, 0, 10);
  const pos: Position = standShare > 0.6 ? 'stehend' : standShare > 0.2 ? 'wechselnd' : 'sitzend';
  const weighted = 0.35 * e.phys + 0.35 * ortho + 0.2 * e.cog + 0.1 * e.emo;
  const intensity = type ? Math.max(typeLoad(type), weighted) : Math.max(weighted, 0.75 * Math.max(e.phys, ortho, e.cog, e.emo));
  push(e.durationMin, intensity, { phys: e.phys, ortho, cog: e.cog, emo: e.emo }, pos, 'Termin', [...(type?.tags ?? []), ...(standShare > 0.6 && e.standMin >= 15 ? ['stehen'] : [])]);
  push(e.walkMin / 2, 6, { phys: 6, ortho: 6, cog: 1, emo: 1 }, 'stehend', 'Rückweg zu Fuß');
  push(e.stairs * 1.5, 9, { phys: 10, ortho: 8, cog: 0, emo: 0 }, 'stehend', 'Treppen');
  push(halfTravel, 4, { phys: 2, ortho: 4, cog: 3, emo: 2 }, 'sitzend', 'Rückweg');
  return segs;
}

export const eventLP = (e: CalEvent, types: ActivityType[]) => eventSegments(e, types).reduce((s, x) => s + x.lp, 0);

/** Termine zählen, solange sie nicht abgesagt sind und nicht bereits als Aktivität erfasst wurden. */
export const eventCounts = (e: CalEvent) => e.status === 'geplant' || e.status === 'erledigt';

export function lpLevel(lp: number, capacity: number): { label: string; color: string } {
  const r = lp / Math.max(1, capacity);
  if (r < 0.15) return { label: 'leicht', color: 'green' };
  if (r < 0.3) return { label: 'mittel', color: 'yellow' };
  if (r < 0.5) return { label: 'hoch', color: 'orange' };
  return { label: 'sehr hoch', color: 'red' };
}
