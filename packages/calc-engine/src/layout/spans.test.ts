import { describe, expect, it } from 'vitest';
import type { ElementKind, ElementType, RoomElement, Wall } from '../schemas';
import {
  CATALOG,
  entry,
  pinned,
  randomElements,
  randomRoom,
  seeded,
  typeOf,
  WALLS,
  withGaps,
} from './fixtures';
import { layoutRoom } from './layout-room';
import { nearestOffset, type OpeningSpan, openingSpans } from './spans';

const BEDROOM = { lengthM: 4, widthM: 3.5, heightM: 2.7 };

const spansOf = (
  elements: RoomElement[],
  clientId: string,
  room = BEDROOM,
  catalog = CATALOG,
) => openingSpans({ room, elements, catalog, clientId });

const onWall = (spans: OpeningSpan[], wall: Wall) =>
  spans.filter((s) => s.wall === wall).map((s) => [s.fromMm, s.toMm]);

const span = (wall: Wall, fromMm: number, toMm: number): OpeningSpan => ({
  wall,
  fromMm,
  toMm,
});

describe('openingSpans', () => {
  it('gives every empty wall without the corner offsets, the own opening aside', () => {
    expect(spansOf([entry('DOOR_INTERIOR', 1)], 'DOOR_INTERIOR:1')).toEqual([
      span('A', 100, 3400),
      span('B', 100, 3900),
      span('C', 100, 3400),
      span('D', 100, 3900),
    ]);
  });

  it('cuts out the neighbours, ordered by wall and then by distance', () => {
    const elements = [entry('DOOR_INTERIOR', 1), entry('WINDOW', 2)];
    expect(spansOf(elements, 'DOOR_INTERIOR:1')).toEqual([
      span('A', 100, 3400),
      span('B', 100, 1000),
      span('B', 3000, 3900),
      span('C', 100, 3400),
      span('D', 100, 3900),
    ]);
    expect(onWall(spansOf(elements, 'WINDOW:2'), 'A')).toEqual([[1200, 3200]]);
  });

  it('keeps automatic neighbours where they are shown', () => {
    const elements = [entry('DOOR_INTERIOR', 1), entry('DOOR_INTERIOR', 2)];
    expect(onWall(spansOf(elements, 'DOOR_INTERIOR:1'), 'A')).toEqual([
      [100, 900],
      [2300, 3400],
    ]);
  });

  it('keeps the larger of the two gaps to each neighbour', () => {
    const catalog = withGaps({ DOOR_INTERIOR: 100, ARCH: 900 });
    const room = { lengthM: 4, widthM: 6, heightM: 2.7 };
    const elements = [
      pinned('DOOR_SLIDING', 1, 'A', 1200),
      pinned('ARCH', 2, 'A', 4400),
      entry('DOOR_INTERIOR', 3),
    ];
    const gaps = (clientId: string, set: RoomElement[]) =>
      onWall(spansOf(set, clientId, room, catalog), 'A');
    expect(gaps('DOOR_INTERIOR:3', elements)).toEqual([
      [100, 900],
      [2300, 3500],
    ]);
    expect(gaps('DOOR_SLIDING:1', elements.slice(0, 2))).toEqual([[100, 3500]]);
  });

  it('omits gaps narrower than the minimum width of the type', () => {
    const elements = [
      pinned('DOOR_INTERIOR', 1, 'A', 800),
      entry('DOOR_INTERIOR', 2),
    ];
    expect(onWall(spansOf(elements, 'DOOR_INTERIOR:2'), 'A')).toEqual([
      [1900, 3400],
    ]);
  });

  it('gives the gaps of a skipped opening too', () => {
    const elements = [
      pinned('DOOR_INTERIOR', 1, 'A', 100, {
        size: { widthMm: 1000, heightMm: 2000 },
      }),
    ];
    const room = { lengthM: 4, widthM: 1, heightM: 2.7 };
    expect(layoutRoom({ room, elements, catalog: CATALOG }).openings).toEqual(
      [],
    );
    expect(spansOf(elements, 'DOOR_INTERIOR:1', room)).toEqual([
      span('A', 100, 900),
      span('B', 100, 3900),
      span('C', 100, 900),
      span('D', 100, 3900),
    ]);
  });

  it('is empty for an unknown entry, an unknown type and a finish', () => {
    const unknown = {
      ...entry('DOOR_INTERIOR', 2),
      typeId: '00000000-0000-4000-8000-000000000999',
    };
    const elements = [entry('DOOR_INTERIOR', 1), unknown, entry('CASING', 3)];
    expect(spansOf(elements, 'nobody')).toEqual([]);
    expect(spansOf(elements, 'DOOR_INTERIOR:2')).toEqual([]);
    expect(spansOf(elements, 'CASING:3')).toEqual([]);
  });
});

