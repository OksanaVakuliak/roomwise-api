import type { PlacedOpening, RoomLayout, SkirtingRun, Wall } from '../schemas';

export const WALL_ORDER: readonly Wall[] = ['A', 'B', 'C', 'D'];

export function skirtingRuns(
  walls: RoomLayout['walls'],
  openings: readonly PlacedOpening[],
  breaksAt: (opening: PlacedOpening) => boolean,
): SkirtingRun[] {
  return WALL_ORDER.flatMap((wall) => {
    const breaks = openings
      .filter((opening) => opening.wall === wall && breaksAt(opening))
      .sort((a, b) => a.offsetMm - b.offsetMm);
    const runs: SkirtingRun[] = [];
    let cursor = 0;
    for (const opening of breaks) {
      if (opening.offsetMm > cursor) {
        runs.push({ wall, fromMm: cursor, toMm: opening.offsetMm });
      }
      cursor = Math.max(cursor, opening.offsetMm + opening.widthMm);
    }
    if (cursor < walls[wall].lengthMm) {
      runs.push({ wall, fromMm: cursor, toMm: walls[wall].lengthMm });
    }
    return runs;
  });
}
