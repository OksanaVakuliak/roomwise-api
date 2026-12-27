import { describe, expect, it } from 'vitest';
import {
  type ElementKind,
  layoutRoom,
  RoomLayoutSchema,
  type Wall,
} from '../src';
import { CATALOG, entry } from '../src/layout/fixtures';

const ELEMENT_COUNT = 40;
const BUDGET_MS = 1;
const WARM_UP_RUNS = 200;
const MEASURED_RUNS = 500;

const KINDS: ElementKind[] = [
  'DOOR_INTERIOR',
  'WINDOW',
  'DOOR_SLIDING',
  'ARCH',
  'BALCONY_BLOCK',
  'DOOR_ENTRANCE',
  'CASING',
  'WINDOW_SILL',
  'SKIRTING_FLOOR',
  'SKIRTING_CEILING',
];

const input = {
  room: { lengthM: 9, widthM: 7, heightM: 3 },
  elements: Array.from({ length: ELEMENT_COUNT }, (_, index) =>
    entry(KINDS[index % KINDS.length], index + 1),
  ),
  catalog: CATALOG,
};

const WALLS: Wall[] = ['A', 'B', 'C', 'D'];

const pinnedInput = {
  ...input,
  elements: input.elements.map((element, index) =>
    index % 2 === 0
      ? {
          ...element,
          placement: {
            wall: WALLS[index % WALLS.length],
            offsetMm: (index % 5) * 400,
            bottomMm: 800,
          },
          size: { widthMm: 900, heightMm: 1900 },
        }
      : element,
  ),
};

const median = (values: number[]) =>
  [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

const medianDuration = (target: typeof input) => {
  for (let run = 0; run < WARM_UP_RUNS; run += 1) {
    layoutRoom(target);
  }
  const durations = Array.from({ length: MEASURED_RUNS }, () => {
    const start = performance.now();
    layoutRoom(target);
    return performance.now() - start;
  });
  return median(durations);
};

describe('layoutRoom performance', () => {
  it('lays out every element, placing some openings and skipping the rest', () => {
    const result = RoomLayoutSchema.parse(layoutRoom(input));
    expect(result.openings.length).toBeGreaterThan(0);
    expect(result.skipped.length).toBeGreaterThan(0);
  });

  it(`lays out a room with ${ELEMENT_COUNT} elements in under ${BUDGET_MS} ms`, () => {
    expect(medianDuration(input)).toBeLessThan(BUDGET_MS);
  });

  it(`lays out ${ELEMENT_COUNT} elements, half of them pinned and sized, in under ${BUDGET_MS} ms`, () => {
    const result = RoomLayoutSchema.parse(layoutRoom(pinnedInput));
    expect(result.openings.length).toBeGreaterThan(0);
    expect(result.skipped.length).toBeGreaterThan(0);
    expect(medianDuration(pinnedInput)).toBeLessThan(BUDGET_MS);
  });
});
