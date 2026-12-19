import { describe, expect, it } from 'vitest';
import type { ElementKind, PlacedOpening, RoomElement } from '../schemas';
import { CATALOG, entry, typeOf } from './fixtures';
import { layoutRoom } from './layout-room';
import { resolveRoomElements } from './resolve';

type Room = { lengthM: number; widthM: number; heightM: number };

const BEDROOM: Room = { lengthM: 4, widthM: 3.5, heightM: 2.7 };

const set = (...kinds: ElementKind[]): RoomElement[] =>
  kinds.map((kind, index) => entry(kind, index + 1));

const layout = (room: Room, elements: RoomElement[]) =>
  layoutRoom({ room, elements, catalog: CATALOG });

const opening = (clientId: string, openings: PlacedOpening[]) => {
  const found = openings.find((candidate) => candidate.clientId === clientId);
  if (!found) {
    throw new Error(clientId);
  }
  return found;
};

describe('layoutRoom walls', () => {
  it('uses the width for walls A and C and the length for B and D', () => {
    const result = layout(BEDROOM, []);
    expect(result.walls).toEqual({
      A: { lengthMm: 3500 },
      B: { lengthMm: 4000 },
      C: { lengthMm: 3500 },
      D: { lengthMm: 4000 },
    });
    expect(result.wallThicknessMm).toBe(120);
  });
});

describe('layoutRoom first door and window', () => {
  const elements = resolveRoomElements({ roomTypeCode: 'BEDROOM' }, CATALOG);
  const result = layout(BEDROOM, elements);

  it('puts the interior door on wall A by the corner', () => {
    expect(result.openings[0]).toMatchObject({
      kind: 'DOOR_INTERIOR',
      wall: 'A',
      offsetMm: 100,
      bottomMm: 0,
      widthMm: 800,
      heightMm: 2000,
      reduced: false,
    });
  });

  it('centres the window on wall B at the sill height', () => {
    expect(result.openings[1]).toMatchObject({
      kind: 'WINDOW',
      wall: 'B',
      offsetMm: 1300,
      bottomMm: 850,
      widthMm: 1400,
      heightMm: 1500,
    });
  });

  it('is deterministic', () => {
    expect(layout(BEDROOM, elements)).toEqual(result);
  });
});

describe('layoutRoom next openings', () => {
  it('takes the first free gap, pressing doors, arches and blocks to its start', () => {
    const result = layout(
      BEDROOM,
      set('DOOR_INTERIOR', 'DOOR_ENTRANCE', 'ARCH', 'BALCONY_BLOCK'),
    );
    expect(opening('DOOR_ENTRANCE:2', result.openings)).toMatchObject({
      wall: 'A',
      offsetMm: 1200,
    });
    expect(opening('ARCH:3', result.openings)).toMatchObject({
      wall: 'B',
      offsetMm: 300,
    });
    expect(opening('BALCONY_BLOCK:4', result.openings)).toMatchObject({
      wall: 'B',
      offsetMm: 1600,
    });
  });

  it('centres a window in the free gap', () => {
    const result = layout(BEDROOM, set('WINDOW', 'WINDOW'));
    expect(opening('WINDOW:2', result.openings)).toMatchObject({
      wall: 'A',
      offsetMm: 1050,
    });
  });

  it('moves on to the next wall when the previous one is full', () => {
    const result = layout(
      { lengthM: 4, widthM: 1.2, heightM: 2.7 },
      set('DOOR_INTERIOR', 'DOOR_INTERIOR'),
    );
    expect(result.openings.map((o) => [o.wall, o.offsetMm])).toEqual([
      ['A', 100],
      ['B', 100],
    ]);
  });

  it('tries the default width on every wall before reducing', () => {
    const result = layout(
      { lengthM: 4, widthM: 1.0, heightM: 2.7 },
      set('DOOR_INTERIOR', 'DOOR_INTERIOR'),
    );
    expect(result.openings[1]).toMatchObject({
      wall: 'B',
      widthMm: 800,
      reduced: false,
    });
  });
});

