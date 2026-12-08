import { describe, expect, it } from 'vitest';
import {
  type Configuration,
  type Construction,
  cuts,
  estimate,
  type PricingData,
} from '../src';
import {
  CARPET_TYPE,
  FLOOR_TILE_CATEGORY,
  floorTemplates,
  LAMINATE_TYPE,
  PARQUET_TYPE,
  VINYL_TYPE,
} from './fixtures/floor-templates';
import {
  CATEGORY,
  fullConfiguration,
  partialConfiguration,
  RULE,
  room,
  scopeData,
  select,
} from './fixtures/scope';

const FLOOR_AREA_SQM = 12;
const FLOOR_PREPARATION_COST =
  "surfaceArea * (finishLevel == 'ROUGH' ? coef.prep_screed + coef.mat_screed : finishLevel == 'LIVED_IN' ? coef.prep_floor_demolition + coef.mat_demolition_disposal : 0)";
const TILE_RULE = '00000000-0000-4000-8000-000000000041';

const product = (
  id: string,
  categoryId: string,
  materialTypeId: string,
  priceCents: number,
  thicknessMm?: number,
) => ({
  id,
  categoryId,
  materialTypeId,
  priceCents,
  unit: 'SQM' as const,
  wastePercentOverride: null,
  heatedFloorCompatible: true,
  available: true,
  ...(thicknessMm === undefined ? {} : { thicknessMm }),
});

const PRODUCTS = {
  laminate: product('p-floor-laminate', CATEGORY.floor, LAMINATE_TYPE, 2000, 8),
  parquet: product('p-parquet', CATEGORY.floor, PARQUET_TYPE, 3900, 14),
  vinyl: product('p-vinyl', CATEGORY.floor, VINYL_TYPE, 2500, 5),
  carpet: product('p-carpet', CATEGORY.floor, CARPET_TYPE, 1800),
  tile: product('p-tile', FLOOR_TILE_CATEGORY, 'mt-generic', 4000, 9),
};

const data: PricingData = {
  ...scopeData,
  accessories: {
    laminate_underlay: { en: 'Underlay', uk: 'Підкладка' },
    tile_glue: { en: 'Tile glue', uk: 'Клей для плитки' },
  },
  categories: [
    ...scopeData.categories,
    {
      id: FLOOR_TILE_CATEGORY,
      wastePercent: 0,
      surface: 'FLOOR',
      requiresPutty: false,
    },
  ],
  materialTypes: [
    ...scopeData.materialTypes,
    { id: LAMINATE_TYPE, code: 'LAMINATE' },
    { id: PARQUET_TYPE, code: 'PARQUET' },
    { id: VINYL_TYPE, code: 'VINYL' },
    { id: CARPET_TYPE, code: 'CARPET' },
  ],
  products: [...scopeData.products, ...Object.values(PRODUCTS)],
  rules: [
    ...scopeData.rules.map((rule) =>
      rule.id === RULE.surfaceFloor
        ? { ...rule, costFormula: FLOOR_PREPARATION_COST }
        : rule,
    ),
    {
      id: TILE_RULE,
      level: 'CATEGORY',
      categoryId: FLOOR_TILE_CATEGORY,
      materialTypeId: null,
      name: { en: 'Floor tile', uk: 'Підлогова плитка' },
      quantityFormula: 'floorArea',
      surface: null,
      baseComponent: false,
      costFormula: 'quantity * (price + coef.tile_glue)',
      laborFormula: null,
      sortOrder: 0,
    },
  ],
  layerTemplates: floorTemplates,
};

const bedroom = (selections: ReturnType<typeof select>[]) =>
  room('a', { selections });

const run = (configuration: Configuration) => {
  const result = estimate(configuration, data);
  return { result, output: cuts(configuration, data, result) };
};

const lineAmount = (
  result: ReturnType<typeof estimate>,
  categoryId: string,
): number => {
  const line = result.lines.find(
    (item) => item.id === `MATERIALS:a:${categoryId}`,
  );
  if (line === undefined) {
    throw new Error('materials line not found');
  }
  return line.amountCents;
};

const layerOf = (construction: Construction | undefined, key: string) => {
  const found = construction?.layers.find((item) => item.key === key);
  if (found === undefined) {
    throw new Error(`layer ${key} not found`);
  }
  return found;
};

const newAmount = (construction: Construction | undefined) =>
  (construction?.layers ?? [])
    .filter((item) => item.status === 'NEW')
    .reduce((sum, item) => sum + (item.amountCents ?? 0), 0);

const floorCut = (configuration: Configuration) =>
  run(configuration).output.rooms[0]?.constructions[0];

const laminateSelection = [select(CATEGORY.floor, PRODUCTS.laminate.id)];

