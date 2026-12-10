import { describe, expect, it } from 'vitest';
import {
  type Configuration,
  type Construction,
  cuts,
  estimate,
  type PricingData,
  prepSharesOn,
} from '../src';
import { draftsOfRoom } from '../src/cuts/drafts';
import { withPrep } from '../src/cuts/prep';
import {
  CATEGORY,
  PRODUCT,
  partialConfiguration,
  RULE,
  room,
  scopeData,
  select,
} from './fixtures/scope';
import { finish, layer, template } from './support/cuts-templates';

const plaster = layer(
  'plaster',
  { kind: 'BASE', ruleId: RULE.basePlaster },
  { thicknessMm: 15, existingFrom: ['PRE_FINISH', 'LIVED_IN'] },
);

const paintWalls = template(
  'tpl-wall-paint',
  [
    finish('paint'),
    layer('putty', { kind: 'PREP', ruleId: RULE.basePlaster }),
    plaster,
  ],
  { surface: 'WALLS', categoryId: CATEGORY.wallPaint },
);

const tileWalls = template(
  'tpl-wall-tile',
  [finish('tile'), layer('primer', { kind: 'PREP' }), plaster],
  { surface: 'WALLS', categoryId: CATEGORY.wallTile },
);

const ceilingTemplate = template(
  'tpl-ceiling',
  [
    finish('paint'),
    layer('putty', { kind: 'PREP', ruleId: RULE.basePlaster }),
    plaster,
  ],
  { surface: 'CEILING', categoryId: CATEGORY.ceiling },
);

const WALLS_FORMULA =
  "plasterArea * (finishLevel == 'ROUGH' ? coef.prep_wall_plaster + coef.mat_wall_plaster : finishLevel == 'LIVED_IN' ? coef.prep_wall_putty : 0) + puttyArea * (coef.prep_wall_putty + coef.mat_putty)";

const CEILING_FORMULA =
  "plasterArea * (finishLevel == 'ROUGH' ? coef.prep_ceiling_plaster + coef.mat_ceiling_plaster : 0) + puttyArea * (coef.prep_ceiling_putty + coef.mat_putty)";

const withSurfacePrep = (
  surfacePrep: 'FULL' | 'PUTTY' | 'NONE',
): PricingData => ({
  ...data,
  materialTypes: [
    ...data.materialTypes,
    { id: 'mt-ceiling', code: 'CEILING', surfacePrep },
  ],
  products: data.products.map((item) =>
    item.id === PRODUCT.ceiling
      ? { ...item, materialTypeId: 'mt-ceiling' }
      : item,
  ),
});

const data: PricingData = {
  ...scopeData,
  rules: scopeData.rules.map((rule) => {
    if (rule.id === RULE.surfaceWalls) {
      return { ...rule, costFormula: WALLS_FORMULA };
    }
    return rule.id === RULE.surfaceCeiling
      ? { ...rule, costFormula: CEILING_FORMULA }
      : rule;
  }),
  layerTemplates: [paintWalls, tileWalls, ceilingTemplate],
};

const withGypsumPaint: PricingData = {
  ...data,
  materialTypes: [
    ...data.materialTypes,
    { id: 'mt-gypsum', code: 'GYPSUM', surfacePrep: 'PUTTY' },
  ],
  products: data.products.map((item) =>
    item.id === PRODUCT.wallPaint
      ? { ...item, materialTypeId: 'mt-gypsum' }
      : item,
  ),
};

const run = (configuration: Configuration, pricing: PricingData = data) => {
  const result = estimate(configuration, pricing);
  return { result, output: cuts(configuration, pricing, result) };
};

const bedroom = (selections: Configuration['rooms'][number]['selections']) =>
  partialConfiguration({ rooms: [room('bedroom', { selections })] });

const layerOf = (construction: Construction | undefined, key: string) =>
  construction?.layers.find((item) => item.key === key);

const prepOf = (result: ReturnType<typeof estimate>, categoryId: string) =>
  result.lines
    .find(
      (line) => line.section === 'MATERIALS' && line.categoryId === categoryId,
    )
    ?.components?.filter((item) => item.kind === 'PREP');