describe('nearestOffset', () => {
  const spans = [span('A', 100, 1000), span('A', 2000, 3400)];
  const near = (offsetMm: number, widthMm = 800, wall: Wall = 'A') =>
    nearestOffset(spans, { wall, offsetMm, widthMm });

  it('keeps a target that lies in a gap', () => {
    expect(near(150)).toBe(150);
    expect(near(2500)).toBe(2500);
  });

  it('snaps a target between gaps to the nearer one', () => {
    expect(near(900)).toBe(200);
    expect(near(1500)).toBe(2000);
  });

  it('pulls a target beyond a corner back', () => {
    expect(near(-500)).toBe(100);
    expect(near(5000)).toBe(2600);
  });

  it('takes the smaller offset at equal distance, whatever the span order', () => {
    expect(near(1100)).toBe(200);
    expect(
      nearestOffset([...spans].reverse(), {
        wall: 'A',
        offsetMm: 1100,
        widthMm: 800,
      }),
    ).toBe(200);
  });

  it('is null when the width fits no gap of the wall', () => {
    expect(near(100, 1500)).toBeNull();
    expect(near(100, 800, 'B')).toBeNull();
  });

  it('accepts a gap of exactly the width', () => {
    expect(near(0, 1400)).toBe(2000);
  });
});

describe('nearestOffset written into the placement', () => {
  const clamp = (value: number, range: ElementType['widthMm']) =>
    Math.min(Math.max(value, range.min), range.max);
  const kindOf = (element: RoomElement) =>
    element.clientId.split(':')[0] as ElementKind;

  it.each([
    ['equal gaps', CATALOG],
    [
      'mixed gaps',
      withGaps({ DOOR_INTERIOR: 50, WINDOW: 500, ARCH: 900, DOOR_SLIDING: 0 }),
    ],
  ])('comes back from layoutRoom with %s', (_, catalog) => {
    const random = seeded(12);
    let checked = 0;
    for (let run = 0; run < 1500; run++) {
      const room = randomRoom(random);
      const elements = randomElements(random);
      const index = Math.floor(random() * elements.length);
      const element = elements[index] as RoomElement;
      const type = typeOf(kindOf(element));
      const spans = openingSpans({
        room,
        elements,
        catalog,
        clientId: element.clientId,
      });
      const wall = WALLS[Math.floor(random() * WALLS.length)] as Wall;
      const offsetMm = Math.floor(random() * 7000);
      const find = (widthMm: number) =>
        nearestOffset(spans, { wall, offsetMm, widthMm });
      let widthMm = element.size
        ? clamp(element.size.widthMm, type.widthMm)
        : type.widthMm.default;
      let size = element.size;
      let found = find(widthMm);
      if (found === null && !size) {
        widthMm = type.widthMm.min;
        size = { widthMm, heightMm: type.heightMm.min };
        found = find(widthMm);
      }
      if (found === null) {
        continue;
      }
      const moved: RoomElement = {
        ...element,
        placement: { wall, offsetMm: found, bottomMm: type.bottomMm },
        ...(size ? { size } : {}),
      };
      const result = layoutRoom({
        room,
        elements: elements.map((other, at) => (at === index ? moved : other)),
        catalog,
      });
      const placed = result.openings.find(
        (o) => o.clientId === element.clientId,
      );
      if (!placed) {
        expect(
          result.skipped.find((s) => s.clientId === element.clientId)?.reason,
        ).toBe('TOO_LOW');
        continue;
      }
      checked++;
      expect([placed.wall, placed.offsetMm, placed.widthMm]).toEqual([
        wall,
        found,
        widthMm,
      ]);
    }
    expect(checked).toBeGreaterThan(500);
  });
});
