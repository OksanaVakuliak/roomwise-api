import type {
  Configuration,
  Cuts,
  Estimate,
  EstimateLine,
  PricingData,
  SnapshotElements,
} from '@roomwise/calc-engine';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const cutsMock = vi.hoisted(() => vi.fn());

const realCuts = vi.hoisted(() => ({
  current: undefined as unknown as (...args: unknown[]) => unknown,
}));

vi.mock('@roomwise/calc-engine', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@roomwise/calc-engine')>();
  realCuts.current = actual.cuts as unknown as typeof realCuts.current;
  return { ...actual, cuts: cutsMock };
});

beforeEach(() => {
  cutsMock.mockImplementation(realCuts.current);
});

afterEach(() => {
  cutsMock.mockReset();
});

import { AppError } from '../../../common/http/app-error';
import { ERROR_CODES } from '../../../common/http/error-codes';
import type {
  CatalogSnapshotData,
  CatalogSnapshotReadService,
} from '../../catalog/snapshot-read/catalog-snapshot-read.service';
import type { ElementsSnapshotReadService } from '../../elements/snapshot-read/elements-snapshot-read.service';
import type { PricingEstimateService } from '../../pricing/estimate/pricing-estimate.service';
import { SnapshotBuilder } from './snapshot.builder';
import { type Snapshot, SnapshotSchema } from './snapshot.schema';

const text = (value: string) => ({ en: value, uk: `${value} uk` });
const createdAt = new Date('2026-10-20T12:00:00.000Z');

const snapshotElements: SnapshotElements = {
  wallThicknessMm: 120,
  types: [],
  rooms: [],
};

const configuration: Configuration = {
  scope: 'FULL',
  finishLevel: 'ROUGH',
  totalAreaSqm: 50,
  balconyAreaSqm: 0,
  balconyTiles: false,
  rooms: [
    {
      clientId: 'room-a',
      roomTypeCode: 'KITCHEN',
      lengthM: 4,
      widthM: 3,
      heightM: 2.7,
      heatedFloor: false,
      selections: [{ categoryId: 'category-1', productId: 'product-1' }],
    },
  ],
  options: [],
  currency: 'USD',
};

function line(overrides: Partial<EstimateLine>): EstimateLine {
  return {
    id: 'line',
    section: 'MATERIALS',
    status: 'OK',
    roomClientId: null,
    categoryId: null,
    productId: null,
    optionId: null,
    packageItemId: null,
    ruleId: null,
    quantity: null,
    unit: null,
    unitPriceCents: null,
    amountCents: 100,
    amountUahKopecks: null,
    warnings: [],
    error: null,
    ...overrides,
  };
}

const estimate: Estimate = {
  pricingVersion: '0123456789abcdef',
  currency: 'USD',
  exchangeRate: { rate: '41.2000', date: '2026-10-20', source: 'NBU' },
  lines: [
    line({ id: 'base', section: 'BASE' }),
    line({
      id: 'material',
      roomClientId: 'room-a',
      categoryId: 'category-1',
      productId: 'product-1',
      ruleId: 'rule-1',
      components: [
        { kind: 'MATERIAL', ruleId: 'rule-1', amountCents: 60 },
        {
          kind: 'ACCESSORY',
          ruleId: 'rule-1',
          amountCents: 40,
          coefficientKey: 'k',
        },
      ],
    }),
    line({
      id: 'engineering',
      section: 'ENGINEERING',
      optionId: 'option-1',
      packageItemId: 'item-1',
    }),
    line({ id: 'unknown', productId: 'product-gone', ruleId: 'rule-gone' }),
  ],
  totals: {
    usdCents: 400,
    uahKopecks: null,
    sections: {
      BASE: { usdCents: 100, uahKopecks: null },
      OBJECT: { usdCents: 0, uahKopecks: null },
      MATERIALS: { usdCents: 200, uahKopecks: null },
      ENGINEERING: { usdCents: 100, uahKopecks: null },
      ADDITIONAL: { usdCents: 0, uahKopecks: null },
    },
  },
  warnings: [{ code: 'WARN', lineId: 'material' }],
  incomplete: false,
};

