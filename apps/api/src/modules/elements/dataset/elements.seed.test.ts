import { describe, expect, it, vi } from 'vitest';
import type { Prisma } from '../../../generated/prisma/client';
import { elementsDataset } from './data';
import { ElementsDatasetService } from './elements-dataset.service';

const EXPECTED_TYPE_COUNT = 10;
const EXPECTED_SET_COUNT = 7;
const EXPECTED_WALL_THICKNESS_MM = 120;

interface StoredRow {
  readonly updatedById: string | null;
}

interface StoredElementType extends StoredRow {
  readonly id: string;
  readonly kind: string;
}

interface StoredSet extends StoredRow {
  readonly roomTypeId: string;
}

interface StoredState {
  readonly types?: StoredElementType[];
  readonly sets?: StoredSet[];
  readonly settings?: StoredRow | null;
}

const roomTypeIds = new Map(
  elementsDataset.defaultSets.map((set, index) => [
    set.roomTypeCode,
    `room-type-${index}`,
  ]),
);

function createTx(state: StoredState = {}) {
  const calls: Array<{ operation: string; args: unknown }> = [];
  const record = (operation: string) =>
    vi.fn(async (args: unknown) => {
      calls.push({ operation, args });
      return {};
    });
  const argsOf = (operation: string) =>
    calls
      .filter((call) => call.operation === operation)
      .map((call) => call.args);

  return {
    tx: {
      roomType: {
        findMany: vi.fn(async () =>
          [...roomTypeIds].map(([code, id]) => ({ id, code })),
        ),
      },
      elementType: {
        findMany: vi.fn(async () => state.types ?? []),
        upsert: record('type.upsert'),
      },
      elementDefaultSet: {
        findMany: vi.fn(async () => state.sets ?? []),
        upsert: record('set.upsert'),
      },
      elementSettings: {
        findUnique: vi.fn(async () => state.settings ?? null),
        upsert: record('settings.upsert'),
      },
    } as unknown as Prisma.TransactionClient,
    argsOf,
  };
}

interface TypeUpsert {
  where: { kind: string };
  create: { id: string; kind: string };
  update: Record<string, unknown>;
}

interface SetUpsert {
  where: { roomTypeId: string };
  create: { roomTypeId: string; items: unknown };
  update: Record<string, unknown>;
}

interface SettingsUpsert {
  where: { id: number };
  create: { id: number; wallThicknessMm: number };
  update: Record<string, unknown>;
}

describe('ElementsDatasetService.upsert', () => {
  it('upserts the ten element types by kind', async () => {
    const { tx, argsOf } = createTx();

    await new ElementsDatasetService().upsert(elementsDataset, tx);

    const calls = argsOf('type.upsert') as TypeUpsert[];
    expect(calls).toHaveLength(EXPECTED_TYPE_COUNT);
    expect(calls.map((call) => call.where.kind)).toEqual(
      elementsDataset.elementTypes.map((type) => type.kind),
    );
    for (const call of calls) {
      expect(call.create.kind).toBe(call.where.kind);
      expect(call.update).not.toHaveProperty('id');
      expect(call.update.updatedById).toBeNull();
      expect(call.update.revision).toEqual(expect.any(String));
    }
  });

  it('upserts the seven default sets by room type', async () => {
    const { tx, argsOf } = createTx();

    await new ElementsDatasetService().upsert(elementsDataset, tx);

    const calls = argsOf('set.upsert') as SetUpsert[];
    expect(calls).toHaveLength(EXPECTED_SET_COUNT);
    expect(calls.map((call) => call.where.roomTypeId)).toEqual(
      elementsDataset.defaultSets.map((set) =>
        roomTypeIds.get(set.roomTypeCode),
      ),
    );
    expect(calls.map((call) => call.create.items)).toEqual(
      elementsDataset.defaultSets.map((set) => set.items),
    );
  });

  it('seeds the settings row with a 120 mm wall thickness', async () => {
    const { tx, argsOf } = createTx();

    await new ElementsDatasetService().upsert(elementsDataset, tx);

    const [call] = argsOf('settings.upsert') as SettingsUpsert[];
    expect(call.where).toEqual({ id: 1 });
    expect(call.create).toMatchObject({
      id: 1,
      wallThicknessMm: EXPECTED_WALL_THICKNESS_MM,
    });
    expect(call.update.updatedById).toBeNull();
    expect(call.update.revision).toEqual(expect.any(String));
  });

  it('does not duplicate rows when run twice', async () => {
    const first = createTx();
    const second = createTx({
      types: elementsDataset.elementTypes.map((type) => ({
        id: type.id,
        kind: type.kind,
        updatedById: null,
      })),
      sets: [...roomTypeIds.values()].map((roomTypeId) => ({
        roomTypeId,
        updatedById: null,
      })),
      settings: { updatedById: null },
    });

    await new ElementsDatasetService().upsert(elementsDataset, first.tx);
    await new ElementsDatasetService().upsert(elementsDataset, second.tx);

    for (const operation of ['type.upsert', 'set.upsert', 'settings.upsert']) {
      const wheres = (run: typeof first) =>
        (run.argsOf(operation) as Array<{ where: unknown }>).map(
          (call) => call.where,
        );
      expect(wheres(second)).toEqual(wheres(first));
    }
  });

  it('leaves an element type changed by an admin untouched', async () => {
    const [changed] = elementsDataset.elementTypes;
    const { tx, argsOf } = createTx({
      types: [{ id: changed.id, kind: changed.kind, updatedById: 'admin-1' }],
    });

    await new ElementsDatasetService().upsert(elementsDataset, tx);

    const kinds = (argsOf('type.upsert') as TypeUpsert[]).map(
      (call) => call.where.kind,
    );
    expect(kinds).not.toContain(changed.kind);
    expect(kinds).toHaveLength(EXPECTED_TYPE_COUNT - 1);
  });

  it('leaves a default set changed by an admin untouched', async () => {
    const [changed] = elementsDataset.defaultSets;
    const roomTypeId = roomTypeIds.get(changed.roomTypeCode) as string;
    const { tx, argsOf } = createTx({
      sets: [{ roomTypeId, updatedById: 'admin-1' }],
    });

    await new ElementsDatasetService().upsert(elementsDataset, tx);

    const ids = (argsOf('set.upsert') as SetUpsert[]).map(
      (call) => call.where.roomTypeId,
    );
    expect(ids).not.toContain(roomTypeId);
    expect(ids).toHaveLength(EXPECTED_SET_COUNT - 1);
  });

  it('leaves settings changed by an admin untouched', async () => {
    const { tx, argsOf } = createTx({ settings: { updatedById: 'admin-1' } });

    await new ElementsDatasetService().upsert(elementsDataset, tx);

    expect(argsOf('settings.upsert')).toHaveLength(0);
  });
});