describe('surface preparation parts', () => {
  it('splits a separable formula into plaster and putty parts', () => {
    const { result } = run(
      bedroom([select(CATEGORY.wallPaint, PRODUCT.wallPaint)]),
    );
    const parts = prepOf(result, CATEGORY.wallPaint) ?? [];
    expect(parts.map((item) => item.prepPart)).toEqual(['PLASTER', 'PUTTY']);
    expect(parts.every((item) => item.amountCents > 0)).toBe(true);
  });

  it('keeps one component when the formula does not use plasterArea', () => {
    const { result } = run(
      bedroom([select(CATEGORY.wallPaint, PRODUCT.wallPaint)]),
      scopeData,
    );
    const parts = prepOf(result, CATEGORY.wallPaint) ?? [];
    expect(parts).toHaveLength(1);
    expect(parts[0]?.prepPart).toBeUndefined();
  });

  it('charges no preparation for a material type that needs none', () => {
    const configuration = bedroom([select(CATEGORY.ceiling, PRODUCT.ceiling)]);
    const full = prepOf(run(configuration).result, CATEGORY.ceiling) ?? [];
    const none = prepOf(
      run(configuration, withSurfacePrep('NONE')).result,
      CATEGORY.ceiling,
    );
    expect(
      full.reduce((sum, item) => sum + item.amountCents, 0),
    ).toBeGreaterThan(0);
    expect(none?.reduce((sum, item) => sum + item.amountCents, 0)).toBe(0);
  });

  it('charges putty without plaster for a putty-only material type', () => {
    const { result } = run(
      bedroom([select(CATEGORY.ceiling, PRODUCT.ceiling)]),
      withSurfacePrep('PUTTY'),
    );
    const parts = prepOf(result, CATEGORY.ceiling) ?? [];
    expect(parts.find((item) => item.prepPart === 'PLASTER')?.amountCents).toBe(
      0,
    );
    expect(
      parts.find((item) => item.prepPart === 'PUTTY')?.amountCents,
    ).toBeGreaterThan(0);
  });
});

describe('preparation in PARTIAL cuts', () => {
  it('prices paid plaster on the plaster layer and putty on the putty layer', () => {
    const { result, output } = run(
      bedroom([select(CATEGORY.wallPaint, PRODUCT.wallPaint)]),
    );
    const parts = prepOf(result, CATEGORY.wallPaint) ?? [];
    const walls = output.rooms[0]?.constructions[0];
    expect(layerOf(walls, 'plaster')).toMatchObject({
      status: 'NEW',
      amountCents: parts.find((item) => item.prepPart === 'PLASTER')
        ?.amountCents,
    });
    expect(layerOf(walls, 'putty')).toMatchObject({
      status: 'NEW',
      amountCents: parts.find((item) => item.prepPart === 'PUTTY')?.amountCents,
    });
  });

  it('keeps existing plaster existing and moves stripping to the putty layer', () => {
    const configuration = {
      ...bedroom([select(CATEGORY.wallPaint, PRODUCT.wallPaint)]),
      finishLevel: 'LIVED_IN' as const,
    };
    const { result, output } = run(configuration);
    const total = (prepOf(result, CATEGORY.wallPaint) ?? []).reduce(
      (sum, item) => sum + item.amountCents,
      0,
    );
    const walls = output.rooms[0]?.constructions[0];
    expect(layerOf(walls, 'plaster')).toMatchObject({
      status: 'EXISTING',
      amountCents: 0,
    });
    expect(layerOf(walls, 'putty')?.amountCents).toBe(total);
  });

  it('divides wall preparation between tile and paint by share', () => {
    const { result, output } = run(
      bedroom([
        { ...select(CATEGORY.wallTile, PRODUCT.wallTile), areaShare: 50 },
        { ...select(CATEGORY.wallPaint, PRODUCT.wallPaint), areaShare: 50 },
      ]),
    );
    const parts = [
      ...(prepOf(result, CATEGORY.wallTile) ?? []),
      ...(prepOf(result, CATEGORY.wallPaint) ?? []),
    ];
    const plasterCents = parts
      .filter((item) => item.prepPart === 'PLASTER')
      .reduce((sum, item) => sum + item.amountCents, 0);
    const puttyCents = parts
      .filter((item) => item.prepPart === 'PUTTY')
      .reduce((sum, item) => sum + item.amountCents, 0);
    const [tile, paint] = output.rooms[0]?.constructions ?? [];
    expect(tile?.categoryId).toBe(CATEGORY.wallTile);
    expect(
      (layerOf(tile, 'plaster')?.amountCents ?? 0) +
        (layerOf(paint, 'plaster')?.amountCents ?? 0),
    ).toBe(plasterCents);
    expect(layerOf(tile, 'plaster')?.amountCents).toBeGreaterThan(0);
    expect(layerOf(paint, 'plaster')?.amountCents).toBeGreaterThan(0);
    expect(layerOf(tile, 'primer')?.amountCents).toBe(0);
    expect(layerOf(paint, 'putty')?.amountCents).toBe(puttyCents);
  });

  it('prices only the finish of a ceiling that needs no preparation', () => {
    const pricing = withSurfacePrep('NONE');
    const { result, output } = run(
      bedroom([select(CATEGORY.ceiling, PRODUCT.ceiling)]),
      pricing,
    );
    const line = result.lines.find(
      (item) =>
        item.section === 'MATERIALS' && item.categoryId === CATEGORY.ceiling,
    );
    const ceiling = output.rooms[0]?.constructions[0];
    expect(layerOf(ceiling, 'paint')?.amountCents).toBe(line?.amountCents);
    expect(layerOf(ceiling, 'plaster')?.status).toBe('EXISTING');
  });
});

