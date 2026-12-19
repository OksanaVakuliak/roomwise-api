import type {
  ElementCatalog,
  ElementConstraints,
  ElementType,
  OpeningKind,
  PlacedOpening,
  RoomElement,
  RoomLayout,
  Skirting,
  Wall,
} from '../schemas';
import { elementGroup, kindTraits } from './kinds';
import { skirtingRuns, WALL_ORDER } from './skirting';

type Span = { from: number; to: number; gap: number };

type Candidate = {
  element: RoomElement;
  type: ElementType & { kind: OpeningKind };
  constraints: ElementConstraints;
};

const NO_CONSTRAINTS: ElementConstraints = {
  minCornerOffsetMm: 0,
  minGapMm: 0,
  minTopGapMm: 0,
};

const toMm = (meters: number) => Math.round(meters * 1000);

function fitsAt(
  wallLength: number,
  spans: readonly Span[],
  offset: number,
  width: number,
  constraints: ElementConstraints,
): boolean {
  const corner = constraints.minCornerOffsetMm;
  if (offset < corner || offset + width > wallLength - corner) {
    return false;
  }
  return spans.every((span) => {
    const gap = Math.max(constraints.minGapMm, span.gap);
    return offset >= span.to + gap || offset + width <= span.from - gap;
  });
}

function firstFreeOffset(
  wallLength: number,
  spans: readonly Span[],
  width: number,
  constraints: ElementConstraints,
  centred: boolean,
): number | null {
  const place = (start: number, limit: number) =>
    limit - start >= width
      ? start + (centred ? Math.floor((limit - start - width) / 2) : 0)
      : null;
  let cursor = constraints.minCornerOffsetMm;
  for (const span of spans) {
    const gap = Math.max(constraints.minGapMm, span.gap);
    const found = place(cursor, span.from - gap);
    if (found !== null) {
      return found;
    }
    cursor = Math.max(cursor, span.to + gap);
  }
  return place(cursor, wallLength - constraints.minCornerOffsetMm);
}

function insertSpan(spans: Span[], span: Span) {
  const index = spans.findIndex((existing) => existing.from > span.from);
  spans.splice(index === -1 ? spans.length : index, 0, span);
}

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

  const candidates = resolved.flatMap(({ element, type }): Candidate[] =>
    elementGroup(type.kind) === 'OPENING'
      ? [
          {
            element,
            type: type as Candidate['type'],
            constraints: type.constraints ?? NO_CONSTRAINTS,
          },
        ]
      : [],
  );
  const firstDoor = candidates.find((c) => c.type.kind === 'DOOR_INTERIOR');
  const firstWindow = candidates.find((c) => c.type.kind === 'WINDOW');

  const spans: Record<Wall, Span[]> = { A: [], B: [], C: [], D: [] };
  const casingType = finishOf('CASING');
  const sillType = finishOf('WINDOW_SILL');
  const openings: PlacedOpening[] = [];
  const skipped: RoomLayout['skipped'] = [];

  const tryPlace = (candidate: Candidate, width: number) => {
    const { constraints } = candidate;
    const special =
      candidate === firstDoor
        ? ({ wall: 'A', offset: constraints.minCornerOffsetMm } as const)
        : candidate === firstWindow
          ? ({
              wall: 'B',
              offset: Math.floor((walls.B.lengthMm - width) / 2),
            } as const)
          : null;
    if (
      special &&
      fitsAt(
        walls[special.wall].lengthMm,
        spans[special.wall],
        special.offset,
        width,
        constraints,
      )
    ) {
      return { wall: special.wall, offset: special.offset };
    }
    for (const wall of WALL_ORDER) {
      const offset = firstFreeOffset(
        walls[wall].lengthMm,
        spans[wall],
        width,
        constraints,
        candidate.type.kind === 'WINDOW',
      );
      if (offset !== null) {
        return { wall, offset };
      }
    }
    return null;
  };

  for (const candidate of candidates) {
    const { element, type, constraints } = candidate;
    const skip = (reason: 'NO_SPACE' | 'TOO_LOW') =>
      skipped.push({
        clientId: element.clientId,
        typeId: type.id,
        kind: type.kind,
        reason,
      });

    const limit = heightMm - constraints.minTopGapMm;
    const height =
      type.bottomMm + type.heightMm.default <= limit
        ? type.heightMm.default
        : type.heightMm.min;
    if (type.bottomMm + height > limit) {
      skip('TOO_LOW');
      continue;
    }

    let width = type.widthMm.default;
    let spot = tryPlace(candidate, width);
    if (!spot) {
      width = type.widthMm.min;
      spot = tryPlace(candidate, width);
    }
    if (!spot) {
      skip('NO_SPACE');
      continue;
    }

    insertSpan(spans[spot.wall], {
      from: spot.offset,
      to: spot.offset + width,
      gap: constraints.minGapMm,
    });
    const traits = kindTraits(type.kind);
    openings.push({
      clientId: element.clientId,
      typeId: type.id,
      kind: type.kind,
      wall: spot.wall,
      offsetMm: spot.offset,
      bottomMm: type.bottomMm,
      widthMm: width,
      heightMm: height,
      depthMm: type.depthMm,
      reduced: width < type.widthMm.default || height < type.heightMm.default,
      casing:
        traits.hasCasing && casingType
          ? { widthMm: casingType.widthMm.default, depthMm: casingType.depthMm }
          : null,
      sill:
        traits.hasSill && sillType
          ? {
              depthMm: sillType.depthMm,
              thicknessMm: sillType.heightMm.default,
            }
          : null,
    });
  }

  const skirting = (
    type: ElementType | undefined,
    breaksAt: (opening: PlacedOpening) => boolean,
  ): Skirting =>
    type
      ? {
          typeId: type.id,
          heightMm: type.widthMm.default,
          depthMm: type.depthMm,
          runs: skirtingRuns(walls, openings, breaksAt),
        }
      : null;

  return {
    wallThicknessMm: catalog.settings.wallThicknessMm,
    walls,
    openings,
    skirting: {
      floor: skirting(
        finishOf('SKIRTING_FLOOR'),
        (opening) => kindTraits(opening.kind).breaksFloorSkirting,
      ),
      ceiling: skirting(finishOf('SKIRTING_CEILING'), () => false),
    },
    skipped,
  };
}