function rule(id: string, costFormula: string) {
  return {
    id,
    level: 'CATEGORY' as const,
    categoryId: 'category-1',
    materialTypeId: null,
    name: text(id),
    quantityFormula: 'area',
    surface: null,
    baseComponent: false,
    costFormula,
    laborFormula: null,
    sortOrder: 0,
  };
}

function pricingData(overrides: Partial<PricingData> = {}): PricingData {
  return {
    version: '0123456789abcdef',
    exchangeRate: estimate.exchangeRate,
    limits: {} as PricingData['limits'],
    coefficients: { k: 1.5 },
    accessories: {
      k: { en: 'K', uk: 'К' },
      unused: { en: 'Unused', uk: 'Невикористаний' },
    },
    rules: [rule('rule-1', 'qty * 2'), rule('rule-unused', 'qty * 3')],
    roomTypes: [
      { id: 'room-type-kitchen', code: 'KITCHEN' },
      { id: 'room-type-bedroom', code: 'BEDROOM' },
    ],
    categories: [],
    materialTypes: [],
    products: [],
    packageItems: [],
    options: [],
    ...overrides,
  };
}

function catalogData(
  overrides: Partial<CatalogSnapshotData> = {},
): CatalogSnapshotData {
  return {
    products: new Map([
      [
        'product-1',
        {
          id: 'product-1',
          name: text('Tile'),
          brand: 'Brand',
          manufacturer: 'Maker',
          color: text('White'),
          size: text('60x60'),
          image: { id: 'image-1', publicId: 'a/b' },
        },
      ],
    ]),
    categories: new Map([
      ['category-1', { id: 'category-1', name: text('Floor') }],
    ]),
    roomTypes: new Map([
      [
        'room-type-kitchen',
        { id: 'room-type-kitchen', code: 'KITCHEN', name: text('Kitchen') },
      ],
    ]),
    options: new Map([['option-1', { id: 'option-1', name: text('Option') }]]),
    packageItems: new Map([['item-1', { id: 'item-1', name: text('Item') }]]),
    style: { id: 'style-1', name: text('Modern'), published: true },
    ...overrides,
  };
}

function createBuilder(
  options: {
    pricing?: PricingData;
    catalog?: CatalogSnapshotData;
    estimate?: Estimate;
  } = {},
) {
  const pricingEstimate = {
    estimate: vi.fn().mockResolvedValue({
      estimate: options.estimate ?? estimate,
      pricingData: options.pricing ?? pricingData(),
    }),
  };
  const catalog = {
    read: vi.fn().mockResolvedValue(options.catalog ?? catalogData()),
  };
  const elements = { read: vi.fn().mockResolvedValue(snapshotElements) };
  const builder = new SnapshotBuilder(
    pricingEstimate as unknown as PricingEstimateService,
    catalog as unknown as CatalogSnapshotReadService,
    elements as unknown as ElementsSnapshotReadService,
  );
  return { builder, pricingEstimate, catalog, elements };
}

const input = { configuration, styleId: 'style-1', createdAt };

const builtCuts: Cuts = {
  rooms: [
    {
      roomClientId: 'room-a',
      constructions: [
        {
          surface: 'FLOOR',
          categoryId: 'category-1',
          productId: 'product-1',
          areaShare: null,
          totalThicknessMm: 10,
          thicknessKnown: true,
          layers: [
            {
              key: 'finish',
              name: { uk: 'Плитка', en: 'Tile' },
              hatch: 'tile',
              thicknessMm: 10,
              role: 'LAYER',
              status: 'PROBLEM',
              amountCents: 60,
              sources: [{ lineId: 'material' }],
              revision: 1,
            },
          ],
          remarks: [
            {
              number: 1,
              layerKey: 'finish',
              ruleIds: ['compat-1'],
              severity: 'PROBLEM',
              replacement: { productId: 'product-2', deltaCents: 120 },
              messages: [
                {
                  uk: {
                    title: 'Заголовок',
                    text: 'Текст',
                    suggestion: 'Порада',
                  },
                  en: { title: 'Title', text: 'Text', suggestion: 'Advice' },
                },
              ],
            },
          ],
          hints: [],
        },
      ],
    },
  ],
};

