import { PricingDataSchema } from '@roomwise/calc-engine';
import { Subject } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../../../common/prisma/prisma.service';
import { Prisma } from '../../../generated/prisma/client';
import {
  CoefficientGroup,
  PublicationStatus,
  RuleLevel,
  SurfaceKind,
} from '../../../generated/prisma/enums';
import type { CatalogChangeNotifier } from '../../catalog/common/catalog-change.notifier';
import type { CatalogPricingReadService } from '../../catalog/pricing-read/catalog-pricing-read.service';
import type { ExchangeRateService } from '../exchange-rate/exchange-rate.service';
import { PricingDataService } from './pricing-data.service';

const CATEGORY_ID = 'a02f1429-4d77-49eb-a43d-52dcb2426d9f';
const MATERIAL_TYPE_ID = '9b0a1160-0ea9-4b10-b0d2-4e32eec1945a';
const UNKNOWN_ID = '00000000-0000-4000-8000-000000000001';

function decimal(value: string) {
  return new Prisma.Decimal(value);
}

function ruleRow(overrides: Record<string, unknown> = {}) {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    level: RuleLevel.CATEGORY,
    categoryId: CATEGORY_ID,
    materialTypeId: null,
    name: { en: 'Rule', uk: 'Правило' },
    quantityFormula: 'floorArea',
    surface: null,
    baseComponent: false,
    costFormula: 'quantity * price',
    laborFormula: null,
    coefficientKeys: [],
    sortOrder: 0,
    ...overrides,
  };
}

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
  rules?: unknown[];
  templates?: unknown[];
  compatRules?: unknown[];
  products?: unknown[];
  settings?: unknown;
  activeRate?: unknown;
}

