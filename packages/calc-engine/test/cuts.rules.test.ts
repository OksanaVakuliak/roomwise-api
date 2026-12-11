import { describe, expect, it } from 'vitest';
import {
  type CompatibilityRule,
  CompatibilityRuleSchema,
  type Configuration,
  type Construction,
  CutsSchema,
  cardTags,
  cuts,
  estimate,
  type PricingData,
  type PricingProduct,
  type RoomConfiguration,
} from '../src';
import { numberRemarks } from '../src/cuts/rules';
import {
  CATEGORY,
  fullConfiguration,
  PRODUCT,
  room,
  scopeData,
  select,
} from './fixtures/scope';
import { finish, layer, template } from './support/cuts-templates';

const floorLine = 'MATERIALS:a:cat-floor';

const messageOf = (id: string) => {
  const text = { title: `${id} title`, text: `${id} text`, suggestion: id };
  return { uk: text, en: text };
};

const rule = (
  id: string,
  overrides: Partial<CompatibilityRule> = {},
): CompatibilityRule =>
  CompatibilityRuleSchema.parse({
    id,
    key: id,
    severity: 'PROBLEM',
    subject: { surface: 'FLOOR' },
    context: {},
    requires: { attribute: 'heatedFloorCompatible', equals: true },
    message: messageOf(id),
    tag: { ok: { en: 'ok', uk: 'ок' }, bad: { en: 'bad', uk: 'погано' } },
    sortOrder: 0,
    ...overrides,
  });

const heatRule = rule('r-heat', { context: { heatedFloor: true } });
const wetRule = rule('r-wet', {
  context: { roomTypeCodes: ['BATHROOM'] },
  requires: { attribute: 'moistureResistant', equals: true },
});
const gypsumRule = rule('r-gypsum', {
  subject: { surface: 'WALLS', categoryId: CATEGORY.wallTile },
  context: { layerKeys: ['gypsum_board'] },
  requires: { attribute: 'maxWeightKgSqm', max: 25 },
});
const suspendedRule = rule('r-suspended', {
  subject: { surface: 'CEILING' },
  context: { layerKeys: ['suspension_frame'] },
  requires: { attribute: 'maxWeightKgSqm', max: 15 },
});

const product = (
  id: string,
  categoryId: string,
  priceCents: number,
  overrides: Partial<PricingProduct> = {},
): PricingProduct => ({
  id,
  categoryId,
  materialTypeId: 'mt-generic',
  priceCents,
  unit: 'SQM',
  wastePercentOverride: null,
  heatedFloorCompatible: true,
  available: true,
  ...overrides,
});

const floorProduct = (
  id: string,
  priceCents: number,
  overrides: Partial<PricingProduct> = {},
) => product(id, CATEGORY.floor, priceCents, overrides);

const floorTemplate = template('tpl-floor', [
  layer('plaster', { kind: 'NONE' }, { thicknessMm: 12 }),
  finish('covering'),
]);
const wallsTemplate = template(
  'tpl-walls',
  [
    layer('gypsum_board', { kind: 'NONE' }, { thicknessMm: 12 }),
    finish('wall_finish'),
  ],
  { surface: 'WALLS' },
);
const lightWallsTemplate = template(
  'tpl-walls-light',
  [finish('wall_finish')],
  { surface: 'WALLS', materialTypeId: 'mt-light' },
);
const ceilingTemplate = template(
  'tpl-ceiling',
  [
    layer('suspension_frame', { kind: 'NONE' }, { thicknessMm: 40 }),
    finish('ceiling_finish'),
  ],
  { surface: 'CEILING' },
);

const dataOf = (
  rules: CompatibilityRule[],
  overrides: Partial<PricingData> = {},
): PricingData => ({
  ...scopeData,
  materialTypes: [
    ...scopeData.materialTypes,
    { id: 'mt-light', code: 'LIGHT', surfacePrep: 'FULL' },
  ],
  products: [
    floorProduct('f-ok', 2000),
    floorProduct('f-bad', 1500, {
      heatedFloorCompatible: false,
      attributes: { moistureResistant: false },
    }),
    ...scopeData.products.filter((item) => item.categoryId !== CATEGORY.floor),
  ],
  layerTemplates: [
    floorTemplate,
    wallsTemplate,
    lightWallsTemplate,
    ceilingTemplate,
  ],
  compatibilityRules: rules,
  ...overrides,
});