describe('floor cut on a rough finish with full scope', () => {
  const configuration = fullConfiguration({
    rooms: [bedroom(laminateSelection)],
  });

  it('stacks the laminate layers from the covering to the slab', () => {
    const construction = floorCut(configuration);
    expect(construction?.layers.map((item) => item.key)).toEqual([
      'covering',
      'underlay',
      'primer',
      'screed',
      'slab',
    ]);
    expect(construction?.totalThicknessMm).toBe(8 + 3 + 1 + 50 + 150);
    expect(construction?.thicknessKnown).toBe(true);
  });

  it('includes the screed in the base and keeps the slab as existing', () => {
    const construction = floorCut(configuration);
    expect(layerOf(construction, 'screed')).toMatchObject({
      status: 'INCLUDED',
      amountCents: null,
      sources: [{ lineId: `BASE:${RULE.baseScreed}` }],
    });
    expect(layerOf(construction, 'slab')).toMatchObject({
      status: 'EXISTING',
      amountCents: 0,
      sources: [],
    });
  });

  it('prices the laminate and the underlay as the materials line', () => {
    const { output, result } = run(configuration);
    const construction = output.rooms[0]?.constructions[0];
    const covering = layerOf(construction, 'covering').amountCents ?? 0;
    const underlay = layerOf(construction, 'underlay').amountCents ?? 0;
    expect(underlay).toBe(FLOOR_AREA_SQM * 200);
    expect(covering + underlay).toBe(lineAmount(result, CATEGORY.floor));
    expect(layerOf(construction, 'primer').amountCents).toBeNull();
  });
});

describe('floor cut on a lived-in finish with partial scope', () => {
  const configuration = partialConfiguration({
    finishLevel: 'LIVED_IN',
    rooms: [bedroom(laminateSelection)],
  });

  it('keeps the screed as existing and free', () => {
    expect(layerOf(floorCut(configuration), 'screed')).toMatchObject({
      status: 'EXISTING',
      amountCents: 0,
      sources: [],
    });
  });

  it('puts the preparation on the primer', () => {
    const { output, result } = run(configuration);
    const construction = output.rooms[0]?.constructions[0];
    const primer = layerOf(construction, 'primer');
    expect(primer.status).toBe('NEW');
    expect(primer.amountCents).toBe(
      Math.round(FLOOR_AREA_SQM * (3.5 + 2.8) * 100),
    );
    expect(primer.sources).toEqual([
      { lineId: `MATERIALS:a:${CATEGORY.floor}`, component: 'PREP' },
    ]);
    expect(newAmount(construction)).toBe(lineAmount(result, CATEGORY.floor));
  });
});

describe('floor cut with two coverings', () => {
  const configuration = fullConfiguration({
    rooms: [
      bedroom([
        {
          categoryId: CATEGORY.floor,
          productId: PRODUCTS.laminate.id,
          areaShare: 60,
        },
        {
          categoryId: FLOOR_TILE_CATEGORY,
          productId: PRODUCTS.tile.id,
          areaShare: 40,
        },
      ]),
    ],
  });

  it('builds one construction per covering with its own template', () => {
    const constructions = run(configuration).output.rooms[0]?.constructions;
    expect(constructions?.map((item) => item.areaShare)).toEqual([60, 40]);
    expect(constructions?.map((item) => item.categoryId)).toEqual([
      CATEGORY.floor,
      FLOOR_TILE_CATEGORY,
    ]);
    expect(
      constructions?.map((item) => item.layers.map((entry) => entry.key)),
    ).toEqual([
      ['covering', 'underlay', 'primer', 'screed', 'slab'],
      ['covering', 'glue', 'primer', 'screed', 'slab'],
    ]);
  });

  it('prices every construction as its own materials line', () => {
    const { output, result } = run(configuration);
    const [laminate, tile] = output.rooms[0]?.constructions ?? [];
    expect(newAmount(laminate)).toBe(lineAmount(result, CATEGORY.floor));
    expect(newAmount(tile)).toBe(lineAmount(result, FLOOR_TILE_CATEGORY));
  });
});

describe('floor templates of every covering', () => {
  const coverings = [
    ['parquet', CATEGORY.floor, PRODUCTS.parquet.id, ['covering', 'adhesive']],
    ['vinyl', CATEGORY.floor, PRODUCTS.vinyl.id, ['covering']],
    ['carpet', CATEGORY.floor, PRODUCTS.carpet.id, ['covering', 'padding']],
    ['tile', FLOOR_TILE_CATEGORY, PRODUCTS.tile.id, ['covering', 'glue']],
  ] as const;
  const base = ['primer', 'screed', 'slab'];
  const scopes = [
    ['full', fullConfiguration],
    ['partial', partialConfiguration],
  ] as const;

  it.each(coverings)(
    'stacks %s above the shared base',
    (_name, categoryId, productId, above) => {
      const construction = floorCut(
        fullConfiguration({
          rooms: [bedroom([select(categoryId, productId)])],
        }),
      );
      expect(construction?.layers.map((item) => item.key)).toEqual([
        ...above,
        ...base,
      ]);
    },
  );

  describe.each(scopes)('in %s scope', (_scope, build) => {
    it.each(coverings)(
      'sums the new layers of %s to the materials line',
      (_name, categoryId, productId) => {
        const configuration = build({
          finishLevel: 'LIVED_IN',
          rooms: [bedroom([select(categoryId, productId)])],
        });
        const { output, result } = run(configuration);
        expect(newAmount(output.rooms[0]?.constructions[0])).toBe(
          lineAmount(result, categoryId),
        );
      },
    );
  });

  it('reports an unknown thickness for a covering without one', () => {
    const construction = floorCut(
      fullConfiguration({
        rooms: [bedroom([select(CATEGORY.floor, PRODUCTS.carpet.id)])],
      }),
    );
    expect(layerOf(construction, 'covering').thicknessMm).toBeNull();
    expect(construction?.thicknessKnown).toBe(false);
  });
});
