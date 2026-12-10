import { LayerTemplateSchema } from '@roomwise/calc-engine';
import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../../../common/prisma/prisma.service';
import {
  PublicationStatus,
  SurfaceKind,
} from '../../../generated/prisma/enums';
import { CutsPricingReadService } from './cuts-pricing-read.service';

const CATEGORY_ID = 'a02f1429-4d77-49eb-a43d-52dcb2426d9f';

function templateRow(overrides: Record<string, unknown> = {}) {
  return {
    id: '22222222-2222-4222-8222-222222222222',
    surface: SurfaceKind.FLOOR,
    categoryId: CATEGORY_ID,
    materialTypeId: null,
    name: { en: 'Floor', uk: 'Підлога' },
    layers: [
      {
        key: 'finish',
        name: { en: 'Finish', uk: 'Покриття' },
        hatch: 'wood',
        binding: { kind: 'FINISH' },
        existingFrom: [],
        role: 'LAYER',
      },
    ],
    status: PublicationStatus.PUBLISHED,
    revision: 'rev',
    updatedAt: new Date(0),
    updatedById: 'admin-1',
    ...overrides,
  };
}

function compatRuleRow(overrides: Record<string, unknown> = {}) {
  return {
    id: '33333333-3333-4333-8333-333333333333',
    key: 'wet_room_moisture',
    severity: 'PROBLEM',
    subject: { surface: 'FLOOR' },
    context: {},
    requires: { attribute: 'moistureResistant', equals: true },
    message: {
      uk: { title: 'Т', text: 'Т', suggestion: 'П' },
      en: { title: 'T', text: 'T', suggestion: 'S' },
    },
    tag: { ok: { en: 'OK', uk: 'Ок' }, bad: { en: 'Bad', uk: 'Погано' } },
    enabled: true,
    sortOrder: 0,
    revision: 'rev',
    updatedAt: new Date(0),
    updatedById: 'admin-1',
    ...overrides,
  };
}

interface Fixture {
  templates?: unknown[];
  compatRules?: unknown[];
}

function createService(fixture: Fixture = {}) {
  const prisma = {
    layerTemplate: {
      findMany: vi.fn(async (args?: { where?: { status?: string } }) =>
        (fixture.templates ?? []).filter(
          (row) =>
            !args?.where?.status ||
            (row as { status: string }).status === args.where.status,
        ),
      ),
    },
    compatibilityRule: {
      findMany: vi.fn(async (args?: { where?: { enabled?: boolean } }) =>
        (fixture.compatRules ?? [])
          .filter(
            (row) =>
              args?.where?.enabled === undefined ||
              (row as { enabled: boolean }).enabled === args.where.enabled,
          )
          .sort(
            (left, right) =>
              (left as { sortOrder: number }).sortOrder -
                (right as { sortOrder: number }).sortOrder ||
              (left as { key: string }).key.localeCompare(
                (right as { key: string }).key,
              ),
          ),
      ),
    },
  };
  const service = new CutsPricingReadService(
    prisma as unknown as PrismaService,
  );

  return { service, prisma };
}

describe('CutsPricingReadService', () => {
  it('includes only published layer templates without service fields', async () => {
    const published = templateRow();
    const draft = templateRow({
      id: '44444444-4444-4444-8444-444444444444',
      status: PublicationStatus.DRAFT,
    });
    const { service, prisma } = createService({
      templates: [draft, published],
    });

    const templates = await service.layerTemplates();

    expect(
      templates.map(
        (template) => LayerTemplateSchema.safeParse(template).success,
      ),
    ).toEqual([true]);
    expect(prisma.layerTemplate.findMany).toHaveBeenCalledWith({
      where: { status: PublicationStatus.PUBLISHED },
    });
    expect(templates).toEqual([
      {
        id: published.id,
        surface: 'FLOOR',
        categoryId: CATEGORY_ID,
        materialTypeId: null,
        name: published.name,
        layers: published.layers,
      },
    ]);
  });

  it('orders layer templates by surface, then id', async () => {
    const floorB = templateRow({ id: 'b-floor' });
    const floorA = templateRow({ id: 'a-floor' });
    const ceiling = templateRow({ id: 'z-ceiling', surface: 'CEILING' });
    const { service } = createService({
      templates: [floorB, ceiling, floorA],
    });

    const templates = await service.layerTemplates();

    expect(templates.map((template) => template.id)).toEqual([
      'z-ceiling',
      'a-floor',
      'b-floor',
    ]);
  });

  it('skips an invalid layer template instead of failing the payload', async () => {
    const { service } = createService({
      templates: [templateRow({ id: 'bad', layers: [] }), templateRow()],
    });

    const templates = await service.layerTemplates();

    expect(templates).toHaveLength(1);
    expect(templates[0].id).toBe(templateRow().id);
  });

  it('includes only enabled compatibility rules ordered by sort order, then key', async () => {
    const second = compatRuleRow({ id: 'r2', key: 'b_rule', sortOrder: 1 });
    const firstB = compatRuleRow({ id: 'r1b', key: 'b_first', sortOrder: 0 });
    const firstA = compatRuleRow({ id: 'r1a', key: 'a_first', sortOrder: 0 });
    const disabled = compatRuleRow({ id: 'r3', key: 'c', enabled: false });
    const { service } = createService({
      compatRules: [second, disabled, firstB, firstA],
    });

    const rules = await service.compatibilityRules();

    expect(rules.map((rule) => rule.key)).toEqual([
      'a_first',
      'b_first',
      'b_rule',
    ]);
    expect(Object.keys(rules[0] ?? {}).sort()).toEqual([
      'context',
      'id',
      'key',
      'message',
      'requires',
      'severity',
      'sortOrder',
      'subject',
      'tag',
    ]);
  });

  it('finds layer templates whose BASE or PREP layer binds the rule, in any status', async () => {
    const RULE = '55555555-5555-4555-8555-555555555555';
    const layer = (binding: Record<string, unknown>) => ({
      key: 'k',
      name: { en: 'L', uk: 'Ш' },
      hatch: 'wood',
      binding,
      existingFrom: [],
      role: 'LAYER',
    });
    const base = templateRow({
      id: 'a-base',
      status: PublicationStatus.DRAFT,
      layers: [layer({ kind: 'BASE', ruleId: RULE })],
    });
    const prep = templateRow({
      id: 'b-prep',
      layers: [layer({ kind: 'PREP', ruleId: RULE })],
    });
    const prepWithoutRule = templateRow({
      id: 'c-prep',
      layers: [layer({ kind: 'PREP' })],
    });
    const other = templateRow({
      id: 'd-other',
      layers: [layer({ kind: 'BASE', ruleId: 'other-rule' })],
    });
    const { service } = createService({
      templates: [base, prep, prepWithoutRule, other],
    });

    await expect(service.layerTemplatesReferencingRule(RULE)).resolves.toEqual([
      { id: 'a-base', name: base.name },
      { id: 'b-prep', name: prep.name },
    ]);
  });

  it('skips an invalid compatibility rule instead of failing the payload', async () => {
    const { service } = createService({
      compatRules: [
        compatRuleRow({ id: 'bad', key: 'bad', requires: { attribute: 'x' } }),
        compatRuleRow(),
      ],
    });

    const rules = await service.compatibilityRules();

    expect(rules.map((rule) => rule.key)).toEqual(['wet_room_moisture']);
  });
});