const heatedRoom = (productId: string, clientId = 'a'): RoomConfiguration =>
  room(clientId, {
    heatedFloor: true,
    selections: [select(CATEGORY.floor, productId)],
  });

const configurationOf = (...rooms: RoomConfiguration[]): Configuration =>
  fullConfiguration({ rooms });

const run = (configuration: Configuration, data: PricingData) => {
  const result = estimate(configuration, data);
  const output = cuts(configuration, data, result);
  expect(() => CutsSchema.parse(output)).not.toThrow();
  return { result, output };
};

const constructionsOf = (
  configuration: Configuration,
  data: PricingData,
): Construction[] =>
  run(configuration, data).output.rooms.flatMap((item) => item.constructions);

const firstOf = (configuration: Configuration, data: PricingData) => {
  const found = constructionsOf(configuration, data)[0];
  if (found === undefined) {
    throw new Error('construction not found');
  }
  return found;
};

const statusOf = (construction: Construction, key: string) =>
  construction.layers.find((item) => item.key === key)?.status;

const totalOf = (configuration: Configuration, data: PricingData) =>
  estimate(configuration, data).totals.usdCents;

const sumOfPriced = (construction: Construction) =>
  construction.layers
    .filter((item) => item.status === 'NEW' || item.status === 'PROBLEM')
    .reduce((sum, item) => sum + (item.amountCents ?? 0), 0);

describe('covering over a heating cable', () => {
  const data = dataOf([heatRule]);

  it('marks an incompatible covering in a heated room', () => {
    const construction = firstOf(configurationOf(heatedRoom('f-bad')), data);
    expect(statusOf(construction, 'covering')).toBe('PROBLEM');
    expect(construction.remarks).toMatchObject([
      {
        number: 1,
        layerKey: 'covering',
        ruleIds: ['r-heat'],
        severity: 'PROBLEM',
        messages: [messageOf('r-heat')],
      },
    ]);
    expect(
      construction.layers.find((item) => item.key === 'covering')?.revision,
    ).toBe(1);
  });

  it('stays silent for a compatible covering', () => {
    const construction = firstOf(configurationOf(heatedRoom('f-ok')), data);
    expect(statusOf(construction, 'covering')).toBe('NEW');
    expect(construction.remarks).toEqual([]);
    expect(construction.hints).toEqual([]);
  });

  it('stays silent in a room without heated floor', () => {
    const cold = room('a', {
      selections: [select(CATEGORY.floor, 'f-bad')],
    });
    const construction = firstOf(configurationOf(cold), data);
    expect(statusOf(construction, 'covering')).toBe('NEW');
    expect(construction.remarks).toEqual([]);
  });

  it('ignores a selection without a product', () => {
    const empty = room('a', {
      heatedFloor: true,
      selections: [{ categoryId: CATEGORY.floor, productId: null }],
    });
    expect(firstOf(configurationOf(empty), data).remarks).toEqual([]);
  });
});

