import { describe, expect, it } from 'vitest';
import { CATALOG, TYPES, typeOf } from '../layout/fixtures';
import { ConfigurationSchema } from './configuration';
import {
  DEFAULT_SWING,
  ElementCatalogSchema,
  ElementDefaultSetSchema,
  ElementSizeSchema,
  ElementSwingSchema,
  ElementTypeSchema,
  RoomElementSchema,
  RoomLayoutSchema,
  SnapshotElementsSchema,
} from './elements';

const door = typeOf('DOOR_INTERIOR');
const withRange = (key: 'widthMm' | 'heightMm', value: object) => ({
  ...door,
  [key]: value,
});

describe('ElementTypeSchema', () => {
  it('accepts every seed type', () => {
    for (const type of TYPES) {
      expect(ElementTypeSchema.safeParse(type).success).toBe(true);
    }
  });

  it('rejects min > default and default > max', () => {
    expect(
      ElementTypeSchema.safeParse(
        withRange('widthMm', { min: 900, default: 800, max: 1000 }),
      ).success,
    ).toBe(false);
    expect(
      ElementTypeSchema.safeParse(
        withRange('heightMm', { min: 1900, default: 2300, max: 2200 }),
      ).success,
    ).toBe(false);
  });

  it('rejects zero and negative sizes', () => {
    for (const value of [0, -10]) {
      expect(
        ElementTypeSchema.safeParse(
          withRange('widthMm', { min: value, default: 800, max: 1000 }),
        ).success,
      ).toBe(false);
    }
    expect(ElementTypeSchema.safeParse({ ...door, bottomMm: -1 }).success).toBe(
      false,
    );
    expect(
      ElementTypeSchema.safeParse({
        ...door,
        constraints: { ...door.constraints, minGapMm: -1 },
      }).success,
    ).toBe(false);
  });

  it('rejects an empty or overlong name in either language', () => {
    expect(
      ElementTypeSchema.safeParse({ ...door, name: { uk: '', en: 'Door' } })
        .success,
    ).toBe(false);
    expect(
      ElementTypeSchema.safeParse({ ...door, name: { uk: 'Двері', en: ' ' } })
        .success,
    ).toBe(false);
    expect(
      ElementTypeSchema.safeParse({
        ...door,
        name: { uk: 'x'.repeat(61), en: 'Door' },
      }).success,
    ).toBe(false);
  });

  it('rejects an element that does not fit under 4000 mm', () => {
    expect(
      ElementTypeSchema.safeParse({ ...door, bottomMm: 2200 }).success,
    ).toBe(false);
  });

  it('requires constraints for openings only', () => {
    expect(
      ElementTypeSchema.safeParse({ ...door, constraints: null }).success,
    ).toBe(false);
    expect(ElementTypeSchema.safeParse(typeOf('CASING')).success).toBe(true);
  });
});

describe('RoomElementSchema', () => {
  it('requires a uuid typeId and an origin', () => {
    const valid = { clientId: 'a', typeId: door.id, origin: 'ADDED' };
    expect(RoomElementSchema.safeParse(valid).success).toBe(true);
    expect(
      RoomElementSchema.safeParse({ ...valid, typeId: 'nope' }).success,
    ).toBe(false);
    expect(
      RoomElementSchema.safeParse({ clientId: 'a', typeId: door.id }).success,
    ).toBe(false);
  });
});

describe('RoomElementSchema size and swing', () => {
  const base = { clientId: 'a', typeId: door.id, origin: 'ADDED' };
  const size = { widthMm: 900, heightMm: 2100 };
  const swing = { side: 'RIGHT', opens: 'OUT' };
  const accepts = (extra: object) =>
    RoomElementSchema.safeParse({ ...base, ...extra }).success;

  it('accepts an entry without them, with each one and with both', () => {
    for (const extra of [{}, { size }, { swing }, { size, swing }]) {
      expect(RoomElementSchema.parse({ ...base, ...extra })).toEqual({
        ...base,
        ...extra,
      });
    }
  });

  it('rejects a zero, negative or fractional size', () => {
    for (const value of [0, -1, 900.5]) {
      expect(accepts({ size: { ...size, widthMm: value } })).toBe(false);
      expect(accepts({ size: { ...size, heightMm: value } })).toBe(false);
    }
    expect(ElementSizeSchema.safeParse({ widthMm: 900 }).success).toBe(false);
  });

  it('rejects an unknown side or direction', () => {
    expect(accepts({ swing: { ...swing, side: 'TOP' } })).toBe(false);
    expect(accepts({ swing: { ...swing, opens: 'UP' } })).toBe(false);
    expect(ElementSwingSchema.safeParse({ side: 'LEFT' }).success).toBe(false);
  });

  it('opens to the left and into the room by default', () => {
    expect(DEFAULT_SWING).toEqual({ side: 'LEFT', opens: 'IN' });
  });
});

