import { describe, expect, it, vi } from 'vitest';
import type { Prisma } from '../../../generated/prisma/client';
import {
  buildCompatibilityRuleRows,
  buildCutsDatasetRows,
  CutsDatasetService,
} from './cuts-dataset.service';
import { cutsDataset } from './data';

interface StoredRule {
  readonly id: string;
  readonly key: string;
}

function createTx(
  publishedByTarget: { id: string } | null = null,
  storedRules: StoredRule[] = [],
) {
  const calls: Array<{ operation: string; args: unknown }> = [];
  const record = (operation: string) =>
    vi.fn(async (args: unknown) => {
      calls.push({ operation, args });
      return { count: 0 };
    });
  const layerTemplate = {
    findFirst: vi.fn(async () => publishedByTarget),
    upsert: record('upsert'),
    deleteMany: record('deleteMany'),
    createMany: record('createMany'),
  };
  const compatibilityRule = {
    findUnique: vi.fn(
      async ({ where }: { where: { id?: string; key?: string } }) => {
        const found = storedRules.find((rule) =>
          where.id === undefined
            ? rule.key === where.key
            : rule.id === where.id,
        );
        return found === undefined ? null : { id: found.id };
      },
    ),
    upsert: record('rule.upsert'),
    deleteMany: record('rule.deleteMany'),
    createMany: record('rule.createMany'),
  };
  const argsOf = (operation: string) =>
    calls
      .filter((call) => call.operation === operation)
      .map((call) => call.args);

  return {
    tx: {
      layerTemplate,
      compatibilityRule,
    } as unknown as Prisma.TransactionClient,
    steps: () => calls.map((call) => call.operation),
    argsOf,
  };
}

describe('buildCutsDatasetRows', () => {
  it('maps every template to a row with its layers', () => {
    const rows = buildCutsDatasetRows(cutsDataset);

    expect(rows).toHaveLength(cutsDataset.layerTemplates.length);
    expect(rows[0]).toMatchObject({
      id: cutsDataset.layerTemplates[0].id,
      surface: 'FLOOR',
      layers: cutsDataset.layerTemplates[0].layers,
      status: 'PUBLISHED',
    });
  });
});

describe('buildCompatibilityRuleRows', () => {
  it('maps every rule to a row with its json columns', () => {
    const rows = buildCompatibilityRuleRows(cutsDataset);
    const [first] = cutsDataset.compatibilityRules;

    expect(rows).toHaveLength(cutsDataset.compatibilityRules.length);
    expect(rows[0]).toMatchObject({
      id: first.id,
      key: first.key,
      severity: 'PROBLEM',
      subject: first.subject,
      context: first.context,
      requires: first.requires,
      message: first.message,
      tag: first.tag,
      enabled: true,
      sortOrder: 0,
    });
  });
});

describe('CutsDatasetService.upsert', () => {
  it('upserts every template by id with a fresh revision and no editor', async () => {
    const { tx, argsOf } = createTx();

    await new CutsDatasetService().upsert(cutsDataset, tx);

    const calls = argsOf('upsert') as Array<{
      where: { id: string };
      create: { id: string };
      update: Record<string, unknown>;
    }>;
    expect(calls.map((call) => call.where.id)).toEqual(
      cutsDataset.layerTemplates.map((template) => template.id),
    );
    for (const call of calls) {
      expect(call.create.id).toBe(call.where.id);
      expect(call.update).not.toHaveProperty('id');
      expect(call.update.updatedById).toBeNull();
      expect(call.update.revision).toEqual(expect.any(String));
    }
  });

  it('upserts every rule by its seed id without touching the id', async () => {
    const { tx, argsOf } = createTx();

    await new CutsDatasetService().upsert(cutsDataset, tx);

    const calls = argsOf('rule.upsert') as Array<{
      where: { id: string };
      create: { id: string; key: string };
      update: Record<string, unknown>;
    }>;
    expect(calls.map((call) => call.where.id)).toEqual(
      cutsDataset.compatibilityRules.map((rule) => rule.id),
    );
    for (const call of calls) {
      expect(call.create.id).toBe(call.where.id);
      expect(call.update).not.toHaveProperty('id');
      expect(call.update.updatedById).toBeNull();
      expect(call.update.revision).toEqual(expect.any(String));
    }
  });

  it('keeps a seeded rule whose key an admin renamed', async () => {
    const [first] = cutsDataset.compatibilityRules;
    const { tx, argsOf } = createTx(null, [
      { id: first.id, key: 'renamed_by_admin' },
    ]);

    await new CutsDatasetService().upsert(cutsDataset, tx);

    const [call] = argsOf('rule.upsert') as Array<{
      where: { id: string };
      update: { key: string };
    }>;
    expect(call.where.id).toBe(first.id);
    expect(call.update.key).toBe(first.key);
  });

  it('takes over a rule an admin created with the seeded key', async () => {
    const [first] = cutsDataset.compatibilityRules;
    const { tx, argsOf } = createTx(null, [
      { id: 'admin-rule', key: first.key },
    ]);

    await new CutsDatasetService().upsert(cutsDataset, tx);

    const [call] = argsOf('rule.upsert') as Array<{ where: { id: string } }>;
    expect(call.where.id).toBe('admin-rule');
  });

  it('updates the rule holding the seeded key when the seeded id was renamed', async () => {
    const [first] = cutsDataset.compatibilityRules;
    const { tx, argsOf } = createTx(null, [
      { id: first.id, key: 'renamed_by_admin' },
      { id: 'admin-rule', key: first.key },
    ]);

    await new CutsDatasetService().upsert(cutsDataset, tx);

    const [call] = argsOf('rule.upsert') as Array<{ where: { id: string } }>;
    expect(call.where.id).toBe('admin-rule');
  });

  it('takes over a template already published for the same target', async () => {
    const { tx, argsOf } = createTx({ id: 'admin-template' });

    await new CutsDatasetService().upsert(cutsDataset, tx);

    const calls = argsOf('upsert') as Array<{ where: { id: string } }>;
    expect(calls.every((call) => call.where.id === 'admin-template')).toBe(
      true,
    );
  });
});

describe('CutsDatasetService.replace', () => {
  it('clears the rules and templates before inserting the dataset', async () => {
    const { tx, steps, argsOf } = createTx();

    await new CutsDatasetService().replace(cutsDataset, tx);

    expect(steps()).toEqual([
      'rule.deleteMany',
      'deleteMany',
      'createMany',
      'rule.createMany',
    ]);
    expect(argsOf('createMany')).toEqual([
      { data: buildCutsDatasetRows(cutsDataset) },
    ]);
    expect(argsOf('rule.createMany')).toEqual([
      { data: buildCompatibilityRuleRows(cutsDataset) },
    ]);
  });
});