describe('preparation edge cases', () => {
  it('ignores a shared selection without a product', () => {
    const shares = prepSharesOn(
      withGypsumPaint,
      room('bedroom', {
        selections: [
          { ...select(CATEGORY.wallTile, PRODUCT.wallTile), areaShare: 60 },
          { ...select(CATEGORY.wallPaint, PRODUCT.wallPaint), areaShare: 40 },
          { categoryId: CATEGORY.wallPaint, productId: null },
        ],
      }),
      'WALLS',
    );
    expect(shares).toEqual({ plaster: 0.6, putty: 0.4 });
  });

  it('ignores a selection without a product on an unshared surface', () => {
    const shares = prepSharesOn(
      withGypsumPaint,
      room('bedroom', {
        selections: [
          select(CATEGORY.wallPaint, PRODUCT.wallPaint),
          { categoryId: CATEGORY.wallTile, productId: null },
        ],
      }),
      'WALLS',
    );
    expect(shares).toEqual({ plaster: 0, putty: 1 });
  });

  it('falls back to full preparation when only empty selections remain', () => {
    const shares = prepSharesOn(
      withGypsumPaint,
      room('bedroom', {
        selections: [{ categoryId: CATEGORY.wallPaint, productId: null }],
      }),
      'WALLS',
    );
    expect(shares).toEqual({ plaster: 1, putty: 1 });
  });

  it('keeps preparation on layers when a construction cannot carry it', () => {
    const pricing: PricingData = {
      ...data,
      layerTemplates: [
        paintWalls,
        template(
          'tpl-wall-tile-existing',
          [{ ...finish('tile'), existingFrom: ['ROUGH'] }, plaster],
          { surface: 'WALLS', categoryId: CATEGORY.wallTile },
        ),
      ],
    };
    const { result, output } = run(
      bedroom([
        { ...select(CATEGORY.wallTile, PRODUCT.wallTile), areaShare: 50 },
        { ...select(CATEGORY.wallPaint, PRODUCT.wallPaint), areaShare: 50 },
      ]),
      pricing,
    );
    const prep = result.lines
      .flatMap((line) => line.components ?? [])
      .filter((item) => item.kind === 'PREP')
      .reduce((sum, item) => sum + item.amountCents, 0);
    const paint = output.rooms[0]?.constructions[1];
    expect(
      (layerOf(paint, 'plaster')?.amountCents ?? 0) +
        (layerOf(paint, 'putty')?.amountCents ?? 0),
    ).toBe(prep);
  });
});