describe('layoutRoom reduction and skipping', () => {
  it('reduces the width to the minimum when the default fits nowhere', () => {
    const result = layout(
      { lengthM: 0.9, widthM: 0.9, heightM: 2.7 },
      set('DOOR_INTERIOR'),
    );
    expect(result.openings[0]).toMatchObject({
      wall: 'A',
      offsetMm: 100,
      widthMm: 600,
      reduced: true,
    });
  });

  it('reduces the height to the minimum under a low ceiling', () => {
    const result = layout(
      { lengthM: 4, widthM: 3.5, heightM: 2 },
      set('DOOR_INTERIOR', 'WINDOW'),
    );
    expect(result.openings[0]).toMatchObject({ heightMm: 1900, reduced: true });
    expect(result.openings[1]).toMatchObject({ heightMm: 900, reduced: true });
  });

  it('skips an opening with NO_SPACE and leaves its place free', () => {
    const result = layout(
      { lengthM: 0.5, widthM: 0.5, heightM: 2.7 },
      set('DOOR_INTERIOR'),
    );
    expect(result.openings).toEqual([]);
    expect(result.skipped).toEqual([
      {
        clientId: 'DOOR_INTERIOR:1',
        typeId: typeOf('DOOR_INTERIOR').id,
        kind: 'DOOR_INTERIOR',
        reason: 'NO_SPACE',
      },
    ]);
  });

  it('skips an opening with TOO_LOW when even the minimum does not fit', () => {
    const result = layout(
      { lengthM: 4, widthM: 3.5, heightM: 1.9 },
      set('DOOR_INTERIOR', 'DOOR_SLIDING'),
    );
    expect(result.openings).toEqual([]);
    expect(result.skipped.map((s) => s.reason)).toEqual(['TOO_LOW', 'TOO_LOW']);
  });

  it('does not let a skipped entry occupy space', () => {
    const result = layout(
      { lengthM: 4, widthM: 3.5, heightM: 1.9 },
      set('DOOR_INTERIOR', 'ARCH', 'WINDOW'),
    );
    expect(result.skipped.map((s) => s.kind)).toEqual([
      'DOOR_INTERIOR',
      'ARCH',
    ]);
    expect(result.openings[0]).toMatchObject({
      kind: 'WINDOW',
      offsetMm: 1300,
    });
  });
});

describe('layoutRoom invariants', () => {
  const KINDS: ElementKind[] = [
    'DOOR_INTERIOR',
    'DOOR_ENTRANCE',
    'DOOR_SLIDING',
    'WINDOW',
    'WINDOW',
    'BALCONY_BLOCK',
    'ARCH',
    'WINDOW',
  ];
  const sizes = Array.from({ length: 18 }, (_, i) => 1.2 + i * 0.4);

  it('keeps openings in bounds, apart from each other, and under the top gap', () => {
    for (const lengthM of sizes) {
      for (const widthM of sizes) {
        for (const heightM of [2.2, 2.7, 3.2]) {
          const result = layout({ lengthM, widthM, heightM }, set(...KINDS));
          const roomHeight = Math.round(heightM * 1000);
          for (const placed of result.openings) {
            const type = typeOf(placed.kind);
            const constraints = type.constraints;
            expect(placed.offsetMm).toBeGreaterThanOrEqual(
              constraints?.minCornerOffsetMm ?? 0,
            );
            expect(
              placed.offsetMm +
                placed.widthMm +
                (constraints?.minCornerOffsetMm ?? 0),
            ).toBeLessThanOrEqual(result.walls[placed.wall].lengthMm);
            expect(placed.bottomMm + placed.heightMm).toBeLessThanOrEqual(
              roomHeight - (constraints?.minTopGapMm ?? 0),
            );
          }
          for (const wall of ['A', 'B', 'C', 'D'] as const) {
            const onWall = result.openings
              .filter((o) => o.wall === wall)
              .sort((a, b) => a.offsetMm - b.offsetMm);
            for (let i = 1; i < onWall.length; i++) {
              const previous = onWall[i - 1] as PlacedOpening;
              const current = onWall[i] as PlacedOpening;
              expect(
                current.offsetMm - (previous.offsetMm + previous.widthMm),
              ).toBeGreaterThanOrEqual(300);
            }
          }
          expect(result.openings.length + result.skipped.length).toBe(
            KINDS.length,
          );
        }
      }
    }
  });

  it('does not move earlier openings when an entry is appended', () => {
    const rooms: Room[] = [
      BEDROOM,
      { lengthM: 2.4, widthM: 1.6, heightM: 2.2 },
      { lengthM: 6, widthM: 5, heightM: 3 },
    ];
    for (const room of rooms) {
      const elements = set(...KINDS);
      for (let size = 0; size < elements.length; size++) {
        const shorter = layout(room, elements.slice(0, size));
        const longer = layout(room, elements.slice(0, size + 1));
        expect(longer.openings.slice(0, shorter.openings.length)).toEqual(
          shorter.openings,
        );
        expect(longer.skipped.slice(0, shorter.skipped.length)).toEqual(
          shorter.skipped,
        );
      }
    }
  });
});

