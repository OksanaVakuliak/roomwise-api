import type {
  ElementCatalog,
  ElementKind,
  ElementType,
  RoomElement,
  Wall,
} from '../schemas';

const range = (min: number, def: number, max: number) => ({
  min,
  default: def,
  max,
});

const opening = (
  kind: ElementKind,
  width: [number, number, number],
  height: [number, number, number],
  depthMm: number,
  bottomMm: number,
  minCornerOffsetMm: number,
) => ({
  kind,
  widthMm: range(...width),
  heightMm: range(...height),
  depthMm,
  bottomMm,
  constraints: { minCornerOffsetMm, minGapMm: 300, minTopGapMm: 100 },
});

const finish = (
  kind: ElementKind,
  width: [number, number, number],
  height: [number, number, number],
  depthMm: number,
) => ({
  kind,
  widthMm: range(...width),
  heightMm: range(...height),
  depthMm,
  bottomMm: 0,
  constraints: null,
});

const SEED = [
  opening('DOOR_INTERIOR', [600, 800, 1000], [1900, 2000, 2200], 40, 0, 100),
  opening('DOOR_ENTRANCE', [800, 900, 1100], [1950, 2050, 2200], 70, 0, 100),
  opening('DOOR_SLIDING', [600, 800, 1200], [1900, 2000, 2200], 40, 0, 100),
  opening('WINDOW', [600, 1400, 2400], [900, 1500, 1800], 70, 850, 300),
  opening('BALCONY_BLOCK', [1300, 1500, 2200], [2000, 2100, 2200], 70, 0, 300),
  opening('ARCH', [700, 1000, 1600], [2000, 2100, 2300], 0, 0, 300),
  finish('SKIRTING_FLOOR', [40, 60, 120], [40, 60, 120], 15),
  finish('SKIRTING_CEILING', [30, 50, 120], [30, 50, 120], 30),
  finish('CASING', [50, 70, 100], [50, 70, 100], 10),
  finish('WINDOW_SILL', [100, 1000, 3000], [20, 30, 50], 250),
];

const uuid = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

export const TYPES: ElementType[] = SEED.map((seed, index) => ({
  id: uuid(index + 1),
  name: { uk: seed.kind, en: seed.kind },
  ...seed,
}));

export const typeOf = (kind: ElementKind): ElementType => {
  const type = TYPES.find((candidate) => candidate.kind === kind);
  if (!type) {
    throw new Error(kind);
  }
  return type;
};

const item = (kind: ElementKind, quantity = 1) => ({
  elementTypeId: typeOf(kind).id,
  quantity,
});

const LIVING_SET = [
  item('DOOR_INTERIOR'),
  item('WINDOW'),
  item('SKIRTING_FLOOR'),
  item('SKIRTING_CEILING'),
  item('CASING'),
  item('WINDOW_SILL'),
];

export const CATALOG: ElementCatalog = {
  version: 'test',
  settings: { wallThicknessMm: 120 },
  types: TYPES,
  defaultSets: [
    { roomTypeCode: 'LIVING_ROOM', items: LIVING_SET },
    { roomTypeCode: 'BEDROOM', items: LIVING_SET },
    { roomTypeCode: 'KITCHEN', items: LIVING_SET },
    { roomTypeCode: 'KITCHEN_LIVING', items: LIVING_SET },
    {
      roomTypeCode: 'BATHROOM',
      items: [item('DOOR_INTERIOR'), item('CASING')],
    },
    {
      roomTypeCode: 'HALLWAY',
      items: [
        item('DOOR_INTERIOR'),
        item('SKIRTING_FLOOR'),
        item('SKIRTING_CEILING'),
        item('CASING'),
      ],
    },
    {
      roomTypeCode: 'STORAGE',
      items: [item('DOOR_INTERIOR'), item('CASING')],
    },
  ],
};

export const entry = (kind: ElementKind, n: number): RoomElement => ({
  clientId: `${kind}:${n}`,
  typeId: typeOf(kind).id,
  origin: 'ADDED',
});

export const pinned = (
  kind: ElementKind,
  n: number,
  wall: Wall,
  offsetMm: number,
  extra: { bottomMm?: number; size?: RoomElement['size'] } = {},
): RoomElement => ({
  ...entry(kind, n),
  placement: {
    wall,
    offsetMm,
    bottomMm: extra.bottomMm ?? typeOf(kind).bottomMm,
  },
  ...(extra.size ? { size: extra.size } : {}),
});

export const withGaps = (
  gaps: Partial<Record<ElementKind, number>>,
): ElementCatalog => ({
  ...CATALOG,
  types: TYPES.map((type) => {
    const gap = gaps[type.kind];
    return gap === undefined || !type.constraints
      ? type
      : { ...type, constraints: { ...type.constraints, minGapMm: gap } };
  }),
});

export const mixedGapCatalog = (): ElementCatalog =>
  withGaps({
    DOOR_INTERIOR: 50,
    DOOR_SLIDING: 0,
    WINDOW: 500,
    ARCH: 900,
    BALCONY_BLOCK: 200,
  });

export const seeded = (seed: number) => {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
};

const between = (random: () => number, min: number, max: number) =>
  min + Math.floor(random() * (max - min + 1));

const pick = <T>(random: () => number, values: readonly T[]): T =>
  values[between(random, 0, values.length - 1)] as T;

const OPENINGS: readonly ElementKind[] = [
  'DOOR_INTERIOR',
  'DOOR_ENTRANCE',
  'DOOR_SLIDING',
  'WINDOW',
  'BALCONY_BLOCK',
  'ARCH',
];

export const WALLS: readonly Wall[] = ['A', 'B', 'C', 'D'];

export const randomRoom = (random: () => number) => ({
  lengthM: between(random, 12, 80) / 10,
  widthM: between(random, 12, 80) / 10,
  heightM: between(random, 20, 32) / 10,
});

export const randomElements = (random: () => number): RoomElement[] =>
  Array.from({ length: between(random, 1, 10) }, (_, index) => {
    const kind = pick(random, OPENINGS);
    const element = entry(kind, index + 1);
    if (random() < 0.7) {
      element.placement = {
        wall: pick(random, WALLS),
        offsetMm: between(random, 0, 7000),
        bottomMm: between(random, 0, 1200),
      };
    }
    if (random() < 0.4) {
      element.size = {
        widthMm: between(random, 300, 2600),
        heightMm: between(random, 700, 2400),
      };
    }
    return element;
  });
