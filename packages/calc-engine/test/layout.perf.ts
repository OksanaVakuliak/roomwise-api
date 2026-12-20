import { describe, expect, it } from 'vitest';
import { type ElementKind, layoutRoom, RoomLayoutSchema } from '../src';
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

const median = (values: number[]) =>
  [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

describe('layoutRoom performance', () => {
  it('lays out every element, placing some openings and skipping the rest', () => {
    const result = RoomLayoutSchema.parse(layoutRoom(input));
    expect(result.openings.length).toBeGreaterThan(0);
    expect(result.skipped.length).toBeGreaterThan(0);
  });

  it(`lays out a room with ${ELEMENT_COUNT} elements in under ${BUDGET_MS} ms`, () => {
    for (let run = 0; run < WARM_UP_RUNS; run += 1) {
      layoutRoom(input);
    }
    const durations = Array.from({ length: MEASURED_RUNS }, () => {
      const start = performance.now();
      layoutRoom(input);
      return performance.now() - start;
    });
    expect(median(durations)).toBeLessThan(BUDGET_MS);
  });
});