describe('moisture resistance in a bathroom', () => {
  const data = dataOf([wetRule], {
    products: [
      floorProduct('f-wet', 2000, { attributes: { moistureResistant: true } }),
      floorProduct('f-dry', 2000, { attributes: { moistureResistant: false } }),
      floorProduct('f-unknown', 2000),
    ],
  });
  const inRoom = (roomTypeCode: 'BATHROOM' | 'BEDROOM', productId: string) =>
    configurationOf(
      room('a', {
        roomTypeCode,
        selections: [select(CATEGORY.floor, productId)],
      }),
    );

  it('marks a product that is not moisture resistant', () => {
    expect(firstOf(inRoom('BATHROOM', 'f-dry'), data).remarks).toHaveLength(1);
  });

  it('ignores the rule when the product lacks the attribute', () => {
    expect(firstOf(inRoom('BATHROOM', 'f-unknown'), data).remarks).toEqual([]);
  });

  it('stays silent for a moisture resistant product', () => {
    expect(firstOf(inRoom('BATHROOM', 'f-wet'), data).remarks).toEqual([]);
  });

  it('stays silent in another room type', () => {
    expect(firstOf(inRoom('BEDROOM', 'f-dry'), data).remarks).toEqual([]);
  });

  it('applies to walls when the subject says so', () => {
    const walls = dataOf([{ ...wetRule, subject: { surface: 'WALLS' } }]);
    const wallsData = {
      ...walls,
      products: walls.products.map((item) =>
        item.id === PRODUCT.wallPaint
          ? { ...item, attributes: { moistureResistant: false } }
          : item,
      ),
    };
    const bathroom = room('a', {
      roomTypeCode: 'BATHROOM',
      selections: [select(CATEGORY.wallPaint, PRODUCT.wallPaint)],
    });
    const construction = firstOf(configurationOf(bathroom), wallsData);
    expect(construction.surface).toBe('WALLS');
    expect(statusOf(construction, 'wall_finish')).toBe('PROBLEM');
  });
});

describe('tile on gypsum board', () => {
  const wallProducts = [
    product('w-heavy', CATEGORY.wallTile, 3000, {
      attributes: { maxWeightKgSqm: 30 },
    }),
    product('w-light', CATEGORY.wallTile, 3000, {
      attributes: { maxWeightKgSqm: 20 },
    }),
    product('w-unknown', CATEGORY.wallTile, 3000),
    product(PRODUCT.wallPaint, CATEGORY.wallPaint, 1000, {
      attributes: { maxWeightKgSqm: 90 },
    }),
  ];
  const data = dataOf([gypsumRule], { products: wallProducts });
  const tiled = (productId: string) =>
    configurationOf(
      room('a', { selections: [select(CATEGORY.wallTile, productId)] }),
    );

  it('marks a tile heavier than the limit', () => {
    const construction = firstOf(tiled('w-heavy'), data);
    expect(statusOf(construction, 'wall_finish')).toBe('PROBLEM');
    expect(construction.remarks[0]?.ruleIds).toEqual(['r-gypsum']);
  });

  it('stays silent for a light tile', () => {
    expect(firstOf(tiled('w-light'), data).remarks).toEqual([]);
  });

  it('does not fire when the weight is missing', () => {
    expect(firstOf(tiled('w-unknown'), data).remarks).toEqual([]);
  });

  it('stays silent when the template has no gypsum board', () => {
    const plain = { ...data, layerTemplates: [lightWallsTemplate] };
    const light = {
      ...plain,
      products: [
        product('w-heavy', CATEGORY.wallTile, 3000, {
          materialTypeId: 'mt-light',
          attributes: { maxWeightKgSqm: 30 },
        }),
      ],
    };
    expect(firstOf(tiled('w-heavy'), light).remarks).toEqual([]);
  });

  it('stays silent for another category', () => {
    const painted = configurationOf(
      room('a', {
        selections: [select(CATEGORY.wallPaint, PRODUCT.wallPaint)],
      }),
    );
    expect(firstOf(painted, data).remarks).toEqual([]);
  });
});

describe('heavy covering on a suspended ceiling', () => {
  const data = dataOf([suspendedRule], {
    products: [
      product('c-heavy', CATEGORY.ceiling, 600, {
        attributes: { maxWeightKgSqm: 20 },
      }),
      product('c-light', CATEGORY.ceiling, 600, {
        attributes: { maxWeightKgSqm: 10 },
      }),
      product('c-unknown', CATEGORY.ceiling, 600),
    ],
  });
  const ceilingOf = (productId: string) =>
    configurationOf(
      room('a', { selections: [select(CATEGORY.ceiling, productId)] }),
    );

  it('marks a covering heavier than the limit', () => {
    const construction = firstOf(ceilingOf('c-heavy'), data);
    expect(statusOf(construction, 'ceiling_finish')).toBe('PROBLEM');
  });

  it('stays silent for a light covering', () => {
    expect(firstOf(ceilingOf('c-light'), data).remarks).toEqual([]);
  });

  it('does not fire when the weight is missing', () => {
    expect(firstOf(ceilingOf('c-unknown'), data).remarks).toEqual([]);
  });
});