describe('preparation allocation invariant', () => {
  const paintTwo = {
    category: 'cat-wall-paint-2',
    product: 'p-paint-2',
    rule: '00000000-0000-4000-8000-000000000032',
  };

  const withSecondPaint = (pricing: PricingData): PricingData => {
    const category = pricing.categories.find(
      (item) => item.id === CATEGORY.wallPaint,
    );
    const rule = pricing.rules.find((item) => item.id === RULE.wallPaint);
    const product = pricing.products.find(
      (item) => item.id === PRODUCT.wallPaint,
    );
    if (!category || !rule || !product) {
      throw new Error('fixture is missing the paint entries');
    }
    return {
      ...pricing,
      categories: [
        ...pricing.categories,
        { ...category, id: paintTwo.category },
      ],
      rules: [
        ...pricing.rules,
        { ...rule, id: paintTwo.rule, categoryId: paintTwo.category },
      ],
      products: [
        ...pricing.products,
        { ...product, id: paintTwo.product, categoryId: paintTwo.category },
      ],
      layerTemplates: [
        ...(pricing.layerTemplates ?? []),
        {
          ...paintWalls,
          id: 'tpl-wall-paint-2',
          categoryId: paintTwo.category,
        },
      ],
    };
  };

  const wallPrep = (configuration: Configuration, pricing: PricingData) => {
    const result = estimate(configuration, pricing);
    const rooms = configuration.rooms.map((item) =>
      draftsOfRoom(
        configuration,
        pricing,
        item,
        pricing.layerTemplates ?? [],
        result,
      ),
    );
    const drafts = withPrep(configuration, rooms, pricing, result).flat();
    const prep = result.lines
      .filter((line) => line.section === 'MATERIALS')
      .flatMap((line) => line.components ?? [])
      .filter((item) => item.kind === 'PREP')
      .reduce((sum, item) => sum + item.amountCents, 0);
    const parts = drafts.map(
      (item) => (item.prep?.plasterCents ?? 0) + (item.prep?.restCents ?? 0),
    );
    return { prep, parts, total: parts.reduce((sum, item) => sum + item, 0) };
  };

  const half = [
    { ...select(CATEGORY.wallTile, PRODUCT.wallTile), areaShare: 50 },
    { ...select(CATEGORY.wallPaint, PRODUCT.wallPaint), areaShare: 50 },
  ];

  it('keeps every cent when no selection needs putty', () => {
    const pricing: PricingData = {
      ...data,
      categories: data.categories.map((item) => ({
        ...item,
        requiresPutty: false,
      })),
    };
    const { prep, total } = wallPrep(bedroom(half), pricing);
    expect(prep).toBeGreaterThan(0);
    expect(total).toBe(prep);
  });

  it('puts everything on one line when no selection absorbs preparation', () => {
    const existingFinish = (key: string) => ({
      ...finish(key),
      existingFrom: ['ROUGH' as const],
    });
    const pricing: PricingData = {
      ...data,
      layerTemplates: [
        template('tpl-wall-paint', [existingFinish('paint'), plaster], {
          surface: 'WALLS',
          categoryId: CATEGORY.wallPaint,
        }),
        template('tpl-wall-tile', [existingFinish('tile'), plaster], {
          surface: 'WALLS',
          categoryId: CATEGORY.wallTile,
        }),
      ],
    };
    const { prep, parts, total } = wallPrep(bedroom(half), pricing);
    expect(prep).toBeGreaterThan(0);
    expect(total).toBe(prep);
    expect(parts.filter((item) => item > 0)).toHaveLength(1);
  });

  it('gives nothing to a selection that cannot absorb preparation', () => {
    const pricing: PricingData = {
      ...data,
      layerTemplates: [
        paintWalls,
        template(
          'tpl-wall-tile-existing',
          [{ ...finish('tile'), existingFrom: ['ROUGH'] }, plaster],
          { surface: 'WALLS', categoryId: CATEGORY.wallTile },
        ),
      ],
    };
    const { prep, parts, total } = wallPrep(bedroom(half), pricing);
    expect(total).toBe(prep);
    expect(parts[0]).toBe(0);
  });

  it('keeps every cent when odd cents split across three selections', () => {
    const configuration = bedroom([
      { ...select(CATEGORY.wallTile, PRODUCT.wallTile), areaShare: 33 },
      { ...select(CATEGORY.wallPaint, PRODUCT.wallPaint), areaShare: 33 },
      { ...select(paintTwo.category, paintTwo.product), areaShare: 34 },
    ]);
    const { prep, total } = wallPrep(configuration, withSecondPaint(data));
    expect(prep % 3).not.toBe(0);
    expect(total).toBe(prep);
  });
});
