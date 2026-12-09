import { describe, expect, it } from 'vitest';
import {
  type Configuration,
  type Construction,
  cuts,
  estimate,
  type PricingData,
  type TemplateLayer,
} from '../src';
import {
  CATEGORY,
  fullConfiguration,
  PRODUCT,
  partialConfiguration,
  RULE,
  room,
  scopeData,
  select,
} from './fixtures/scope';
import { finish, layer, template } from './support/cuts-templates';

const ALL_LEVELS = ['ROUGH', 'PRE_FINISH', 'LIVED_IN'] as const;

const finishWith = (key: string, hatch: TemplateLayer['hatch']) => ({
  ...finish(key),
  hatch,
});

const paintWalls = template(
  'tpl-wall-paint',
  [
    finishWith('paint', 'paint'),
    layer(
      'putty',
      { kind: 'PREP', ruleId: RULE.basePlaster },
      { hatch: 'putty', thicknessMm: 2 },
    ),
    layer(
      'plaster',
      { kind: 'BASE', ruleId: RULE.basePlaster },
      { hatch: 'plaster', thicknessMm: 15 },
    ),
    layer(
      'wall_base',
      { kind: 'NONE' },
      { hatch: 'brick', thicknessMm: 120, existingFrom: [...ALL_LEVELS] },
    ),
  ],
  { surface: 'WALLS', categoryId: CATEGORY.wallPaint },
);

const tileWalls = template(
  'tpl-wall-tile',
  [
    finishWith('tile', 'tile'),
    layer(
      'glue',
      { kind: 'ACCESSORY', coefficientKey: 'tile_glue' },
      { hatch: 'glue', thicknessMm: 3 },
    ),
    layer('primer', { kind: 'PREP' }, { hatch: 'glue', thicknessMm: 1 }),
    layer(
      'plaster',
      { kind: 'BASE', ruleId: RULE.basePlaster },
      { hatch: 'plaster', thicknessMm: 15 },
    ),
    layer(
      'wall_base',
      { kind: 'NONE' },
      { hatch: 'brick', thicknessMm: 120, existingFrom: [...ALL_LEVELS] },
    ),
  ],
  { surface: 'WALLS', categoryId: CATEGORY.wallTile },
);

const stretchCeiling = template(
  'tpl-ceiling-stretch',
  [
    finishWith('canvas', 'membrane'),
    layer('gap', { kind: 'NONE' }, { hatch: 'air', thicknessMm: 60 }),
    layer(
      'slab',
      { kind: 'NONE' },
      { hatch: 'concrete', thicknessMm: 150, existingFrom: [...ALL_LEVELS] },
    ),
  ],
  { surface: 'CEILING', categoryId: CATEGORY.ceiling },
);

const data: PricingData = {
  ...scopeData,
  accessories: { tile_glue: { en: 'Tile glue', uk: 'Клей для плитки' } },
  layerTemplates: [paintWalls, tileWalls, stretchCeiling],
};

const run = (configuration: Configuration, pricing: PricingData = data) => {
  const result = estimate(configuration, pricing);
  return { result, output: cuts(configuration, pricing, result) };
};

const only = <T>(value: T | undefined): T => {
  if (value === undefined) {
    throw new Error('value not found');
  }
  return value;
};

const constructionOf = (
  configuration: Configuration,
  surface: Construction['surface'],
  index = 0,
) =>
  only(
    run(configuration)
      .output.rooms[0]?.constructions.filter((item) => item.surface === surface)
      .at(index),
  );

const keysOf = (construction: Construction) =>
  construction.layers.map((item) => item.key);

const layerOf = (construction: Construction, key: string) =>
  only(construction.layers.find((item) => item.key === key));

const bedroom = (selections: ReturnType<typeof select>[]) =>
  room('a', { selections });

describe('wall paint', () => {
  const selections = [select(CATEGORY.wallPaint, PRODUCT.wallPaint)];

  it('lists paint, putty, plaster and the wall base top to bottom', () => {
    const configuration = fullConfiguration({ rooms: [bedroom(selections)] });
    const construction = constructionOf(configuration, 'WALLS');
    expect(keysOf(construction)).toEqual([
      'paint',
      'putty',
      'plaster',
      'wall_base',
    ]);
    expect(construction.layers.map((item) => item.hatch)).toEqual([
      'paint',
      'putty',
      'plaster',
      'brick',
    ]);
  });

  it('marks the base as existing and the plaster as included in the base package', () => {
    const configuration = fullConfiguration({ rooms: [bedroom(selections)] });
    const construction = constructionOf(configuration, 'WALLS');
    expect(layerOf(construction, 'plaster').status).toBe('INCLUDED');
    expect(layerOf(construction, 'putty').status).toBe('INCLUDED');
    expect(layerOf(construction, 'wall_base').status).toBe('EXISTING');
    expect(construction.totalThicknessMm).toBe(137);
  });
});

