import type { ElementConstraints, Wall } from '../schemas';

export type Obstacle = { from: number; to: number; gap: number };

export type OpeningSpan = { wall: Wall; fromMm: number; toMm: number };

export type FreeSpan = Pick<OpeningSpan, 'fromMm' | 'toMm'>;

export const NO_CONSTRAINTS: ElementConstraints = {
  minCornerOffsetMm: 0,
  minGapMm: 0,
  minTopGapMm: 0,
};

export function freeSpans(
  wallLength: number,
  obstacles: readonly Obstacle[],
  constraints: ElementConstraints,
): FreeSpan[] {
  const blocked = obstacles
    .map((obstacle) => {
      const gap = Math.max(constraints.minGapMm, obstacle.gap);
      return { fromMm: obstacle.from - gap, toMm: obstacle.to + gap };
    })
    .sort((a, b) => a.fromMm - b.fromMm);
  const end = wallLength - constraints.minCornerOffsetMm;
  const free: FreeSpan[] = [];
  let cursor = constraints.minCornerOffsetMm;
  for (const span of blocked) {
    const toMm = Math.min(span.fromMm, end);
    if (toMm > cursor) {
      free.push({ fromMm: cursor, toMm });
    }
    cursor = Math.max(cursor, span.toMm);
  }
  if (end > cursor) {
    free.push({ fromMm: cursor, toMm: end });
  }
  return free;
}

export const holds = (
  spans: readonly FreeSpan[],
  offset: number,
  width: number,
): boolean =>
  spans.some((span) => offset >= span.fromMm && offset + width <= span.toMm);

export function nearestFreeOffset(
  spans: readonly FreeSpan[],
  target: number,
  width: number,
): number | null {
  const reachable = spans
    .filter((span) => span.toMm - span.fromMm >= width)
    .map((span) => Math.min(Math.max(target, span.fromMm), span.toMm - width));
  reachable.sort(
    (a, b) => Math.abs(a - target) - Math.abs(b - target) || a - b,
  );
  return reachable[0] ?? null;
}