describe('layoutRoom derived finishes', () => {
  it('breaks the floor skirting only at doors, arches and balcony blocks', () => {
    const result = layout(
      BEDROOM,
      set('DOOR_INTERIOR', 'WINDOW', 'SKIRTING_FLOOR'),
    );
    expect(result.skirting.floor).toEqual({
      typeId: typeOf('SKIRTING_FLOOR').id,
      heightMm: 60,
      depthMm: 15,
      runs: [
        { wall: 'A', fromMm: 0, toMm: 100 },
        { wall: 'A', fromMm: 900, toMm: 3500 },
        { wall: 'B', fromMm: 0, toMm: 4000 },
        { wall: 'C', fromMm: 0, toMm: 3500 },
        { wall: 'D', fromMm: 0, toMm: 4000 },
      ],
    });
  });

  it('breaks the floor skirting at an arch and a balcony block', () => {
    const result = layout(
      BEDROOM,
      set('ARCH', 'BALCONY_BLOCK', 'SKIRTING_FLOOR'),
    );
    const runsOnA = result.skirting.floor?.runs.filter((r) => r.wall === 'A');
    expect(runsOnA).toEqual([
      { wall: 'A', fromMm: 0, toMm: 300 },
      { wall: 'A', fromMm: 1300, toMm: 1600 },
      { wall: 'A', fromMm: 3100, toMm: 3500 },
    ]);
  });

  it('runs the ceiling skirting along the whole perimeter', () => {
    const result = layout(BEDROOM, set('DOOR_INTERIOR', 'SKIRTING_CEILING'));
    expect(result.skirting.ceiling).toEqual({
      typeId: typeOf('SKIRTING_CEILING').id,
      heightMm: 50,
      depthMm: 30,
      runs: [
        { wall: 'A', fromMm: 0, toMm: 3500 },
        { wall: 'B', fromMm: 0, toMm: 4000 },
        { wall: 'C', fromMm: 0, toMm: 3500 },
        { wall: 'D', fromMm: 0, toMm: 4000 },
      ],
    });
  });

  it('has no skirting without a skirting entry', () => {
    const result = layout(BEDROOM, set('DOOR_INTERIOR'));
    expect(result.skirting).toEqual({ floor: null, ceiling: null });
  });

  it('adds casing to doors and sills to windows and balcony blocks', () => {
    const result = layout(
      BEDROOM,
      set(
        'DOOR_INTERIOR',
        'WINDOW',
        'BALCONY_BLOCK',
        'ARCH',
        'CASING',
        'WINDOW_SILL',
      ),
    );
    const byKind = (kind: ElementKind) =>
      result.openings.find((o) => o.kind === kind);
    expect(byKind('DOOR_INTERIOR')).toMatchObject({
      casing: { widthMm: 70, depthMm: 10 },
      sill: null,
    });
    expect(byKind('WINDOW')).toMatchObject({
      casing: null,
      sill: { depthMm: 250, thicknessMm: 30 },
    });
    expect(byKind('BALCONY_BLOCK')).toMatchObject({
      casing: null,
      sill: { depthMm: 250, thicknessMm: 30 },
    });
    expect(byKind('ARCH')).toMatchObject({ casing: null, sill: null });
  });

  it('adds no casing or sill without the finish entries', () => {
    const result = layout(BEDROOM, set('DOOR_INTERIOR', 'WINDOW'));
    expect(result.openings.map((o) => [o.casing, o.sill])).toEqual([
      [null, null],
      [null, null],
    ]);
  });
});
