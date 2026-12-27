import type { ElementKind, RoomElement, RoomLayout } from '../../src';
import { CATALOG, entry } from '../../src/layout/fixtures';

const SIDES_M = [1.2, 1.8, 2.4, 3, 3.8, 5, 6.5, 8];
const HEIGHTS_M = [1.9, 2, 2.2, 2.7];

const SETS: ElementKind[][] = [
  ['DOOR_INTERIOR', 'WINDOW', 'SKIRTING_FLOOR', 'CASING', 'WINDOW_SILL'],
  [
    'WINDOW',
    'DOOR_ENTRANCE',
    'BALCONY_BLOCK',
    'DOOR_INTERIOR',
    'ARCH',
    'WINDOW',
    'DOOR_SLIDING',
    'DOOR_INTERIOR',
    'SKIRTING_CEILING',
  ],
];

const elementsOf = (kinds: ElementKind[]): RoomElement[] =>
  kinds.map((kind, index) => entry(kind, index + 1));

export const goldenCases = () =>
  SETS.flatMap((kinds, setIndex) =>
    HEIGHTS_M.flatMap((heightM) =>
      SIDES_M.flatMap((lengthM) =>
        SIDES_M.map((widthM) => ({
          key: `${setIndex}:${lengthM}x${widthM}x${heightM}`,
          input: {
            room: { lengthM, widthM, heightM },
            elements: elementsOf(kinds),
            catalog: CATALOG,
          },
        })),
      ),
    ),
  );

const indexOf = (clientId: string) => clientId.split(':')[1];

export const encodeLayout = (layout: RoomLayout): string =>
  [
    ...layout.openings.map(
      (o) =>
        `${indexOf(o.clientId)}${o.wall}${o.offsetMm},${o.bottomMm},${o.widthMm},${o.heightMm}${o.reduced ? 'r' : ''}`,
    ),
    ...layout.skipped.map((s) => `${indexOf(s.clientId)}!${s.reason[0]}`),
  ].join(' ');

export const digest = (layouts: RoomLayout[]): number => {
  const text = JSON.stringify(layouts, (key, value) =>
    key === 'swing' ? undefined : value,
  );
  let hash = 2166136261;
  for (let index = 0; index < text.length; index++) {
    hash = Math.imul(hash ^ text.charCodeAt(index), 16777619) >>> 0;
  }
  return hash;
};
