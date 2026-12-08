import {
  type Configuration,
  type Construction,
  cuts,
  estimate,
  type PricingData,
} from '@roomwise/calc-engine';
import { beforeAll, describe, expect, it } from 'vitest';
import { seedPricingData } from '../../../../../test/support/seed-pricing-data';
import { categoryIds } from '../../../catalog/dataset/data/categories';
import { productIds } from '../../../catalog/dataset/data/products';
import { ruleIds } from '../../../pricing/dataset/data/rules';

const LAYER_KEYS = {
  laminate: ['covering', 'underlay', 'primer', 'screed', 'slab'],
  tile: ['covering', 'glue', 'primer', 'screed', 'slab'],
};

let data: PricingData;

beforeAll(async () => {
  data = await seedPricingData();
});

function configure(
  overrides: Partial<Configuration>,
  selections: Configuration['rooms'][number]['selections'],
): Configuration {
  return {
    scope: 'FULL',
    finishLevel: 'ROUGH',
    totalAreaSqm: 60,
    balconyAreaSqm: 0,
    balconyTiles: false,
    currency: 'USD',
    options: [],
    rooms: [
      {
        clientId: 'a',
        roomTypeCode: 'BEDROOM',
        lengthM: 4,
        widthM: 3,
        heightM: 2.5,
        heatedFloor: false,
        selections,
      },
    ],
    ...overrides,
  };
}

function run(configuration: Configuration) {
  const result = estimate(configuration, data);
  const constructions =
    cuts(configuration, data, result).rooms[0]?.constructions ?? [];
  return { result, constructions };
}

function lineOf(result: ReturnType<typeof estimate>, categoryId: string) {
  const line = result.lines.find(
    (item) => item.id === `MATERIALS:a:${categoryId}`,
  );
  if (line?.status !== 'OK') {
    throw new Error(`materials line of ${categoryId} is missing`);
  }
  return line;
}

function layerOf(construction: Construction | undefined, key: string) {
  const layer = construction?.layers.find((item) => item.key === key);
  if (layer === undefined) {
    throw new Error(`layer ${key} is missing`);
  }
  return layer;
}

function newAmount(construction: Construction | undefined): number {
  return (construction?.layers ?? [])
    .filter((layer) => layer.status === 'NEW')
    .reduce((sum, layer) => sum + (layer.amountCents ?? 0), 0);
}

const laminate = {
  categoryId: categoryIds.floorCovering,
  productId: productIds.lightLaminateFlooring,
};
const tile = {
  categoryId: categoryIds.floorTile,
  productId: productIds.whiteMattePorcelainFloorTile,
};

describe('floor cut on seed data, rough finish, full scope', () => {
  it('stacks the laminate layers with the screed included and the slab existing', () => {
    const { constructions } = run(configure({}, [laminate]));

    expect(constructions).toHaveLength(1);
    expect(constructions[0]?.layers.map((layer) => layer.key)).toEqual(
      LAYER_KEYS.laminate,
    );
    expect(layerOf(constructions[0], 'screed')).toMatchObject({
      status: 'INCLUDED',
      amountCents: null,
      sources: [{ lineId: `BASE:${ruleIds.baseScreed}` }],
    });
    expect(layerOf(constructions[0], 'slab')).toMatchObject({
      status: 'EXISTING',
      amountCents: 0,
    });
  });

  it('prices the laminate and the underlay as the materials line', () => {
    const { result, constructions } = run(configure({}, [laminate]));
    const covering = layerOf(constructions[0], 'covering').amountCents ?? 0;
    const underlay = layerOf(constructions[0], 'underlay').amountCents ?? 0;

    expect(underlay).toBeGreaterThan(0);
    expect(covering + underlay).toBe(
      lineOf(result, categoryIds.floorCovering).amountCents,
    );
  });
});

describe('floor cut on seed data, lived-in finish, partial scope', () => {
  const configuration = configure(
    { scope: 'PARTIAL', finishLevel: 'LIVED_IN', totalAreaSqm: null },
    [laminate],
  );

  it('keeps the screed existing', () => {
    expect(
      layerOf(run(configuration).constructions[0], 'screed'),
    ).toMatchObject({ status: 'EXISTING', amountCents: 0 });
  });

  it('puts the preparation on the primer and sums to the materials line', () => {
    const { result, constructions } = run(configuration);
    const line = lineOf(result, categoryIds.floorCovering);
    const prep = line.components?.find((item) => item.kind === 'PREP');
    const primer = layerOf(constructions[0], 'primer');

    expect(prep?.amountCents).toBeGreaterThan(0);
    expect(primer.amountCents).toBe(prep?.amountCents);
    expect(primer.sources).toEqual([{ lineId: line.id, component: 'PREP' }]);
    expect(newAmount(constructions[0])).toBe(line.amountCents);
  });
});

describe('floor cut on seed data with two coverings', () => {
  const configuration = configure({}, [
    { ...laminate, areaShare: 60 },
    { ...tile, areaShare: 40 },
  ]);

  it('builds one construction per covering', () => {
    const { constructions } = run(configuration);

    expect(constructions.map((item) => item.areaShare)).toEqual([60, 40]);
    expect(
      constructions.map((item) => item.layers.map((layer) => layer.key)),
    ).toEqual([LAYER_KEYS.laminate, LAYER_KEYS.tile]);
  });

  it('sums the new layers of each covering to its materials line', () => {
    const { result, constructions } = run(configuration);

    expect(newAmount(constructions[0])).toBe(
      lineOf(result, categoryIds.floorCovering).amountCents,
    );
    expect(newAmount(constructions[1])).toBe(
      lineOf(result, categoryIds.floorTile).amountCents,
    );
  });
});

describe('floor cut on seed data for every covering', () => {
  const coverings = [
    ['parquet', categoryIds.floorCovering, productIds.whiteOakParquetPlank],
    ['vinyl', categoryIds.floorCovering, productIds.greySpcVinylPlank],
    ['carpet', categoryIds.floorCovering, productIds.warmGreyLoopCarpet],
    ['tile', categoryIds.floorTile, productIds.whiteMattePorcelainFloorTile],
  ] as const;
  const scopes: [string, Partial<Configuration>][] = [
    ['full scope', {}],
    [
      'partial scope',
      { scope: 'PARTIAL', finishLevel: 'LIVED_IN', totalAreaSqm: null },
    ],
  ];

  describe.each(scopes)('in %s', (_scope, overrides) => {
    it.each(coverings)(
      'sums the new layers of %s to the materials line',
      (_name, categoryId, productId) => {
        const { result, constructions } = run(
          configure(overrides, [{ categoryId, productId }]),
        );

        expect(constructions[0]?.thicknessKnown).toBe(true);
        expect(newAmount(constructions[0])).toBe(
          lineOf(result, categoryId).amountCents,
        );
      },
    );
  });
});