describe('prep layer bound to a base rule', () => {
  const selections = [select(CATEGORY.wallPaint, PRODUCT.wallPaint)];

  it('is included with the base line as source in FULL', () => {
    const construction = constructionOf(
      fullConfiguration({ rooms: [bedroom(selections)] }),
      'WALLS',
    );
    expect(layerOf(construction, 'putty')).toMatchObject({
      status: 'INCLUDED',
      amountCents: null,
      sources: [{ lineId: `BASE:${RULE.basePlaster}` }],
    });
  });

  it('still claims the prep components in PARTIAL', () => {
    const configuration = partialConfiguration({
      rooms: [bedroom(selections)],
    });
    const { output, result } = run(configuration);
    const construction = only(output.rooms[0]?.constructions[0]);
    const line = result.lines.find((item) => item.section === 'MATERIALS');
    const prep = line?.components?.find((item) => item.kind === 'PREP');
    expect(prep).toBeDefined();
    expect(layerOf(construction, 'putty')).toMatchObject({
      status: 'NEW',
      amountCents: prep?.amountCents,
      sources: [{ lineId: line?.id, component: 'PREP' }],
    });
  });

  it('keeps a prep layer without a rule new and unpriced in FULL', () => {
    const construction = constructionOf(
      fullConfiguration({
        rooms: [bedroom([select(CATEGORY.wallTile, PRODUCT.wallTile)])],
      }),
      'WALLS',
    );
    expect(layerOf(construction, 'primer')).toMatchObject({
      status: 'NEW',
      amountCents: null,
      sources: [],
    });
  });
});

describe('base-bound layers when the base rule charges nothing', () => {
  const selections = [select(CATEGORY.wallPaint, PRODUCT.wallPaint)];

  it('marks plaster and putty existing and unpriced where the base line is absent', () => {
    for (const finishLevel of ['PRE_FINISH', 'LIVED_IN'] as const) {
      const configuration = fullConfiguration({
        finishLevel,
        rooms: [bedroom(selections)],
      });
      expect(
        run(configuration).result.lines.some(
          (line) => line.id === `BASE:${RULE.basePlaster}`,
        ),
      ).toBe(false);
      const construction = constructionOf(configuration, 'WALLS');
      for (const key of ['plaster', 'putty']) {
        expect(layerOf(construction, key)).toMatchObject({
          status: 'EXISTING',
          amountCents: 0,
          sources: [],
        });
      }
    }
  });

  it('keeps plaster and putty included with the base line where it is charged', () => {
    const construction = constructionOf(
      fullConfiguration({ rooms: [bedroom(selections)] }),
      'WALLS',
    );
    for (const key of ['plaster', 'putty']) {
      expect(layerOf(construction, key)).toMatchObject({
        status: 'INCLUDED',
        sources: [{ lineId: `BASE:${RULE.basePlaster}` }],
      });
    }
  });
});

describe('stretch ceiling', () => {
  const selections = [select(CATEGORY.ceiling, PRODUCT.ceiling)];

  it('lists the canvas, the air gap and the slab', () => {
    const configuration = fullConfiguration({ rooms: [bedroom(selections)] });
    const construction = constructionOf(configuration, 'CEILING');
    expect(keysOf(construction)).toEqual(['canvas', 'gap', 'slab']);
    expect(construction.layers.map((item) => item.hatch)).toEqual([
      'membrane',
      'air',
      'concrete',
    ]);
    expect(layerOf(construction, 'slab').status).toBe('EXISTING');
  });
});

describe('tile to half height and paint above', () => {
  const selections = [
    {
      categoryId: CATEGORY.wallTile,
      productId: PRODUCT.wallTile,
      areaShare: 50,
    },
    {
      categoryId: CATEGORY.wallPaint,
      productId: PRODUCT.wallPaint,
      areaShare: 50,
    },
  ];
  const configuration = fullConfiguration({ rooms: [bedroom(selections)] });

  it('creates two wall constructions with their shares', () => {
    const walls = only(run(configuration).output.rooms[0]).constructions.filter(
      (item) => item.surface === 'WALLS',
    );
    expect(walls.map((item) => item.categoryId)).toEqual([
      CATEGORY.wallTile,
      CATEGORY.wallPaint,
    ]);
    expect(walls.map((item) => item.areaShare)).toEqual([50, 50]);
    expect(keysOf(only(walls[0]))).toContain('glue');
    expect(keysOf(only(walls[1]))).not.toContain('glue');
  });
});

describe('sum invariant of walls and ceiling', () => {
  const selections = [
    {
      categoryId: CATEGORY.wallTile,
      productId: PRODUCT.wallTile,
      areaShare: 50,
    },
    {
      categoryId: CATEGORY.wallPaint,
      productId: PRODUCT.wallPaint,
      areaShare: 50,
    },
    select(CATEGORY.ceiling, PRODUCT.ceiling),
  ];
  const configurations: [string, Configuration][] = [
    ['FULL', fullConfiguration({ rooms: [bedroom(selections)] })],
    ['PARTIAL', partialConfiguration({ rooms: [bedroom(selections)] })],
  ];

  it.each(configurations)('holds in %s', (_label, configuration) => {
    const { output, result } = run(configuration);
    const constructions = only(output.rooms[0]).constructions;
    const total = constructions.reduce(
      (sum, item) =>
        sum +
        item.layers
          .filter((entry) => entry.status === 'NEW')
          .reduce((inner, entry) => inner + (entry.amountCents ?? 0), 0),
      0,
    );
    const lines = result.lines
      .filter((line) => line.section === 'MATERIALS')
      .reduce((sum, line) => sum + line.amountCents, 0);
    expect(constructions).toHaveLength(3);
    expect(total).toBe(lines);
    expect(total).toBeGreaterThan(0);
  });
});
