import type { RoomLayout, Wall } from '../schemas';
import {
  freeSpans,
  holds,
  nearestFreeOffset,
  type Obstacle,
} from './free-spans';
import { type Candidate, isCandidate, type Rejected } from './openings';
import { WALL_ORDER } from './skirting';

export type Spot = { wall: Wall; offset: number; width: number };

const widthsOf = ({ element, type, widthMm }: Candidate) =>
  element.size ? [widthMm] : [widthMm, type.widthMm.min];

export function planSpots(
  walls: RoomLayout['walls'],
  entries: readonly (Candidate | Rejected)[],
) {
  const candidates = entries.filter(isCandidate);
  const firstDoor = entries.find((e) => e.type.kind === 'DOOR_INTERIOR');
  const firstWindow = entries.find((e) => e.type.kind === 'WINDOW');
  const obstacles: Record<Wall, Obstacle[]> = { A: [], B: [], C: [], D: [] };
  const spots = new Map<Candidate, Spot>();

  const freeOn = (wall: Wall, candidate: Candidate) =>
    freeSpans(walls[wall].lengthMm, obstacles[wall], candidate.constraints);

  const occupy = (candidate: Candidate, spot: Spot) => {
    spots.set(candidate, spot);
    obstacles[spot.wall].push({
      from: spot.offset,
      to: spot.offset + spot.width,
      gap: candidate.constraints.minGapMm,
    });
  };

  const atRequestedPlace = (candidate: Candidate): Spot | null => {
    const { element, widthMm: width } = candidate;
    if (!element.placement) {
      return null;
    }
    const { wall, offsetMm: offset } = element.placement;
    return holds(freeOn(wall, candidate), offset, width)
      ? { wall, offset, width }
      : null;
  };

  const nearRequestedPlace = (candidate: Candidate): Spot | null => {
    const { element } = candidate;
    if (!element.placement) {
      return null;
    }
    const { wall, offsetMm } = element.placement;
    const free = freeOn(wall, candidate);
    for (const width of widthsOf(candidate)) {
      const offset = nearestFreeOffset(free, offsetMm, width);
      if (offset !== null) {
        return { wall, offset, width };
      }
    }
    return null;
  };

  const preferredSpot = (candidate: Candidate, width: number): Spot | null => {
    if (candidate === firstDoor) {
      const offset = candidate.constraints.minCornerOffsetMm;
      return holds(freeOn('A', candidate), offset, width)
        ? { wall: 'A', offset, width }
        : null;
    }
    if (candidate === firstWindow) {
      const offset = Math.floor((walls.B.lengthMm - width) / 2);
      return holds(freeOn('B', candidate), offset, width)
        ? { wall: 'B', offset, width }
        : null;
    }
    return null;
  };

  const firstFreeSpot = (candidate: Candidate, width: number): Spot | null => {
    for (const wall of WALL_ORDER) {
      const span = freeOn(wall, candidate).find(
        (free) => free.toMm - free.fromMm >= width,
      );
      if (span) {
        const slack = span.toMm - span.fromMm - width;
        const centring =
          candidate.type.kind === 'WINDOW' ? Math.floor(slack / 2) : 0;
        return { wall, offset: span.fromMm + centring, width };
      }
    }
    return null;
  };

  const automaticSpot = (candidate: Candidate): Spot | null => {
    if (candidate.element.placement) {
      return null;
    }
    for (const width of widthsOf(candidate)) {
      const spot =
        preferredSpot(candidate, width) ?? firstFreeSpot(candidate, width);
      if (spot) {
        return spot;
      }
    }
    return null;
  };

  const pass = (find: (candidate: Candidate) => Spot | null) => {
    for (const candidate of candidates) {
      const spot = spots.has(candidate) ? null : find(candidate);
      if (spot) {
        occupy(candidate, spot);
      }
    }
  };

  pass(atRequestedPlace);
  pass(nearRequestedPlace);
  pass(automaticSpot);
  return spots;
}
