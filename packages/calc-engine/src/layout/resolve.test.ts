import { describe, expect, it } from 'vitest';
import type { RoomElement } from '../schemas';
import { CATALOG, entry, typeOf } from './fixtures';
import { resolveRoomElements } from './resolve';

const ids = (elements: RoomElement[]) => elements.map((e) => e.clientId);

describe('resolveRoomElements', () => {
  it('expands null and undefined into the default set of the room type', () => {
    const expected = [
      'default:DOOR_INTERIOR:1',
      'default:WINDOW:1',
      'default:SKIRTING_FLOOR:1',
      'default:SKIRTING_CEILING:1',
      'default:CASING:1',
      'default:WINDOW_SILL:1',
    ];
    for (const elements of [null, undefined]) {
      const resolved = resolveRoomElements(
        { roomTypeCode: 'BEDROOM', elements },
        CATALOG,
      );
      expect(ids(resolved)).toEqual(expected);
      expect(resolved.every((e) => e.origin === 'DEFAULT')).toBe(true);
    }
  });

  it('orders by kind and repeats entries by quantity', () => {
    const catalog = {
      ...CATALOG,
      defaultSets: [
        {
          roomTypeCode: 'HALLWAY' as const,
          items: [
            { elementTypeId: typeOf('ARCH').id, quantity: 1 },
            { elementTypeId: typeOf('CASING').id, quantity: 1 },
            { elementTypeId: typeOf('WINDOW').id, quantity: 2 },
            { elementTypeId: typeOf('DOOR_INTERIOR').id, quantity: 2 },
          ],
        },
      ],
    };
    const resolved = resolveRoomElements({ roomTypeCode: 'HALLWAY' }, catalog);
    expect(ids(resolved)).toEqual([
      'default:DOOR_INTERIOR:1',
      'default:DOOR_INTERIOR:2',
      'default:WINDOW:1',
      'default:WINDOW:2',
      'default:ARCH:1',
      'default:CASING:1',
    ]);
    expect(resolved[0]?.typeId).toBe(typeOf('DOOR_INTERIOR').id);
  });

  it('skips default items whose type is not in the catalog', () => {
    const catalog = {
      ...CATALOG,
      types: CATALOG.types.filter((type) => type.kind !== 'WINDOW'),
    };
    const resolved = resolveRoomElements({ roomTypeCode: 'BEDROOM' }, catalog);
    expect(ids(resolved)).not.toContain('default:WINDOW:1');
    expect(resolved).toHaveLength(5);
  });

  it('returns an array as is, without unknown type ids', () => {
    const unknown: RoomElement = {
      clientId: 'ghost',
      typeId: '00000000-0000-4000-8000-0000000000ff',
      origin: 'ADDED',
    };
    const elements = [entry('WINDOW', 1), unknown, entry('DOOR_INTERIOR', 1)];
    const resolved = resolveRoomElements(
      { roomTypeCode: 'BEDROOM', elements },
      CATALOG,
    );
    expect(resolved).toEqual([elements[0], elements[2]]);
  });

  it('keeps an empty array empty', () => {
    expect(
      resolveRoomElements({ roomTypeCode: 'BEDROOM', elements: [] }, CATALOG),
    ).toEqual([]);
  });

  it('returns an empty set for a room type without one', () => {
    const catalog = { ...CATALOG, defaultSets: [] };
    expect(resolveRoomElements({ roomTypeCode: 'BEDROOM' }, catalog)).toEqual(
      [],
    );
  });
});
