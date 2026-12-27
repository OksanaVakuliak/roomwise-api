import type { ElementCatalog, ElementType } from '@roomwise/calc-engine';
import { describe, expect, it, vi } from 'vitest';
import type { PublicElementsService } from '../public/public-elements.service';
import { ElementsSnapshotReadService } from './elements-snapshot-read.service';

const uuid = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const range = (min: number, preferred: number, max: number) => ({
  min,
  default: preferred,
  max,
});

const door: ElementType = {
  id: uuid(1),
  kind: 'DOOR_INTERIOR',
  name: { uk: 'Двері', en: 'Door' },
  widthMm: range(600, 800, 1000),
  heightMm: range(1900, 2000, 2200),
  depthMm: 40,
  bottomMm: 0,
  constraints: { minCornerOffsetMm: 100, minGapMm: 300, minTopGapMm: 100 },
};

const windowType: ElementType = {
  ...door,
  id: uuid(2),
  kind: 'WINDOW',
  name: { uk: 'Вікно', en: 'Window' },
  widthMm: range(600, 1400, 2400),
  heightMm: range(900, 1500, 1800),
  bottomMm: 850,
};

const catalog: ElementCatalog = {
  version: 'test',
  settings: { wallThicknessMm: 150 },
  types: [door, windowType],
  defaultSets: [
    {
      roomTypeCode: 'BEDROOM',
      items: [{ elementTypeId: door.id, quantity: 1 }],
    },
  ],
};

const room = {
  clientId: 'room-1',
  roomTypeCode: 'BEDROOM' as const,
  lengthM: 4,
  widthM: 3,
  heightM: 2.7,
};

function createService(source: ElementCatalog = catalog) {
  const elements = { get: vi.fn().mockResolvedValue(source) };
  const service = new ElementsSnapshotReadService(
    elements as unknown as PublicElementsService,
  );

  return { service, elements };
}

async function readDefined(
  service: ElementsSnapshotReadService,
  rooms: Parameters<ElementsSnapshotReadService['read']>[0],
) {
  const result = await service.read(rooms);
  if (!result) {
    throw new Error('Expected snapshot elements');
  }

  return result;
}

describe('ElementsSnapshotReadService', () => {
  it('lays out the default set when the room has no elements', async () => {
    const { service } = createService();

    const result = await readDefined(service, [{ ...room, elements: null }]);

    expect(result.wallThicknessMm).toBe(150);
    expect(result.rooms).toHaveLength(1);
    expect(result.rooms[0].roomClientId).toBe('room-1');
    expect(result.rooms[0].layout.openings.map((item) => item.kind)).toEqual([
      'DOOR_INTERIOR',
    ]);
    expect(result.types).toEqual([
      { id: door.id, kind: 'DOOR_INTERIOR', name: door.name },
    ]);
  });

  it('lays out the visitor set and lists only used types', async () => {
    const { service } = createService();

    const result = await readDefined(service, [
      {
        ...room,
        elements: [{ clientId: 'w1', typeId: windowType.id, origin: 'ADDED' }],
      },
    ]);

    expect(result.rooms[0].layout.openings.map((item) => item.kind)).toEqual([
      'WINDOW',
    ]);
    expect(result.types.map((type) => type.id)).toEqual([windowType.id]);
  });

  it('passes placement, size and swing to the layout', async () => {
    const { service } = createService();

    const result = await readDefined(service, [
      {
        ...room,
        elements: [
          {
            clientId: 'd1',
            typeId: door.id,
            origin: 'ADDED',
            placement: { wall: 'C', offsetMm: 1000, bottomMm: 0 },
            size: { widthMm: 900, heightMm: 2100 },
            swing: { side: 'RIGHT', opens: 'OUT' },
          },
          {
            clientId: 'w1',
            typeId: windowType.id,
            origin: 'ADDED',
            placement: { wall: 'D', offsetMm: 500, bottomMm: 900 },
            size: { widthMm: 1200, heightMm: 1400 },
          },
        ],
      },
    ]);

    expect(result.rooms[0].layout.openings).toMatchObject([
      {
        clientId: 'd1',
        wall: 'C',
        offsetMm: 1000,
        bottomMm: 0,
        widthMm: 900,
        heightMm: 2100,
        swing: { side: 'RIGHT', opens: 'OUT' },
      },
      {
        clientId: 'w1',
        wall: 'D',
        offsetMm: 500,
        bottomMm: 900,
        widthMm: 1200,
        heightMm: 1400,
        swing: null,
      },
    ]);
  });

  it('lays out an empty set without openings or types', async () => {
    const { service } = createService();

    const result = await readDefined(service, [{ ...room, elements: [] }]);

    expect(result.rooms[0].layout.openings).toEqual([]);
    expect(result.types).toEqual([]);
  });

  it('reads the catalog once for all rooms', async () => {
    const { service, elements } = createService();

    await service.read([
      { ...room, elements: null },
      { ...room, clientId: 'room-2', elements: null },
    ]);

    expect(elements.get).toHaveBeenCalledTimes(1);
  });

  it('returns no elements when the catalog settings are invalid', async () => {
    const { service } = createService({
      ...catalog,
      settings: { wallThicknessMm: 0 },
    });

    const result = await service.read([{ ...room, elements: null }]);

    expect(result).toBeUndefined();
  });
});