function createService(fixture: Fixture = {}) {
  const settings =
    fixture.settings === undefined
      ? {
          id: 1,
          totalAreaMinSqm: decimal('15.00'),
          totalAreaMaxSqm: decimal('500.00'),
          roomsMin: 1,
          roomsMax: 15,
          roomSideMinM: decimal('1.00'),
          roomSideMaxM: decimal('30.00'),
          roomHeightMinM: decimal('2.20'),
          roomHeightMaxM: decimal('5.00'),
          missingAreaHintSqm: decimal('5.00'),
        }
      : fixture.settings;

  const prisma = {
    pricingSettings: { findUnique: vi.fn().mockResolvedValue(settings) },
    coefficient: {
      findMany: vi.fn().mockResolvedValue([
        {
          key: 'tile_glue',
          name: { en: 'Tile glue', uk: 'Клей для плитки' },
          group: CoefficientGroup.MATERIAL_EXTRA,
          value: decimal('10.0000'),
        },
        {
          key: 'laminate_underlay',
          name: { en: 'Underlay', uk: 'Підкладка' },
          group: CoefficientGroup.MATERIAL_EXTRA,
          value: decimal('2.0000'),
        },
        {
          key: 'labor_rate',
          name: { en: 'Labor rate', uk: 'Ставка роботи' },
          group: CoefficientGroup.LABOR,
          value: decimal('5.0000'),
        },
      ]),
    },
    pricingRule: {
      findMany: vi.fn().mockResolvedValue(fixture.rules ?? [ruleRow()]),
    },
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

  const catalog = {
    roomTypes: vi.fn().mockResolvedValue([{ id: 'room-1', code: 'BEDROOM' }]),
    categories: vi.fn().mockResolvedValue([
      {
        id: CATEGORY_ID,
        wastePercent: 10,
        surface: SurfaceKind.FLOOR,
        requiresPutty: true,
      },
    ]),
    materialTypes: vi
      .fn()
      .mockResolvedValue([{ id: MATERIAL_TYPE_ID, code: 'laminate' }]),
    products: vi.fn().mockResolvedValue(fixture.products ?? []),
    packageItems: vi.fn().mockResolvedValue([]),
    options: vi.fn().mockResolvedValue([]),
  };

  const changes = new Subject<void>();
  const notifier = { changes$: changes.asObservable() };
  const rateChanges = new Subject<void>();
  const exchangeRates = {
    changes$: rateChanges.asObservable(),
    activeRate: vi.fn().mockResolvedValue(fixture.activeRate ?? null),
    requestRefreshIfStale: vi.fn(),
  };
  const service = new PricingDataService(
    prisma as unknown as PrismaService,
    catalog as unknown as CatalogPricingReadService,
    notifier as unknown as CatalogChangeNotifier,
    exchangeRates as unknown as ExchangeRateService,
  );

  return { service, prisma, catalog, changes, exchangeRates, rateChanges };
}

describe('PricingDataService', () => {
  it('assembles pricing data that satisfies the package schema', async () => {
    const { service } = createService();

    const data = await service.get();

    expect(PricingDataSchema.safeParse(data).success).toBe(true);
    expect(data.limits).toEqual({
      totalAreaSqm: { min: 15, max: 500 },
      rooms: { min: 1, max: 15 },
      roomSideM: { min: 1, max: 30 },
      roomHeightM: { min: 2.2, max: 5 },
      missingAreaHintSqm: 5,
    });
    expect(data).not.toHaveProperty('baseRates');
    expect(data.coefficients).toEqual({
      tile_glue: 10,
      laminate_underlay: 2,
      labor_rate: 5,
    });
    expect(data.accessories).toEqual({
      tile_glue: { en: 'Tile glue', uk: 'Клей для плитки' },
      laminate_underlay: { en: 'Underlay', uk: 'Підкладка' },
    });
    expect(data.categories).toEqual([
      {
        id: CATEGORY_ID,
        wastePercent: 10,
        surface: SurfaceKind.FLOOR,
        requiresPutty: true,
      },
    ]);
  });

  it('derives the version from the content, not from row order', async () => {
    const first = await createService().service.get();
    const second = await createService().service.get();
    const changed = await createService({
      rules: [ruleRow({ costFormula: 'quantity * price * 2' })],
    }).service.get();

    expect(first.version).toMatch(/^[0-9a-f]{16}$/);
    expect(second.version).toBe(first.version);
    expect(changed.version).not.toBe(first.version);
  });

  it('maps surface rules and drops the NONE marker', async () => {
    const surface = ruleRow({
      id: '99999999-9999-4999-8999-999999999999',
      level: RuleLevel.SURFACE,
      categoryId: null,
      quantityFormula: null,
      surface: SurfaceKind.FLOOR,
    });
    const category = ruleRow({
      surface: SurfaceKind.NONE,
      baseComponent: false,
      laborFormula: 'quantity * 2',
    });
    const { service } = createService({ rules: [category, surface] });

    const data = await service.get();

    expect(PricingDataSchema.safeParse(data).success).toBe(true);
    expect(data.rules.map((rule) => [rule.id, rule.surface])).toEqual([
      [surface.id, 'FLOOR'],
      [category.id, null],
    ]);
    expect(data.rules[1].laborFormula).toBe('quantity * 2');
  });

  it('changes the version when a rule or the limits change', async () => {
    const base = await createService().service.get();
    const labor = await createService({
      rules: [ruleRow({ laborFormula: 'quantity' })],
    }).service.get();
    const hint = await createService({
      settings: {
        id: 1,
        totalAreaMinSqm: decimal('15.00'),
        totalAreaMaxSqm: decimal('500.00'),
        roomsMin: 1,
        roomsMax: 15,
        roomSideMinM: decimal('1.00'),
        roomSideMaxM: decimal('30.00'),
        roomHeightMinM: decimal('2.20'),
        roomHeightMaxM: decimal('5.00'),
        missingAreaHintSqm: decimal('7.50'),
      },
    }).service.get();

    expect(labor.version).not.toBe(base.version);
    expect(hint.version).not.toBe(base.version);
  });

  it('excludes rules that point to a missing category or material type', async () => {
    const kept = ruleRow({
      id: '22222222-2222-4222-8222-222222222222',
      level: RuleLevel.MATERIAL_TYPE,
      materialTypeId: MATERIAL_TYPE_ID,
    });
    const object = ruleRow({
      id: '33333333-3333-4333-8333-333333333333',
      level: RuleLevel.OBJECT,
      categoryId: null,
      quantityFormula: null,
    });
    const { service } = createService({
      rules: [
        ruleRow({
          id: '44444444-4444-4444-8444-444444444444',
          categoryId: UNKNOWN_ID,
        }),
        kept,
        ruleRow({
          id: '55555555-5555-4555-8555-555555555555',
          level: RuleLevel.MATERIAL_TYPE,
          materialTypeId: UNKNOWN_ID,
        }),
        object,
      ],
    });

    const data = await service.get();

    expect(data.rules.map((rule) => rule.id)).toEqual([object.id, kept.id]);
  });

  it('excludes rules whose quantity formula does not match their level', async () => {
    const kept = ruleRow({ id: '66666666-6666-4666-8666-666666666666' });
    const { service } = createService({
      rules: [
        kept,
        ruleRow({
          id: '77777777-7777-4777-8777-777777777777',
          quantityFormula: null,
        }),
        ruleRow({
          id: '88888888-8888-4888-8888-888888888888',
          level: RuleLevel.OBJECT,
          categoryId: null,
        }),
      ],
    });

    const data = await service.get();

    expect(data.rules.map((rule) => rule.id)).toEqual([kept.id]);
  });

  it('orders rules by level, sort order and id', async () => {
    const { service } = createService({
      rules: [
        ruleRow({ id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' }),
        ruleRow({
          id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
          level: RuleLevel.OBJECT,
          categoryId: null,
          quantityFormula: null,
          sortOrder: 1,
        }),
        ruleRow({
          id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
          level: RuleLevel.OBJECT,
          categoryId: null,
          quantityFormula: null,
          sortOrder: 0,
        }),
        ruleRow({ id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' }),
      ],
    });

    const data = await service.get();

    expect(data.rules.map((rule) => rule.id[0])).toEqual(['d', 'c', 'a', 'b']);
  });

  describe('exchange rate', () => {
    it('is null when there is no active rate', async () => {
      const data = await createService().service.get();

      expect(data.exchangeRate).toBeNull();
    });

    it('takes the active rate from the exchange rate service', async () => {
      const activeRate = {
        rate: '42.0000',
        date: '2026-10-17',
        source: 'MANUAL',
      };
      const { service } = createService({ activeRate });

      const data = await service.get();

      expect(data.exchangeRate).toEqual(activeRate);
    });

    it('asks for a background refresh on every read without awaiting it', async () => {
      const { service, exchangeRates } = createService();

      await service.get();
      await service.get();

      expect(exchangeRates.requestRefreshIfStale).toHaveBeenCalledTimes(2);
    });

    it('rebuilds after the effective rate changes', async () => {
      const { service, exchangeRates, rateChanges } = createService();
      service.onModuleInit();

      await service.get();
      rateChanges.next();
      await service.get();

      expect(exchangeRates.activeRate).toHaveBeenCalledTimes(2);
    });
  });

  it('fails when pricing settings are not seeded', async () => {
    const { service } = createService({ settings: null });

    await expect(service.get()).rejects.toThrow('Pricing settings are missing');
  });

  describe('cache', () => {
    it('builds once for repeated and concurrent reads', async () => {
      const { service, prisma } = createService();

      const [first, second] = await Promise.all([service.get(), service.get()]);
      const third = await service.get();

      expect(second).toBe(first);
      expect(third).toBe(first);
      expect(prisma.pricingRule.findMany).toHaveBeenCalledTimes(1);
    });

    it('rebuilds after invalidate', async () => {
      const { service, prisma } = createService();
      await service.get();

      service.invalidate();
      await service.get();

      expect(prisma.pricingRule.findMany).toHaveBeenCalledTimes(2);
    });

    it('rebuilds after a catalog change event', async () => {
      const { service, prisma, changes } = createService();
      service.onModuleInit();
      await service.get();

      changes.next();
      await service.get();

      expect(prisma.pricingRule.findMany).toHaveBeenCalledTimes(2);
    });

    it('stops listening to catalog changes on destroy', async () => {
      const { service, prisma, changes } = createService();
      service.onModuleInit();
      service.onModuleDestroy();
      await service.get();

      changes.next();
      await service.get();

      expect(prisma.pricingRule.findMany).toHaveBeenCalledTimes(1);
    });

    it('does not cache a build that was invalidated while running', async () => {
      const { service, prisma } = createService();
      const stale = service.get();

      service.invalidate();
      await stale;
      await service.get();

      expect(prisma.pricingRule.findMany).toHaveBeenCalledTimes(2);
    });

    it('retries after a failed build', async () => {
      const { service, prisma } = createService();
      prisma.pricingRule.findMany.mockRejectedValueOnce(new Error('db down'));

      await expect(service.get()).rejects.toThrow('db down');
      await expect(service.get()).resolves.toBeDefined();
    });
  });

  it('includes only published layer templates without service fields', async () => {
    const published = templateRow();
    const draft = templateRow({
      id: '44444444-4444-4444-8444-444444444444',
      status: PublicationStatus.DRAFT,
    });
    const { service, prisma } = createService({
      templates: [draft, published],
    });

    const data = await service.get();

    expect(PricingDataSchema.safeParse(data).success).toBe(true);
    expect(prisma.layerTemplate.findMany).toHaveBeenCalledWith({
      where: { status: PublicationStatus.PUBLISHED },
    });
    expect(data.layerTemplates).toEqual([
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

    const data = await service.get();

    expect(data.layerTemplates?.map((template) => template.id)).toEqual([
      'z-ceiling',
      'a-floor',
      'b-floor',
    ]);
  });

  it('drops layer templates whose category or material type is not published', async () => {
    const { service } = createService({
      templates: [
        templateRow({ id: 'orphan-category', categoryId: 'missing' }),
        templateRow({
          id: 'orphan-type',
          categoryId: null,
          materialTypeId: 'missing',
        }),
        templateRow(),
      ],
    });

    const data = await service.get();

    expect(data.layerTemplates?.map((template) => template.id)).toEqual([
      templateRow().id,
    ]);
  });

  it('skips an invalid layer template instead of failing the payload', async () => {
    const { service } = createService({
      templates: [templateRow({ id: 'bad', layers: [] }), templateRow()],
    });

    const data = await service.get();

    expect(data.layerTemplates).toHaveLength(1);
    expect(data.layerTemplates?.[0].id).toBe(templateRow().id);
  });

  it('includes only enabled compatibility rules ordered by sort order, then key', async () => {
    const second = compatRuleRow({ id: 'r2', key: 'b_rule', sortOrder: 1 });
    const firstB = compatRuleRow({ id: 'r1b', key: 'b_first', sortOrder: 0 });
    const firstA = compatRuleRow({ id: 'r1a', key: 'a_first', sortOrder: 0 });
    const disabled = compatRuleRow({ id: 'r3', key: 'c', enabled: false });
    const { service } = createService({
      compatRules: [second, disabled, firstB, firstA],
    });

    const data = await service.get();

    expect(PricingDataSchema.safeParse(data).success).toBe(true);
    expect(data.compatibilityRules?.map((rule) => rule.key)).toEqual([
      'a_first',
      'b_first',
      'b_rule',
    ]);
    expect(Object.keys(data.compatibilityRules?.[0] ?? {}).sort()).toEqual([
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

  it('skips an invalid compatibility rule instead of failing the payload', async () => {
    const { service } = createService({
      compatRules: [
        compatRuleRow({ id: 'bad', key: 'bad', requires: { attribute: 'x' } }),
        compatRuleRow(),
      ],
    });

    const data = await service.get();

    expect(data.compatibilityRules?.map((rule) => rule.key)).toEqual([
      'wet_room_moisture',
    ]);
  });

  it('changes the version when layer templates or rules change', async () => {
    const base = await createService().service.get();
    const withTemplate = await createService({
      templates: [templateRow()],
    }).service.get();
    const withRule = await createService({
      compatRules: [compatRuleRow()],
    }).service.get();

    expect(withTemplate.version).not.toBe(base.version);
    expect(withRule.version).not.toBe(base.version);
  });
});