describe('context', () => {
  const optionRule = rule('r-option', {
    context: { optionIds: ['opt-extra'] },
  });
  const optionData = dataOf([optionRule]);
  const withOption = (roomClientIds: string[]): Configuration => ({
    ...fullConfiguration({
      scope: 'PARTIAL',
      totalAreaSqm: null,
      rooms: [
        room('a', { selections: [select(CATEGORY.floor, 'f-bad')] }),
        room('b', { selections: [select(CATEGORY.floor, 'f-bad')] }),
      ],
    }),
    options: [{ optionId: 'opt-extra', roomClientIds }],
  });

  it('requires a listed option in the room', () => {
    const [first, second] = constructionsOf(withOption(['a']), optionData);
    expect(first?.remarks).toHaveLength(1);
    expect(second?.remarks).toEqual([]);
  });

  it('requires every given condition', () => {
    const both = dataOf([
      rule('r-both', {
        context: { heatedFloor: true, roomTypeCodes: ['BATHROOM'] },
      }),
    ]);
    const bathroom = (heatedFloor: boolean) =>
      configurationOf(
        room('a', {
          roomTypeCode: 'BATHROOM',
          heatedFloor,
          selections: [select(CATEGORY.floor, 'f-bad')],
        }),
      );
    expect(firstOf(bathroom(true), both).remarks).toHaveLength(1);
    expect(firstOf(bathroom(false), both).remarks).toEqual([]);
  });

  it('accepts any layer key of the list', () => {
    const anyKey = dataOf([
      rule('r-key', { context: { layerKeys: ['missing', 'plaster'] } }),
    ]);
    expect(
      firstOf(configurationOf(heatedRoom('f-bad')), anyKey).remarks,
    ).toHaveLength(1);
  });
});