describe('SnapshotBuilder', () => {
  it('tolerates missing references when re-pricing a previous snapshot', async () => {
    const { builder, pricingEstimate } = createBuilder();

    const { builder: source } = createBuilder();
    const previous = await source.build(input);

    await builder.build({ ...input, previous });

    expect(pricingEstimate.estimate).toHaveBeenCalledWith(configuration, {
      missingReferences: 'unavailable',
      limits: 'skip',
      retiredOptions: [{ id: 'option-1', kind: 'ENGINEERING' }],
    });
  });

  it('writes the built elements and keeps the room elements in the configuration', async () => {
    const withElements: Configuration = {
      ...configuration,
      rooms: [{ ...configuration.rooms[0], elements: [] }],
    };
    const { builder, elements } = createBuilder();

    const snapshot = await builder.build({
      ...input,
      configuration: withElements,
    });

    expect(elements.read).toHaveBeenCalledWith(withElements.rooms);
    expect(snapshot.elements).toEqual(snapshotElements);
    expect(snapshot.configuration.rooms[0].elements).toEqual([]);
  });

  it('carries the elements of a previous snapshot when re-pricing', async () => {
    const { builder: source } = createBuilder();
    const previous = await source.build(input);
    const { builder, elements } = createBuilder();

    const snapshot = await builder.build({ ...input, previous });

    expect(elements.read).not.toHaveBeenCalled();
    expect(snapshot.elements).toEqual(previous.elements);
  });

  it('builds the elements when re-pricing a snapshot without them', async () => {
    const { builder: source } = createBuilder();
    const { elements: _elements, ...previous } = await source.build(input);
    const { builder, elements } = createBuilder();

    const snapshot = await builder.build({ ...input, previous });

    expect(elements.read).toHaveBeenCalledWith(configuration.rooms);
    expect(snapshot.elements).toEqual(snapshotElements);
  });

  it('writes a snapshot without elements when they cannot be built', async () => {
    const { builder, elements } = createBuilder();
    elements.read.mockResolvedValueOnce(undefined);

    const snapshot = await builder.build(input);

    expect(snapshot.elements).toBeUndefined();
  });

  it('builds a valid snapshot with enriched names', async () => {
    const { builder, pricingEstimate, catalog } = createBuilder();

    const snapshot = await builder.build(input);

    expect(pricingEstimate.estimate).toHaveBeenCalledWith(configuration, {
      missingReferences: 'reject',
      limits: 'enforce',
      retiredOptions: undefined,
    });
    expect(catalog.read).toHaveBeenCalledWith({
      productIds: ['product-1', 'product-gone'],
      categoryIds: ['category-1'],
      roomTypeIds: ['room-type-kitchen'],
      optionIds: ['option-1'],
      packageItemIds: ['item-1'],
      styleId: 'style-1',
    });
    expect(() => SnapshotSchema.parse(snapshot)).not.toThrow();
    expect(snapshot).toMatchObject({
      schemaVersion: 4,
      createdAt: '2026-10-20T12:00:00.000Z',
      pricingVersion: '0123456789abcdef',
      configuration,
      style: { id: 'style-1', name: text('Modern') },
      estimate: {
        totals: estimate.totals,
        warnings: estimate.warnings,
        incomplete: false,
        currency: 'USD',
      },
    });
    expect(snapshot.rooms).toEqual([
      {
        clientId: 'room-a',
        roomTypeCode: 'KITCHEN',
        lengthM: 4,
        widthM: 3,
        heightM: 2.7,
        heatedFloor: false,
        roomTypeName: text('Kitchen'),
      },
    ]);
    expect(snapshot.lines[1]).toMatchObject({
      roomName: text('Kitchen'),
      categoryName: text('Floor'),
      ruleName: text('rule-1'),
      optionName: null,
      packageItemName: null,
      product: {
        name: text('Tile'),
        brand: 'Brand',
        manufacturer: 'Maker',
        color: text('White'),
        size: text('60x60'),
        image: { id: 'image-1', publicId: 'a/b' },
      },
    });
    expect(snapshot.lines[2]).toMatchObject({
      optionName: text('Option'),
      packageItemName: text('Item'),
      roomName: null,
      product: null,
    });
  });

  it('leaves names null for null ids and entities missing from the catalog', async () => {
    const { builder } = createBuilder();

    const snapshot = await builder.build(input);

    expect(snapshot.lines[0]).toMatchObject({
      roomName: null,
      categoryName: null,
      product: null,
      optionName: null,
      packageItemName: null,
      ruleName: null,
    });
    expect(snapshot.lines[3]).toMatchObject({ product: null, ruleName: null });
  });

  it('keeps only the rules used by lines and exposes coefficients', async () => {
    const { builder } = createBuilder();

    const snapshot = await builder.build(input);

    expect(snapshot.pricing.rules).toEqual([
      {
        id: 'rule-1',
        level: 'CATEGORY',
        categoryId: 'category-1',
        materialTypeId: null,
        quantityFormula: 'area',
        surface: null,
        baseComponent: false,
        costFormula: 'qty * 2',
        laborFormula: null,
      },
    ]);
    expect(snapshot.pricing.coefficients).toEqual({ k: 1.5 });
    expect(snapshot.pricing.accessories).toEqual({ k: { en: 'K', uk: 'К' } });
    expect(snapshot.pricing.exchangeRate).toEqual(estimate.exchangeRate);
  });

  it('omits accessories when no line has an accessory component', async () => {
    const { builder } = createBuilder({
      estimate: {
        ...estimate,
        lines: estimate.lines.map(({ components, ...rest }) => rest),
      },
    });

    const snapshot = await builder.build(input);

    expect(snapshot.pricing.accessories).toBeUndefined();
  });

  it('writes a v4 snapshot without a base rate', async () => {
    const { builder } = createBuilder();

    const snapshot = await builder.build(input);

    expect(snapshot.schemaVersion).toBe(4);
    expect(snapshot.pricing.baseRate).toBeNull();
  });

  it('freezes the engine cuts with texts in both languages', async () => {
    cutsMock.mockReturnValueOnce(builtCuts);
    const pricing = pricingData();
    const { builder } = createBuilder({ pricing });

    const snapshot = await builder.build(input);

    expect(cutsMock).toHaveBeenLastCalledWith(configuration, pricing, estimate);
    expect(
      snapshot.cuts?.rooms[0].constructions[0].remarks[0],
    ).not.toHaveProperty('replacement');
    expect(snapshot.cuts?.rooms[0].constructions[0].layers).toEqual(
      builtCuts.rooms[0].constructions[0].layers,
    );
    expect(snapshot.cuts?.rooms[0].constructions[0].layers[0].name).toEqual({
      uk: 'Плитка',
      en: 'Tile',
    });
    expect(
      snapshot.cuts?.rooms[0].constructions[0].remarks[0].messages[0],
    ).toEqual(builtCuts.rooms[0].constructions[0].remarks[0].messages[0]);
  });

  it('builds a snapshot with real engine cuts that passes the schema', async () => {
    const { builder } = createBuilder();

    const snapshot = await builder.build(input);

    expect(snapshot.cuts).toBeDefined();
    expect(SnapshotSchema.safeParse(snapshot).success).toBe(true);
  });

  it('builds without a style and skips the style lookup result', async () => {
    const { builder, catalog } = createBuilder({
      catalog: catalogData({ style: null }),
    });

    const snapshot = await builder.build({ ...input, styleId: null });

    expect(snapshot.style).toBeNull();
    expect(catalog.read).toHaveBeenCalledWith(
      expect.objectContaining({ styleId: null }),
    );
  });

  it.each([
    ['missing', null],
    ['unpublished', { id: 'style-1', name: text('Modern'), published: false }],
  ])('rejects a %s style', async (_label, style) => {
    const { builder } = createBuilder({ catalog: catalogData({ style }) });

    const error = await builder.build(input).catch((caught) => caught);

    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).code).toBe(ERROR_CODES.STYLE_NOT_FOUND);
  });

  describe('with a stored style', () => {
    const previous = {
      lines: [],
      style: { id: 'style-1', name: text('Stored') },
    } as unknown as Snapshot;

    it('keeps an unpublished style', async () => {
      const { builder } = createBuilder({
        catalog: catalogData({
          style: { id: 'style-1', name: text('Modern'), published: false },
        }),
      });

      const snapshot = await builder.build({ ...input, previous });

      expect(snapshot.style).toEqual({ id: 'style-1', name: text('Modern') });
    });

    it('falls back to the stored style when the row is gone', async () => {
      const { builder } = createBuilder({
        catalog: catalogData({ style: null }),
      });

      const snapshot = await builder.build({ ...input, previous });

      expect(snapshot.style).toEqual(previous.style);
    });
  });

  describe('names of deleted catalog entries', () => {
    const emptyCatalog = () =>
      catalogData({
        products: new Map(),
        categories: new Map(),
        options: new Map(),
        packageItems: new Map(),
      });

    it('takes them from the previous snapshot', async () => {
      const { builder: source } = createBuilder();
      const previous = await source.build(input);
      const { builder } = createBuilder({ catalog: emptyCatalog() });

      const snapshot = await builder.build({ ...input, previous });
      const byId = (id: string) =>
        snapshot.lines.find((candidate) => candidate.id === id);

      expect(byId('material')).toMatchObject({
        categoryName: text('Floor'),
        product: { name: text('Tile'), brand: 'Brand' },
      });
      expect(byId('engineering')).toMatchObject({
        optionName: text('Option'),
        packageItemName: text('Item'),
      });
    });

    it('leaves them empty without a previous snapshot', async () => {
      const { builder } = createBuilder({ catalog: emptyCatalog() });

      const snapshot = await builder.build(input);
      const material = snapshot.lines.find(
        (candidate) => candidate.id === 'material',
      );

      expect(material).toMatchObject({ categoryName: null, product: null });
    });

    it('prefers the current catalog over the previous snapshot', async () => {
      const { builder: source } = createBuilder({
        catalog: catalogData({
          categories: new Map([
            ['category-1', { id: 'category-1', name: text('Old floor') }],
          ]),
        }),
      });
      const previous = await source.build(input);
      const { builder } = createBuilder();

      const snapshot = await builder.build({ ...input, previous });
      const material = snapshot.lines.find(
        (candidate) => candidate.id === 'material',
      );

      expect(material?.categoryName).toEqual(text('Floor'));
    });
  });

  it('throws a plain error when a room type is missing from the catalog', async () => {
    const { builder } = createBuilder({
      catalog: catalogData({ roomTypes: new Map() }),
    });

    await expect(builder.build(input)).rejects.toThrow(
      'Room type KITCHEN is missing',
    );
  });

  it('propagates estimate errors', async () => {
    const { builder, pricingEstimate } = createBuilder();
    pricingEstimate.estimate.mockRejectedValue(
      new AppError(ERROR_CODES.UNKNOWN_REFERENCE),
    );

    await expect(builder.build(input)).rejects.toBeInstanceOf(AppError);
  });
});
