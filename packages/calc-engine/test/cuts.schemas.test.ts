import { describe, expect, it } from 'vitest';
import {
  COMPAT_ATTRIBUTES,
  CompatibilityRuleSchema,
  CutsSchema,
  HATCH_MATERIALS,
  LayerTemplateSchema,
  PricingDataSchema,
} from '../src/schemas';

const name = { en: 'Name', uk: 'Назва' };
const message = { title: 'Title', text: 'Text', suggestion: 'Suggestion' };
const localizedMessage = { uk: message, en: message };

const pricingData = {
  version: '0123456789abcdef',
  exchangeRate: { rate: '41.2500', date: '2026-10-07', source: 'NBU' },
  limits: {
    totalAreaSqm: { min: 15, max: 500 },
    rooms: { min: 1, max: 15 },
    roomSideM: { min: 1, max: 30 },
    roomHeightM: { min: 2.2, max: 5 },
    missingAreaHintSqm: 5,
  },
  coefficients: { k_floor: 1.2 },
  rules: [],
  roomTypes: [{ id: 'rt1', code: 'BEDROOM' }],
  categories: [{ id: 'c1', wastePercent: 10, surface: 'FLOOR' }],
  materialTypes: [{ id: 'm1', code: 'LAMINATE' }],
  products: [
    {
      id: 'p1',
      categoryId: 'c1',
      materialTypeId: 'm1',
      priceCents: 1500,
      unit: 'SQM',
      wastePercentOverride: null,
      heatedFloorCompatible: true,
      available: true,
    },
  ],
  packageItems: [],
  options: [],
};

function layer(overrides: Record<string, unknown> = {}) {
  return {
    key: 'screed',
    name,
    hatch: 'screed',
    thicknessMm: 50,
    binding: { kind: 'BASE', ruleId: 'r1' },
    existingFrom: [],
    role: 'LAYER',
    ...overrides,
  };
}

const finish = layer({
  key: 'finish',
  hatch: 'wood',
  thicknessMm: undefined,
  binding: { kind: 'FINISH' },
});

function template(layers: unknown[] = [finish, layer()], extra = {}) {
  return {
    id: 't1',
    surface: 'FLOOR',
    categoryId: 'c1',
    materialTypeId: null,
    name,
    layers,
    ...extra,
  };
}

const laminate = template([
  finish,
  layer({
    key: 'underlay',
    hatch: 'membrane',
    thicknessMm: 3,
    binding: { kind: 'ACCESSORY', coefficientKey: 'k_underlay' },
  }),
  layer({
    key: 'prep',
    hatch: 'glue',
    thicknessMm: 2,
    binding: { kind: 'PREP' },
  }),
  layer(),
  layer({
    key: 'slab',
    hatch: 'concrete',
    thicknessMm: 200,
    binding: { kind: 'NONE' },
    existingFrom: ['ROUGH'],
  }),
]);

const rule = {
  id: 'cr1',
  key: 'heated_floor_laminate',
  severity: 'PROBLEM',
  subject: { surface: 'FLOOR', categoryId: 'c1' },
  context: { heatedFloor: true },
  requires: { attribute: 'heatedFloorCompatible', equals: true },
  message: localizedMessage,
  tag: { ok: name, bad: name },
  sortOrder: 0,
};

const cuts = {
  rooms: [
    {
      roomClientId: 'room-1',
      constructions: [
        {
          surface: 'FLOOR',
          categoryId: 'c1',
          productId: 'p1',
          areaShare: 100,
          totalThicknessMm: 50,
          thicknessKnown: true,
          layers: [
            {
              key: 'finish',
              name,
              hatch: 'wood',
              thicknessMm: 10,
              role: 'LAYER',
              status: 'NEW',
              amountCents: 1000,
              sources: [{ lineId: 'l1', component: 'MATERIAL' }],
              revision: 1,
            },
          ],
          remarks: [],
          hints: [],
        },
      ],
    },
  ],
};

describe('PricingDataSchema cuts extension', () => {
  it('accepts a payload without new keys', () => {
    expect(PricingDataSchema.safeParse(pricingData).success).toBe(true);
  });

  it('accepts a payload with new keys', () => {
    const [product] = pricingData.products;
    const result = PricingDataSchema.safeParse({
      ...pricingData,
      layerTemplates: [laminate],
      compatibilityRules: [rule],
      products: [
        { ...product, thicknessMm: 8, attributes: { maxWeightKgSqm: 30 } },
      ],
    });
    expect(result.success).toBe(true);
  });
});