describe('surface layer keys', () => {
  const surfaceRule = rule('r-surface', {
    subject: { surface: 'WALLS', categoryId: CATEGORY.wallTile },
    context: { surfaceLayerKeys: ['gypsum_board'] },
    requires: { attribute: 'maxWeightKgSqm', max: 25 },
  });
  const ceilingRule = rule('r-ceiling-frame', {
    subject: { surface: 'WALLS', categoryId: CATEGORY.wallTile },
    context: { surfaceLayerKeys: ['suspension_frame'] },
    requires: { attribute: 'maxWeightKgSqm', max: 25 },
  });
  const products = [
    product('w-heavy', CATEGORY.wallTile, 3000, {
      materialTypeId: 'mt-light',
      attributes: { maxWeightKgSqm: 30 },
    }),
    product(PRODUCT.wallPaint, CATEGORY.wallPaint, 1000),
    product(PRODUCT.ceiling, CATEGORY.ceiling, 600),
  ];
  const data = dataOf([surfaceRule, ceilingRule], { products });
  const tile = select(CATEGORY.wallTile, 'w-heavy');
  const paint = select(CATEGORY.wallPaint, PRODUCT.wallPaint);
  const tileOf = (configuration: Configuration) =>
    constructionsOf(configuration, data).find(
      (item) => item.categoryId === CATEGORY.wallTile,
    );

  it('fires when another construction of the same surface has the layer', () => {
    const construction = tileOf(
      configurationOf(room('a', { selections: [tile, paint] })),
    );
    expect(
      construction?.layers.find((item) => item.key === 'wall_finish')?.status,
    ).toBe('PROBLEM');
    expect(construction?.remarks[0]?.ruleIds).toEqual(['r-surface']);
  });

  it('ignores a sibling with a zero share on the surface', () => {
    const configuration = configurationOf(
      room('a', {
        selections: [
          { ...tile, areaShare: 100 },
          { ...paint, areaShare: 0 },
        ],
      }),
    );
    const output = cuts(configuration, data, estimate(configuration, data));
    const construction = output.rooms
      .flatMap((item) => item.constructions)
      .find((item) => item.categoryId === CATEGORY.wallTile);
    expect(construction?.remarks).toEqual([]);
  });

  it('fires for a sibling with a positive share on the surface', () => {
    const construction = tileOf(
      configurationOf(
        room('a', {
          selections: [
            { ...tile, areaShare: 60 },
            { ...paint, areaShare: 40 },
          ],
        }),
      ),
    );
    expect(construction?.remarks[0]?.ruleIds).toEqual(['r-surface']);
  });

  it('stays silent when nothing on the surface has the layer', () => {
    const construction = tileOf(
      configurationOf(room('a', { selections: [tile] })),
    );
    expect(construction?.remarks).toEqual([]);
  });

  it('stays silent when only another room has the layer', () => {
    const construction = tileOf(
      configurationOf(
        room('a', { selections: [tile] }),
        room('b', { selections: [paint] }),
      ),
    );
    expect(construction?.remarks).toEqual([]);
  });

  it('stays silent when the layer belongs to another surface', () => {
    const construction = tileOf(
      configurationOf(
        room('a', {
          selections: [tile, select(CATEGORY.ceiling, PRODUCT.ceiling)],
        }),
      ),
    );
    expect(construction?.remarks).toEqual([]);
  });

  it('shows the bad card tag for a heavy tile beside such a construction', () => {
    const input = { categoryId: CATEGORY.wallTile, roomClientId: 'a' };
    const beside = configurationOf(room('a', { selections: [paint] }));
    const alone = configurationOf(room('a'));
    expect(cardTags(input, beside, data)['w-heavy']).toEqual([
      { kind: 'bad', ruleId: 'r-surface' },
    ]);
    expect(cardTags(input, alone, data)['w-heavy']).toEqual([]);
  });
});

describe('remarks', () => {
  it('collects several rules on one layer in rule order', () => {
    const data = dataOf([
      rule('r-b', {
        key: 'b',
        sortOrder: 2,
        context: { roomTypeCodes: ['BATHROOM'] },
        requires: { attribute: 'moistureResistant', equals: true },
      }),
      rule('r-z', { key: 'z', sortOrder: 1, context: { heatedFloor: true } }),
      rule('r-a', { key: 'a', sortOrder: 1, context: { heatedFloor: true } }),
    ]);
    const bathroom = room('a', {
      roomTypeCode: 'BATHROOM',
      heatedFloor: true,
      selections: [select(CATEGORY.floor, 'f-bad')],
    });
    const construction = firstOf(configurationOf(bathroom), data);
    expect(construction.remarks).toHaveLength(1);
    expect(construction.remarks[0]?.ruleIds).toEqual(['r-a', 'r-z', 'r-b']);
    expect(construction.remarks[0]?.messages).toEqual([
      messageOf('r-a'),
      messageOf('r-z'),
      messageOf('r-b'),
    ]);
  });

  it('numbers remarks from one in each construction', () => {
    const data = dataOf([heatRule, wetRule, gypsumRule], {
      products: [
        floorProduct('f-bad', 1500, { heatedFloorCompatible: false }),
        product('w-heavy', CATEGORY.wallTile, 3000, {
          attributes: { maxWeightKgSqm: 30 },
        }),
      ],
    });
    const configuration = configurationOf(
      room('a', {
        heatedFloor: true,
        selections: [
          select(CATEGORY.floor, 'f-bad'),
          select(CATEGORY.wallTile, 'w-heavy'),
        ],
      }),
    );
    const constructions = constructionsOf(configuration, data);
    expect(constructions.map((item) => item.remarks[0]?.number)).toEqual([
      1, 1,
    ]);
  });

  it('numbers marked layers top-down and gives them their revision', () => {
    const marks = [
      { layerKey: 'third', rules: [heatRule] },
      { layerKey: 'first', rules: [wetRule, heatRule] },
    ];
    const remarks = numberRemarks(['first', 'second', 'third'], marks);
    expect(remarks.map((item) => [item.number, item.layerKey])).toEqual([
      [1, 'first'],
      [2, 'third'],
    ]);
    expect(remarks[0]?.ruleIds).toEqual(['r-wet', 'r-heat']);
  });

  it('marks only the first finish layer when there are several', () => {
    const twoFinishes = template('tpl-floor-two', [
      finish('top'),
      layer('plaster', { kind: 'NONE' }, { thicknessMm: 12 }),
      finish('bottom'),
    ]);
    const data = dataOf([heatRule], { layerTemplates: [twoFinishes] });
    const construction = firstOf(configurationOf(heatedRoom('f-bad')), data);
    expect(statusOf(construction, 'top')).toBe('PROBLEM');
    expect(statusOf(construction, 'bottom')).toBe('NEW');
    expect(construction.layers.map((item) => item.revision)).toEqual([
      1,
      null,
      null,
    ]);
  });

  it('leaves unmarked layers without a revision', () => {
    const construction = firstOf(
      configurationOf(heatedRoom('f-bad')),
      dataOf([heatRule]),
    );
    expect(construction.layers.map((item) => item.revision)).toEqual([null, 1]);
  });
});

