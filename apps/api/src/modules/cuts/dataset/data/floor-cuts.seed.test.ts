import {
  type Configuration,
  type Construction,
  cardTags,
  cuts,
  estimate,
  type PricingData,
} from '@roomwise/calc-engine';
import { beforeAll, describe, expect, it } from 'vitest';
import { seedPricingData } from '../../../../../test/support/seed-pricing-data';
import { categoryIds } from '../../../catalog/dataset/data/categories';
import { optionIds } from '../../../catalog/dataset/data/options';
import { productIds } from '../../../catalog/dataset/data/products';
import { ruleIds } from '../../../pricing/dataset/data/rules';
import { compatibilityRuleIds } from './compatibility-rules';

const LAYER_KEYS = {
  laminate: ['covering', 'underlay', 'primer', 'screed', 'slab'],
  tile: ['covering', 'glue', 'primer', 'screed', 'slab'],
  heatedTile: [
    'covering',
    'glue_heated',
    'heating_cable',
    'primer',
    'screed',
    'slab',
  ],
};

let data: PricingData;

beforeAll(async () => {
  data = await seedPricingData();
});

function configure(
  overrides: Partial<Configuration>,
  selections: Configuration['rooms'][number]['selections'],
  room: Partial<Configuration['rooms'][number]> = {},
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
        ...room,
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
    .filter((layer) => layer.status === 'NEW' || layer.status === 'PROBLEM')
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

describe('floor cut on seed data for a tile bathroom floor', () => {
  const bathroom = { roomTypeCode: 'BATHROOM' } as const;
  const heated = configure(
    { options: [{ optionId: optionIds.heatedFloor, roomClientIds: ['a'] }] },
    [tile],
    { ...bathroom, heatedFloor: true },
  );
  const cold = configure({}, [tile], bathroom);

  it('swaps the glue and adds the heating cable in a heated room', () => {
    const { constructions } = run(heated);
    const keys = constructions[0]?.layers.map((layer) => layer.key);

    expect(keys).toEqual(LAYER_KEYS.heatedTile);
    expect(
      layerOf(constructions[0], 'glue_heated').amountCents,
    ).toBeGreaterThan(0);
    expect(
      layerOf(constructions[0], 'heating_cable').amountCents,
    ).toBeGreaterThan(0);
  });

  it('keeps the heated glue out of the covering', () => {
    const heatedCovering = layerOf(run(heated).constructions[0], 'covering');
    const coldCovering = layerOf(run(cold).constructions[0], 'covering');

    expect(heatedCovering.amountCents).toBe(coldCovering.amountCents);
  });

  it('sums the new layers except the cable to the materials line', () => {
    const { result, constructions } = run(heated);
    const cable = layerOf(constructions[0], 'heating_cable').amountCents ?? 0;

    expect(newAmount(constructions[0]) - cable).toBe(
      lineOf(result, categoryIds.floorTile).amountCents,
    );
  });

  it('keeps the plain glue and no cable in a cold room', () => {
    const { result, constructions } = run(cold);

    expect(constructions[0]?.layers.map((layer) => layer.key)).toEqual(
      LAYER_KEYS.tile,
    );
    expect(layerOf(constructions[0], 'glue').amountCents).toBeGreaterThan(0);
    expect(newAmount(constructions[0])).toBe(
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

describe('compatibility rules on seed data', () => {
  const heatedBathroom = (selection: {
    categoryId: string;
    productId: string;
  }) =>
    configure(
      { options: [{ optionId: optionIds.heatedFloor, roomClientIds: ['a'] }] },
      [selection],
      { roomTypeCode: 'BATHROOM', heatedFloor: true },
    );

  it('marks parquet over a heating cable in a bathroom', () => {
    const { result, constructions } = run(
      heatedBathroom({
        categoryId: categoryIds.floorCovering,
        productId: productIds.whiteOakParquetPlank,
      }),
    );
    const [construction] = constructions;
    expect(layerOf(construction, 'covering').status).toBe('PROBLEM');
    expect(construction?.remarks.map((remark) => remark.ruleIds)).toEqual([
      [
        compatibilityRuleIds.coveringOverHeatingCable,
        compatibilityRuleIds.moistureResistantFloorBathroom,
      ],
    ]);
    expect(
      newAmount(construction) -
        (layerOf(construction, 'heating_cable').amountCents ?? 0),
    ).toBe(lineOf(result, categoryIds.floorCovering).amountCents);
  });

  it('keeps porcelain tile in a heated bathroom free of remarks', () => {
    const [construction] = run(heatedBathroom(tile)).constructions;
    expect(construction?.remarks).toEqual([]);
    expect(layerOf(construction, 'covering').status).toBe('NEW');
  });
});

describe('tile on a wall split with a gypsum board lining on seed data', () => {
  const heavyTile = productIds.naturalStoneWallTile;
  const splitWalls = configure({}, [
    { categoryId: categoryIds.wallTile, productId: heavyTile, areaShare: 50 },
    {
      categoryId: categoryIds.wallPaint,
      productId: productIds.paintedGypsumBoardWallLining,
      areaShare: 50,
    },
  ]);
  const heavyData = (): PricingData => ({
    ...data,
    products: data.products.map((item) =>
      item.id === heavyTile
        ? { ...item, attributes: { ...item.attributes, maxWeightKgSqm: 30 } }
        : item,
    ),
  });

  it('marks the tile finish layer of a too heavy tile', () => {
    const heavy = heavyData();
    const result = estimate(splitWalls, heavy);
    const construction = cuts(
      splitWalls,
      heavy,
      result,
    ).rooms[0]?.constructions.find(
      (item) => item.categoryId === categoryIds.wallTile,
    );

    expect(layerOf(construction, 'covering').status).toBe('PROBLEM');
    expect(construction?.remarks.flatMap((remark) => remark.ruleIds)).toEqual([
      compatibilityRuleIds.tileOnGypsumBoard,
    ]);
  });

  it('leaves the tile alone without the lining', () => {
    const heavy = heavyData();
    const tileOnly = configure({}, [
      { categoryId: categoryIds.wallTile, productId: heavyTile },
    ]);
    const construction = cuts(tileOnly, heavy, estimate(tileOnly, heavy))
      .rooms[0]?.constructions[0];

    expect(construction?.remarks).toEqual([]);
  });

  it('tags the heavy tile as too heavy for drywall beside the lining', () => {
    const tags = cardTags(
      { categoryId: categoryIds.wallTile, roomClientId: 'a' },
      splitWalls,
      heavyData(),
    );

    expect(tags[heavyTile]).toContainEqual({
      kind: 'bad',
      ruleId: compatibilityRuleIds.tileOnGypsumBoard,
    });
    expect(tags[productIds.whiteGlossyWallTile]).toContainEqual({
      kind: 'ok',
      ruleId: compatibilityRuleIds.tileOnGypsumBoard,
    });
  });
});
