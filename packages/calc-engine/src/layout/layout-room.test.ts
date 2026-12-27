import { describe, expect, it } from 'vitest';
import type { ElementKind, PlacedOpening, RoomElement } from '../schemas';
import {
  CATALOG,
  entry,
  mixedGapCatalog,
  pinned,
  randomElements,
  randomRoom,
  seeded,
  typeOf,
} from './fixtures';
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

  it('keeps the middle of wall B for the first window even when it is skipped', () => {
    const tall = {
      ...typeOf('WINDOW'),
      id: '00000000-0000-4000-8000-000000000099',
      bottomMm: 2000,
    };
    const result = layoutRoom({
      room: BEDROOM,
      elements: [
        { ...entry('WINDOW', 1), typeId: tall.id },
        entry('WINDOW', 2),
      ],
      catalog: { ...CATALOG, types: [...CATALOG.types, tall] },
    });
    expect(result.skipped.map((s) => s.reason)).toEqual(['TOO_LOW']);
    expect(result.openings[0]).toMatchObject({ wall: 'A', offsetMm: 1050 });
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

  it.each([
    [
      0,
      [
        [0, 1000],
        [2400, 4000],
      ],
    ],
    [
      59,
      [
        [0, 1000],
        [2400, 4000],
      ],
    ],
    [60, [[0, 4000]]],
  ])(
    'breaks the floor skirting at a window %i mm above the floor only when it is lower than the skirting',
    (bottomMm, runs) => {
      const result = layout(BEDROOM, [
        pinned('WINDOW', 1, 'B', 1000, { bottomMm }),
        entry('SKIRTING_FLOOR', 2),
      ]);
      expect(
        result.skirting.floor?.runs
          .filter((run) => run.wall === 'B')
          .map((run) => [run.fromMm, run.toMm]),
      ).toEqual(runs);
    },
  );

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

const places = (room: Room, elements: RoomElement[]) =>
  layout(room, elements).openings.map((o) => [o.clientId, o.wall, o.offsetMm]);

describe('layoutRoom pinned openings', () => {
  it('keeps a free place and lays the automatic ones around it', () => {
    const result = layout(BEDROOM, [
      entry('DOOR_INTERIOR', 1),
      pinned('DOOR_INTERIOR', 2, 'A', 100),
    ]);
    expect(result.openings.map((o) => [o.clientId, o.offsetMm])).toEqual([
      ['DOOR_INTERIOR:1', 1200],
      ['DOOR_INTERIOR:2', 100],
    ]);
  });

  it('moves a conflicting one to the nearest free place of its wall', () => {
    expect(
      places(BEDROOM, [
        pinned('DOOR_INTERIOR', 1, 'A', 500),
        pinned('DOOR_INTERIOR', 2, 'A', 600),
      ]),
    ).toEqual([
      ['DOOR_INTERIOR:1', 'A', 500],
      ['DOOR_INTERIOR:2', 'A', 1600],
    ]);
  });

  it('serves every free requested place before moving the others', () => {
    const result = layout(BEDROOM, [
      pinned('DOOR_INTERIOR', 1, 'A', 500),
      pinned('DOOR_INTERIOR', 2, 'A', 600),
      pinned('DOOR_INTERIOR', 3, 'A', 1700),
    ]);
    expect(
      result.openings.map((o) => [o.offsetMm, o.widthMm, o.reduced]),
    ).toEqual([
      [500, 800, false],
      [2800, 600, true],
      [1700, 800, false],
    ]);
  });

  it('takes the smaller offset when two places are equally near', () => {
    expect(
      places(BEDROOM, [
        pinned('DOOR_INTERIOR', 1, 'A', 1350),
        pinned('DOOR_INTERIOR', 2, 'A', 1350),
      ])[1],
    ).toEqual(['DOOR_INTERIOR:2', 'A', 250]);
  });

  it('pulls a place beyond the corner back onto the wall', () => {
    expect(places(BEDROOM, [pinned('DOOR_INTERIOR', 1, 'C', 9000)])[0]).toEqual(
      ['DOOR_INTERIOR:1', 'C', 2600],
    );
  });

  it('never moves to another wall', () => {
    const result = layout({ lengthM: 4, widthM: 0.7, heightM: 2.7 }, [
      pinned('DOOR_INTERIOR', 1, 'A', 100),
    ]);
    expect(result.openings).toEqual([]);
    expect(result.skipped.map((s) => s.reason)).toEqual(['NO_SPACE']);
  });

  it('reduces one without a size to the minimum width on its wall', () => {
    const result = layout({ lengthM: 4, widthM: 0.9, heightM: 2.7 }, [
      pinned('DOOR_INTERIOR', 1, 'A', 100),
    ]);
    expect(result.openings[0]).toMatchObject({
      wall: 'A',
      offsetMm: 100,
      widthMm: 600,
      reduced: true,
    });
  });

  it('takes the sill height from the placement for windows only', () => {
    const result = layout(BEDROOM, [
      pinned('WINDOW', 1, 'B', 500, { bottomMm: 400 }),
      pinned('DOOR_INTERIOR', 2, 'A', 100, { bottomMm: 400 }),
      pinned('ARCH', 3, 'C', 500, { bottomMm: 400 }),
    ]);
    expect(result.openings.map((o) => o.bottomMm)).toEqual([400, 0, 0]);
  });

  it('skips a window raised too high', () => {
    const result = layout(BEDROOM, [
      pinned('WINDOW', 1, 'B', 500, { bottomMm: 1800 }),
    ]);
    expect(result.skipped.map((s) => s.reason)).toEqual(['TOO_LOW']);
  });

  it('returns to the same place after the room shrinks and grows back', () => {
    const elements = [
      pinned('DOOR_INTERIOR', 1, 'A', 2500),
      pinned('WINDOW', 2, 'B', 2300, {
        size: { widthMm: 1600, heightMm: 1500 },
      }),
      entry('ARCH', 3),
    ];
    const original = structuredClone(elements);
    const before = layout(BEDROOM, elements);
    const shrunk = layout(
      { lengthM: 1.5, widthM: 1.5, heightM: 2.7 },
      elements,
    );
    expect(shrunk).not.toEqual(before);
    expect(layout(BEDROOM, elements)).toEqual(before);
    expect(elements).toEqual(original);
  });
});

describe('layoutRoom own size', () => {
  const sized = (widthMm: number, heightMm: number): RoomElement => ({
    ...entry('DOOR_INTERIOR', 1),
    size: { widthMm, heightMm },
  });

  it('is clamped to the limits of the type and is not a reduction', () => {
    expect(layout(BEDROOM, [sized(5000, 100)]).openings[0]).toMatchObject({
      widthMm: 1000,
      heightMm: 1900,
      reduced: false,
    });
  });

  it('is never reduced to fit the walls', () => {
    const room = { lengthM: 0.9, widthM: 0.9, heightM: 2.7 };
    const { placement } = pinned('DOOR_INTERIOR', 1, 'A', 100);
    for (const element of [
      sized(800, 2000),
      { ...sized(800, 2000), placement },
    ]) {
      const result = layout(room, [element]);
      expect(result.openings).toEqual([]);
      expect(result.skipped.map((s) => s.reason)).toEqual(['NO_SPACE']);
    }
  });

  it('is skipped as TOO_LOW and takes no space', () => {
    const room = { lengthM: 4, widthM: 3.5, heightM: 2 };
    const result = layout(room, [
      {
        ...pinned('DOOR_INTERIOR', 1, 'A', 100),
        size: { widthMm: 800, heightMm: 2000 },
      },
      pinned('DOOR_INTERIOR', 2, 'A', 100),
    ]);
    expect(result.skipped).toMatchObject([
      { clientId: 'DOOR_INTERIOR:1', reason: 'TOO_LOW' },
    ]);
    expect(result.openings[0]).toMatchObject({
      offsetMm: 100,
      heightMm: 1900,
      reduced: true,
    });
  });
});

describe('layoutRoom swing', () => {
  it('opens left and inwards by default and has none for windows and arches', () => {
    const result = layout(
      BEDROOM,
      set('DOOR_INTERIOR', 'WINDOW', 'ARCH', 'DOOR_SLIDING', 'BALCONY_BLOCK'),
    );
    const left = { side: 'LEFT', opens: 'IN' };
    expect(result.openings.map((o) => o.swing)).toEqual([
      left,
      null,
      null,
      left,
      left,
    ]);
  });

  it('keeps the chosen one', () => {
    const swing = { side: 'RIGHT', opens: 'OUT' } as const;
    const result = layout(BEDROOM, [
      { ...entry('DOOR_INTERIOR', 1), swing },
      { ...entry('WINDOW', 2), swing },
    ]);
    expect(result.openings.map((o) => o.swing)).toEqual([swing, null]);
  });

  it('ignores placement, size and swing on finishes', () => {
    const plain = set('DOOR_INTERIOR', 'CASING', 'SKIRTING_FLOOR');
    const changed = plain.map((element, index) =>
      index === 0
        ? element
        : {
            ...element,
            placement: { wall: 'A' as const, offsetMm: 0, bottomMm: 0 },
            size: { widthMm: 3000, heightMm: 3000 },
            swing: { side: 'RIGHT' as const, opens: 'OUT' as const },
          },
    );
    expect(layout(BEDROOM, changed)).toEqual(layout(BEDROOM, plain));
  });
});

describe('layoutRoom with random placements and sizes', () => {
  it.each([
    ['equal gaps', CATALOG],
    ['mixed gaps', mixedGapCatalog()],
  ])('keeps every invariant with %s', (_, catalog) => {
    const random = seeded(8);
    for (let run = 0; run < 1500; run++) {
      const room = randomRoom(random);
      const elements = randomElements(random);
      const original = structuredClone(elements);
      const result = layoutRoom({ room, elements, catalog });
      const constraintsOf = (typeId: string) => {
        const found = catalog.types.find((t) => t.id === typeId)?.constraints;
        if (!found) {
          throw new Error(typeId);
        }
        return found;
      };
      for (const placed of result.openings) {
        const { minCornerOffsetMm, minTopGapMm } = constraintsOf(placed.typeId);
        expect(placed.offsetMm).toBeGreaterThanOrEqual(minCornerOffsetMm);
        expect(
          placed.offsetMm + placed.widthMm + minCornerOffsetMm,
        ).toBeLessThanOrEqual(result.walls[placed.wall].lengthMm);
        expect(placed.bottomMm + placed.heightMm).toBeLessThanOrEqual(
          Math.round(room.heightM * 1000) - minTopGapMm,
        );
        for (const other of result.openings) {
          if (other === placed || other.wall !== placed.wall) {
            continue;
          }
          const gap = Math.max(
            constraintsOf(placed.typeId).minGapMm,
            constraintsOf(other.typeId).minGapMm,
          );
          expect(
            Math.max(
              other.offsetMm - placed.offsetMm - placed.widthMm,
              placed.offsetMm - other.offsetMm - other.widthMm,
            ),
          ).toBeGreaterThanOrEqual(gap);
        }
      }
      const ids = elements.map((e) => e.clientId);
      const placedIds = result.openings.map((o) => o.clientId);
      const skippedIds = result.skipped.map((s) => s.clientId);
      expect([...placedIds, ...skippedIds].sort()).toEqual([...ids].sort());
      expect(placedIds).toEqual(ids.filter((id) => placedIds.includes(id)));
      expect(skippedIds).toEqual(ids.filter((id) => skippedIds.includes(id)));
      expect(elements).toEqual(original);
    }
  });
});