describe('hints', () => {
  const hint = rule('r-hint', {
    severity: 'HINT',
    context: { heatedFloor: true },
  });
  const data = dataOf([hint]);

  it('goes to hints and does not change the status', () => {
    const construction = firstOf(configurationOf(heatedRoom('f-bad')), data);
    expect(construction.remarks).toEqual([]);
    expect(construction.hints).toEqual([
      { ruleId: 'r-hint', layerKey: 'covering', message: messageOf('r-hint') },
    ]);
    expect(statusOf(construction, 'covering')).toBe('NEW');
    expect(construction.layers.every((item) => item.revision === null)).toBe(
      true,
    );
  });

  it('is silent for a compatible product', () => {
    expect(firstOf(configurationOf(heatedRoom('f-ok')), data).hints).toEqual(
      [],
    );
  });

  it('keeps hints beside a problem', () => {
    const both = dataOf([heatRule, hint]);
    const construction = firstOf(configurationOf(heatedRoom('f-bad')), both);
    expect(construction.remarks).toHaveLength(1);
    expect(construction.hints).toHaveLength(1);
  });
});

describe('price of a marked layer', () => {
  const configuration = configurationOf(heatedRoom('f-bad'));

  it('keeps the amount and the sum with the material lines', () => {
    const plain = run(configuration, dataOf([]));
    const marked = run(configuration, dataOf([heatRule]));
    const before = plain.output.rooms[0]?.constructions[0];
    const after = marked.output.rooms[0]?.constructions[0];
    const layerOf = (construction: Construction | undefined) =>
      construction?.layers.find((item) => item.key === 'covering');
    expect(layerOf(after)?.status).toBe('PROBLEM');
    expect(layerOf(after)?.amountCents).toBe(layerOf(before)?.amountCents);
    expect(layerOf(after)?.sources).toEqual(layerOf(before)?.sources);
    const line = marked.result.lines.find((item) => item.id === floorLine);
    expect(after === undefined ? 0 : sumOfPriced(after)).toBe(
      line?.amountCents,
    );
    expect(line?.amountCents).toBeGreaterThan(0);
  });
});

