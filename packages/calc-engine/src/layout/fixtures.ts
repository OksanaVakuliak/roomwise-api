import type {
  ElementCatalog,
  ElementKind,
  ElementType,
  RoomElement,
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
