import type {
  ElementCatalog,
  ElementType,
  PlacedOpening,
  RoomElement,
  RoomLayout,
  Skirting,
} from '../schemas';
import { kindTraits } from './kinds';
import { isCandidate, toCandidate, toPlacedOpening } from './openings';
import { planSpots } from './placement';
import { skirtingRuns } from './skirting';

const toMm = (meters: number) => Math.round(meters * 1000);

export function layoutRoom(input: {
  room: { lengthM: number; widthM: number; heightM: number };
  elements: RoomElement[];
  catalog: ElementCatalog;
}): RoomLayout {
  const { room, elements, catalog } = input;
  const lengthMm = toMm(room.lengthM);
  const widthMm = toMm(room.widthM);
  const heightMm = toMm(room.heightM);
  const walls: RoomLayout['walls'] = {
    A: { lengthMm: widthMm },
    B: { lengthMm },
    C: { lengthMm: widthMm },
    D: { lengthMm },
  };
  const typesById = new Map(catalog.types.map((type) => [type.id, type]));
  const resolved = elements.flatMap((element) => {
    const type = typesById.get(element.typeId);
    return type ? [{ element, type }] : [];
  });
  const finishOf = (kind: ElementType['kind']) =>
    resolved.find((entry) => entry.type.kind === kind)?.type;

  const entries = resolved.flatMap(
    ({ element, type }) => toCandidate(element, type, heightMm) ?? [],
  );
  const spots = planSpots(walls, entries);
  const casingType = finishOf('CASING');
  const sillType = finishOf('WINDOW_SILL');
  const openings: PlacedOpening[] = [];
  const skipped: RoomLayout['skipped'] = [];
  for (const entry of entries) {
    const spot = isCandidate(entry) ? spots.get(entry) : undefined;
    if (isCandidate(entry) && spot) {
      openings.push(toPlacedOpening(entry, spot, casingType, sillType));
    } else {
      skipped.push({
        clientId: entry.element.clientId,
        typeId: entry.type.id,
        kind: entry.type.kind,
        reason: isCandidate(entry) ? 'NO_SPACE' : entry.reason,
      });
    }
  }

  const skirting = (
    type: ElementType | undefined,
    breaksAt: (opening: PlacedOpening, heightMm: number) => boolean,
  ): Skirting =>
    type
      ? {
          typeId: type.id,
          heightMm: type.widthMm.default,
          depthMm: type.depthMm,
          runs: skirtingRuns(walls, openings, (opening) =>
            breaksAt(opening, type.widthMm.default),
          ),
        }
      : null;

  return {
    wallThicknessMm: catalog.settings.wallThicknessMm,
    walls,
    openings,
    skirting: {
      floor: skirting(
        finishOf('SKIRTING_FLOOR'),
        (opening, skirtingHeightMm) =>
          kindTraits(opening.kind).breaksFloorSkirting ||
          opening.bottomMm < skirtingHeightMm,
      ),
      ceiling: skirting(finishOf('SKIRTING_CEILING'), () => false),
    },
    skipped,
  };
}
