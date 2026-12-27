import type { ElementCatalog, RoomElement, Wall } from '../schemas';
import {
  freeSpans,
  NO_CONSTRAINTS,
  nearestFreeOffset,
  type OpeningSpan,
} from './free-spans';
import { elementGroup } from './kinds';
import { layoutRoom } from './layout-room';
import { WALL_ORDER } from './skirting';

export type { OpeningSpan } from './free-spans';

export function openingSpans(input: {
  room: { lengthM: number; widthM: number; heightM: number };
  elements: RoomElement[];
  catalog: ElementCatalog;
  clientId: string;
}): OpeningSpan[] {
  const { room, elements, catalog, clientId } = input;
  const element = elements.find((entry) => entry.clientId === clientId);
  const type = catalog.types.find((entry) => entry.id === element?.typeId);
  if (!type || elementGroup(type.kind) !== 'OPENING') {
    return [];
  }
  const { walls, openings } = layoutRoom({ room, elements, catalog });
  const gapsByType = new Map(
    catalog.types.map((entry) => [entry.id, entry.constraints?.minGapMm ?? 0]),
  );
  const others = openings.filter((opening) => opening.clientId !== clientId);
  return WALL_ORDER.flatMap((wall) => {
    const obstacles = others
      .filter((opening) => opening.wall === wall)
      .map((opening) => ({
        from: opening.offsetMm,
        to: opening.offsetMm + opening.widthMm,
        gap: gapsByType.get(opening.typeId) ?? 0,
      }));
    return freeSpans(
      walls[wall].lengthMm,
      obstacles,
      type.constraints ?? NO_CONSTRAINTS,
    )
      .filter((span) => span.toMm - span.fromMm >= type.widthMm.min)
      .map((span) => ({ wall, ...span }));
  });
}

export function nearestOffset(
  spans: readonly OpeningSpan[],
  target: { wall: Wall; offsetMm: number; widthMm: number },
): number | null {
  return nearestFreeOffset(
    spans.filter((span) => span.wall === target.wall),
    target.offsetMm,
    target.widthMm,
  );
}
