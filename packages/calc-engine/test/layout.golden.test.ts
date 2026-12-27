import { describe, expect, it } from 'vitest';
import { layoutRoom } from '../src';
import golden from './fixtures/layout-0.11.0.json';
import { digest, encodeLayout, goldenCases } from './support/layout-golden';

describe('layoutRoom without placement, size and swing', () => {
  const layouts = goldenCases().map(({ key, input }) => ({
    key,
    layout: layoutRoom(input),
  }));

  it('places and skips exactly as 0.11.0 did', () => {
    const cases = Object.fromEntries(
      layouts.map(({ key, layout }) => [key, encodeLayout(layout)]),
    );
    expect(cases).toEqual(golden.cases);
  });

  it('matches the whole 0.11.0 output apart from swing', () => {
    expect(digest(layouts.map(({ layout }) => layout))).toBe(golden.digest);
  });
});