describe('replacement', () => {
  const catalog = (...products: PricingProduct[]) =>
    dataOf([heatRule], { products });
  const bad = floorProduct('f-bad', 2000, { heatedFloorCompatible: false });
  const replacementOf = (configuration: Configuration, data: PricingData) =>
    firstOf(configuration, data).remarks[0]?.replacement;

  it('picks the compatible product with the smallest price change', () => {
    const data = catalog(
      bad,
      floorProduct('f-far', 3000),
      floorProduct('f-near', 2100),
      floorProduct('f-also-bad', 2050, { heatedFloorCompatible: false }),
      floorProduct('f-hidden', 2010, { available: false }),
    );
    const heated = heatedRoom('f-bad');
    const other = room('b', {
      selections: [select(CATEGORY.floor, 'f-bad')],
    });
    const configuration = configurationOf(heated, other);
    const replacement = replacementOf(configuration, data);
    const swapped = {
      ...heated,
      selections: [select(CATEGORY.floor, 'f-near')],
    };
    expect(replacement?.productId).toBe('f-near');
    expect(replacement?.deltaCents).toBe(
      totalOf(fullConfiguration({ rooms: [swapped] }), data) -
        totalOf(fullConfiguration({ rooms: [heated] }), data),
    );
    expect(replacement?.deltaCents).not.toBe(0);
  });

  it('skips a product the estimate cannot price', () => {
    const priced = catalog(
      bad,
      floorProduct('f-unpriced', 2010, { materialTypeId: 'mt-unpriced' }),
      floorProduct('f-near', 5000),
    );
    const data: PricingData = {
      ...priced,
      rules: [
        ...priced.rules,
        {
          id: 'rule-unpriced',
          level: 'MATERIAL_TYPE',
          categoryId: CATEGORY.floor,
          materialTypeId: 'mt-unpriced',
          name: { en: 'Unpriced', uk: 'Без ціни' },
          quantityFormula: 'floorArea',
          surface: 'FLOOR',
          baseComponent: false,
          costFormula: 'quantity * coef.missing_coefficient',
          laborFormula: null,
          sortOrder: 99,
        },
      ],
    };
    expect(replacementOf(configurationOf(heatedRoom('f-bad')), data)).toEqual(
      expect.objectContaining({ productId: 'f-near' }),
    );
  });

  it('skips a product that lacks the attribute of the fired rule', () => {
    const wet = rule('r-wet', {
      context: { roomTypeCodes: ['BATHROOM'] },
      requires: { attribute: 'moistureResistant', equals: true },
    });
    const data = dataOf([wet], {
      products: [
        floorProduct('f-dry', 2000, {
          attributes: { moistureResistant: false },
        }),
        floorProduct('f-unknown', 2010),
        floorProduct('f-wet', 2100, {
          attributes: { moistureResistant: true },
        }),
      ],
    });
    const bathroom = room('a', {
      roomTypeCode: 'BATHROOM',
      selections: [select(CATEGORY.floor, 'f-dry')],
    });
    expect(replacementOf(configurationOf(bathroom), data)?.productId).toBe(
      'f-wet',
    );
  });

  it('allows a cheaper product', () => {
    const data = catalog(bad, floorProduct('f-cheap', 1900));
    const replacement = replacementOf(
      configurationOf(heatedRoom('f-bad')),
      data,
    );
    expect(replacement?.productId).toBe('f-cheap');
    expect(replacement?.deltaCents).toBeLessThan(0);
  });

  it('prefers the earlier product in the catalog on a tie', () => {
    const data = catalog(
      bad,
      floorProduct('f-up', 2100),
      floorProduct('f-down', 1900),
    );
    const reversed = catalog(
      bad,
      floorProduct('f-down', 1900),
      floorProduct('f-up', 2100),
    );
    const configuration = configurationOf(heatedRoom('f-bad'));
    expect(replacementOf(configuration, data)?.productId).toBe('f-up');
    expect(replacementOf(configuration, reversed)?.productId).toBe('f-down');
  });

  it('omits the replacement when no product fits', () => {
    const data = catalog(
      bad,
      floorProduct('f-bad-2', 2100, { heatedFloorCompatible: false }),
      floorProduct('f-hidden', 2100, { available: false }),
    );
    const remark = firstOf(configurationOf(heatedRoom('f-bad')), data)
      .remarks[0];
    expect(remark).toBeDefined();
    expect(remark).not.toHaveProperty('replacement');
  });

  it('checks a candidate against its own construction', () => {
    const data = dataOf([gypsumRule], {
      products: [
        product('w-heavy', CATEGORY.wallTile, 3000, {
          attributes: { maxWeightKgSqm: 30 },
        }),
        product('w-heavy-2', CATEGORY.wallTile, 3010, {
          attributes: { maxWeightKgSqm: 30 },
        }),
        product('w-other', CATEGORY.wallTile, 3500, {
          materialTypeId: 'mt-light',
          attributes: { maxWeightKgSqm: 30 },
        }),
      ],
    });
    const configuration = configurationOf(
      room('a', { selections: [select(CATEGORY.wallTile, 'w-heavy')] }),
    );
    expect(replacementOf(configuration, data)?.productId).toBe('w-other');
  });
});