describe('RoomLayoutSchema swing', () => {
  const placed = {
    clientId: 'a',
    typeId: door.id,
    kind: 'DOOR_INTERIOR',
    wall: 'A',
    offsetMm: 100,
    bottomMm: 0,
    widthMm: 800,
    heightMm: 2000,
    depthMm: 40,
    reduced: false,
    casing: null,
    sill: null,
  };
  const parse = (extra: object) =>
    RoomLayoutSchema.safeParse({
      wallThicknessMm: 120,
      walls: {
        A: { lengthMm: 3500 },
        B: { lengthMm: 4000 },
        C: { lengthMm: 3500 },
        D: { lengthMm: 4000 },
      },
      openings: [{ ...placed, ...extra }],
      skirting: { floor: null, ceiling: null },
      skipped: [],
    });

  it('accepts an opening without swing, with null and with a value', () => {
    for (const extra of [{}, { swing: null }, { swing: DEFAULT_SWING }]) {
      expect(parse(extra).data?.openings[0]).toEqual({ ...placed, ...extra });
    }
  });

  it('rejects a malformed swing', () => {
    expect(parse({ swing: { side: 'LEFT' } }).success).toBe(false);
  });
});

it('bounds the clientId length', () => {
  const element = (clientId: string) =>
    RoomElementSchema.safeParse({ clientId, typeId: door.id, origin: 'ADDED' })
      .success;
  expect(element('')).toBe(false);
  expect(element('x'.repeat(64))).toBe(true);
  expect(element('x'.repeat(65))).toBe(false);
});

describe('RoomConfigurationSchema elements', () => {
  const element = (clientId: string) => ({
    clientId,
    typeId: door.id,
    origin: 'ADDED',
  });
  const parse = (room: Record<string, unknown>) =>
    ConfigurationSchema.safeParse({
      scope: 'PARTIAL',
      finishLevel: 'ROUGH',
      totalAreaSqm: null,
      balconyAreaSqm: 0,
      balconyTiles: false,
      rooms: [
        {
          clientId: 'r1',
          roomTypeCode: 'BEDROOM',
          lengthM: 4,
          widthM: 3,
          heightM: 2.7,
          heatedFloor: false,
          selections: [],
          ...room,
        },
      ],
      options: [],
      currency: 'USD',
    });

  it('accepts a room without elements, with null and with an array', () => {
    expect(parse({}).success).toBe(true);
    expect(parse({ elements: null }).success).toBe(true);
    expect(parse({ elements: [] }).success).toBe(true);
    expect(parse({ elements: [element('a'), element('b')] }).success).toBe(
      true,
    );
  });

  it('rejects more than 40 entries', () => {
    const elements = Array.from({ length: 41 }, (_, i) => element(`e${i}`));
    expect(parse({ elements }).success).toBe(false);
  });

  it('rejects a duplicate clientId and points at it', () => {
    const result = parse({ elements: [element('a'), element('a')] });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual([
      'rooms',
      0,
      'elements',
      1,
      'clientId',
    ]);
  });
});

describe('ElementDefaultSetSchema', () => {
  it('rejects a type listed twice', () => {
    const item = { elementTypeId: door.id, quantity: 1 };
    expect(
      ElementDefaultSetSchema.safeParse({
        roomTypeCode: 'BEDROOM',
        items: [item],
      }).success,
    ).toBe(true);
    expect(
      ElementDefaultSetSchema.safeParse({
        roomTypeCode: 'BEDROOM',
        items: [item, item],
      }).success,
    ).toBe(false);
  });
});

describe('ElementCatalogSchema and SnapshotElementsSchema', () => {
  it('parses the catalog', () => {
    expect(ElementCatalogSchema.safeParse(CATALOG).success).toBe(true);
  });

  it('parses a snapshot', () => {
    const snapshot = {
      wallThicknessMm: 120,
      types: [{ id: door.id, kind: door.kind, name: door.name }],
      rooms: [
        {
          roomClientId: 'r1',
          layout: {
            wallThicknessMm: 120,
            walls: {
              A: { lengthMm: 3500 },
              B: { lengthMm: 4000 },
              C: { lengthMm: 3500 },
              D: { lengthMm: 4000 },
            },
            openings: [
              {
                clientId: 'default:DOOR_INTERIOR:1',
                typeId: door.id,
                kind: 'DOOR_INTERIOR',
                wall: 'A',
                offsetMm: 100,
                bottomMm: 0,
                widthMm: 800,
                heightMm: 2000,
                depthMm: 40,
                reduced: false,
                casing: { widthMm: 70, depthMm: 10 },
                sill: null,
              },
            ],
            skirting: {
              floor: {
                typeId: typeOf('SKIRTING_FLOOR').id,
                heightMm: 60,
                depthMm: 15,
                runs: [{ wall: 'A', fromMm: 0, toMm: 100 }],
              },
              ceiling: null,
            },
            skipped: [
              {
                clientId: 'x',
                typeId: door.id,
                kind: 'DOOR_INTERIOR',
                reason: 'NO_SPACE',
              },
            ],
          },
        },
      ],
    };
    expect(SnapshotElementsSchema.safeParse(snapshot).success).toBe(true);
    expect(
      SnapshotElementsSchema.safeParse({ ...snapshot, wallThicknessMm: 'x' })
        .success,
    ).toBe(false);
  });
});