describe('LayerTemplateSchema', () => {
  it('accepts a valid floor template', () => {
    expect(LayerTemplateSchema.safeParse(laminate).success).toBe(true);
  });

  it('accepts a PREP layer with and without a ruleId', () => {
    const prep = (binding: object) =>
      template([finish, layer({ key: 'prep', binding })]);
    expect(
      LayerTemplateSchema.safeParse(prep({ kind: 'PREP', ruleId: 'r1' }))
        .success,
    ).toBe(true);
    expect(LayerTemplateSchema.safeParse(prep({ kind: 'PREP' })).success).toBe(
      true,
    );
    expect(
      LayerTemplateSchema.safeParse(prep({ kind: 'PREP', ruleId: '' })).success,
    ).toBe(false);
  });

  it.each([
    ['duplicate key', template([finish, layer(), layer()])],
    [
      'OPTION without optionId',
      template([finish, layer({ binding: { kind: 'OPTION' } })]),
    ],
    ['empty layers', template([])],
    [
      '13 layers',
      template(
        Array.from({ length: 13 }, (_, index) =>
          layer({ key: `layer_${index}` }),
        ),
      ),
    ],
    [
      'non-FINISH without thickness',
      template([finish, layer({ thicknessMm: undefined })]),
    ],
    ['FINISH with thickness', template([{ ...finish, thicknessMm: 5 }])],
    [
      'FINISH with existingFrom',
      template([{ ...finish, existingFrom: ['ROUGH'] }]),
    ],
    [
      'FINISH with when',
      template([{ ...finish, when: { heatedFloor: true } }]),
    ],
    [
      'both categoryId and materialTypeId',
      template([finish, layer()], { materialTypeId: 'm1' }),
    ],
    ['bad key format', template([finish, layer({ key: 'Bad-Key' })])],
  ])('rejects %s', (_label, value) => {
    expect(LayerTemplateSchema.safeParse(value).success).toBe(false);
  });
});

describe('CompatibilityRuleSchema', () => {
  it('accepts a valid rule', () => {
    expect(CompatibilityRuleSchema.safeParse(rule).success).toBe(true);
  });

  it('rejects requires with both equals and max', () => {
    const requires = { attribute: 'maxWeightKgSqm', equals: true, max: 5 };
    expect(
      CompatibilityRuleSchema.safeParse({ ...rule, requires }).success,
    ).toBe(false);
  });

  it('rejects requires with neither equals nor max', () => {
    const requires = { attribute: 'moistureResistant' };
    const parsed = CompatibilityRuleSchema.safeParse({ ...rule, requires });
    expect(parsed.error?.issues).toHaveLength(1);
    expect(parsed.error?.issues[0]?.path).toEqual(['requires']);
  });

  it('rejects an unknown attribute', () => {
    const requires = { attribute: 'unknown', equals: true };
    expect(
      CompatibilityRuleSchema.safeParse({ ...rule, requires }).success,
    ).toBe(false);
  });

  it('accepts max on a numeric attribute', () => {
    const requires = { attribute: 'maxWeightKgSqm', max: 25 };
    expect(
      CompatibilityRuleSchema.safeParse({ ...rule, requires }).success,
    ).toBe(true);
  });

  it('rejects a condition of the wrong kind for the attribute', () => {
    for (const requires of [
      { attribute: 'maxWeightKgSqm', equals: true },
      { attribute: 'moistureResistant', max: 1 },
    ]) {
      expect(
        CompatibilityRuleSchema.safeParse({ ...rule, requires }).success,
      ).toBe(false);
    }
  });
});

describe('CutsSchema', () => {
  it('accepts a valid cuts object', () => {
    expect(CutsSchema.safeParse(cuts).success).toBe(true);
  });

  it('rejects a layer with a bad status', () => {
    const room = cuts.rooms[0];
    const construction = room?.constructions[0];
    const bad = {
      rooms: [
        {
          ...room,
          constructions: [
            {
              ...construction,
              layers: [{ ...construction?.layers[0], status: 'DONE' }],
            },
          ],
        },
      ],
    };
    expect(CutsSchema.safeParse(bad).success).toBe(false);
  });
});

describe('constants', () => {
  it('lists hatch materials', () => {
    expect([...HATCH_MATERIALS]).toEqual([
      'wood',
      'glue',
      'cable',
      'screed',
      'concrete',
      'plaster',
      'putty',
      'paint',
      'tile',
      'gypsum',
      'insulation',
      'pipe',
      'air',
      'membrane',
      'brick',
    ]);
    expect(HATCH_MATERIALS).toHaveLength(15);
  });

  it('lists compat attributes', () => {
    expect([...COMPAT_ATTRIBUTES]).toEqual([
      'heatedFloorCompatible',
      'moistureResistant',
      'maxWeightKgSqm',
    ]);
  });
});