describe('cardTags', () => {
  const hint = rule('r-hint', {
    severity: 'HINT',
    key: 'z-hint',
    sortOrder: 5,
    requires: { attribute: 'moistureResistant', equals: true },
  });
  const data = dataOf([heatRule, hint], {
    products: [
      floorProduct('f-ok', 2000, { attributes: { moistureResistant: true } }),
      floorProduct('f-bad', 1500, { heatedFloorCompatible: false }),
      floorProduct('f-hidden', 1500, { available: false }),
      product(PRODUCT.wallPaint, CATEGORY.wallPaint, 1000),
    ],
  });
  const input = { categoryId: CATEGORY.floor, roomClientId: 'a' };

  it('tags every available product of the category in catalog order', () => {
    const configuration = configurationOf(heatedRoom('f-ok'));
    const tags = cardTags(input, configuration, data);
    expect(Object.keys(tags)).toEqual(['f-ok', 'f-bad']);
    expect(tags['f-ok']).toEqual([{ kind: 'ok', ruleId: 'r-heat' }]);
    expect(tags['f-bad']).toEqual([{ kind: 'bad', ruleId: 'r-heat' }]);
  });

  it('works for a room without a selection in the category', () => {
    const configuration = configurationOf(room('a', { heatedFloor: true }));
    expect(cardTags(input, configuration, data)['f-bad']).toHaveLength(1);
  });

  it('gives empty lists when no rule applies', () => {
    const cold = configurationOf(room('a'));
    const tags = cardTags(input, cold, data);
    expect(tags['f-ok']).toEqual([]);
    expect(cardTags(input, cold, dataOf([heatRule]))['f-bad']).toEqual([]);
  });

  it('returns nothing for an unknown room or category', () => {
    const configuration = configurationOf(heatedRoom('f-ok'));
    expect(
      cardTags({ ...input, roomClientId: 'zzz' }, configuration, data),
    ).toEqual({});
    expect(
      cardTags({ ...input, categoryId: 'zzz' }, configuration, data),
    ).toEqual({});
  });

  it('returns empty lists for a category without a cut surface', () => {
    const configuration = configurationOf(heatedRoom('f-ok'));
    const tags = cardTags(
      { categoryId: CATEGORY.skirting, roomClientId: 'a' },
      configuration,
      dataOf([heatRule], {
        products: [product(PRODUCT.skirting, CATEGORY.skirting, 400)],
      }),
    );
    expect(tags).toEqual({ [PRODUCT.skirting]: [] });
  });

  it('returns empty lists when there are no rules', () => {
    const configuration = configurationOf(heatedRoom('f-ok'));
    expect(cardTags(input, configuration, dataOf([]))).toEqual({
      'f-ok': [],
      'f-bad': [],
    });
  });
});

describe('without rules', () => {
  const configuration = configurationOf(heatedRoom('f-bad'));
  const { compatibilityRules: _omitted, ...withoutKey } = dataOf([]);

  it('gives the same output when the rules are empty or absent', () => {
    const absent = run(configuration, withoutKey).output;
    expect(run(configuration, dataOf([])).output).toEqual(absent);
    const construction = absent.rooms[0]?.constructions[0];
    expect(construction?.remarks).toEqual([]);
    expect(construction?.hints).toEqual([]);
    expect(construction?.layers.every((item) => item.status === 'NEW')).toBe(
      true,
    );
  });
});
