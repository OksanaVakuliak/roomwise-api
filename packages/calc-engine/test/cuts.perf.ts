import { describe, expect, it } from 'vitest';
import {
  type CompatibilityRule,
  CompatibilityRuleSchema,
  type Configuration,
  type Construction,
  CutsSchema,
  cuts,
  estimate,
  type PricingData,
  type PricingProduct,
} from '../src';
import {
  CATEGORY,
  fullConfiguration,
  PRODUCT,
  room,
  scopeData,
  select,
} from './fixtures/scope';
import { finish, layer, template } from './support/cuts-templates';

const ROOM_COUNT = 15;
const BUDGET_PER_ROOM_MS = 5;
const WARM_UP_RUNS = 20;
const MEASURED_RUNS = 25;
const REPLACEMENT_CANDIDATES = 8;

const messageOf = (id: string) => {
  const text = { title: `${id} title`, text: `${id} text`, suggestion: id };
  return { uk: text, en: text };
};

const rule = (
  id: string,
  overrides: Partial<CompatibilityRule>,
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
const weightHint = rule('r-weight', {
  severity: 'HINT',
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

const dataOf = (rules: CompatibilityRule[]): PricingData => ({
  ...scopeData,
  products: [
    product('f-bad', CATEGORY.floor, 1500, { heatedFloorCompatible: false }),
    ...Array.from({ length: REPLACEMENT_CANDIDATES }, (_, index) =>
      product(`f-ok-${index}`, CATEGORY.floor, 1800 + index * 100),
    ),
    product(PRODUCT.wallPaint, CATEGORY.wallPaint, 1000, { thicknessMm: 2 }),
    product(PRODUCT.ceiling, CATEGORY.ceiling, 600, {
      thicknessMm: 2,
      attributes: { maxWeightKgSqm: 20 },
    }),
  ],
  layerTemplates: [
    template('tpl-floor', [
      layer('plaster', { kind: 'NONE' }, { thicknessMm: 12 }),
      finish('covering'),
    ]),
    template('tpl-walls', [finish('wall_finish')], { surface: 'WALLS' }),
    template(
      'tpl-ceiling',
      [
        layer('suspension_frame', { kind: 'NONE' }, { thicknessMm: 40 }),
        finish('ceiling_finish'),
      ],
      { surface: 'CEILING' },
    ),
  ],
  compatibilityRules: rules,
});

const configuration: Configuration = fullConfiguration({
  totalAreaSqm: 400,
  rooms: Array.from({ length: ROOM_COUNT }, (_, index) =>
    room(`room-${index + 1}`, {
      lengthM: 4 + (index % 3),
      widthM: 3 + (index % 4),
      heatedFloor: true,
      selections: [
        select(CATEGORY.floor, 'f-bad'),
        select(CATEGORY.wallPaint, PRODUCT.wallPaint),
        select(CATEGORY.ceiling, PRODUCT.ceiling),
      ],
    }),
  ),
});

const run = (data: PricingData) => {
  const result = estimate(configuration, data);
  return { result, output: cuts(configuration, data, result) };
};

const constructionsOf = (data: PricingData): Construction[] =>
  run(data).output.rooms.flatMap((item) => item.constructions);

const median = (values: number[]) =>
  [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

describe('cuts correctness at the measured size', () => {
  const data = dataOf([heatRule, weightHint]);
  const constructions = constructionsOf(data);

  it('builds floor, walls and ceiling for every room', () => {
    const { output } = run(data);
    expect(() => CutsSchema.parse(output)).not.toThrow();
    expect(output.rooms).toHaveLength(ROOM_COUNT);
    for (const item of output.rooms) {
      expect(item.constructions.map((entry) => entry.surface).sort()).toEqual([
        'CEILING',
        'FLOOR',
        'WALLS',
      ]);
    }
  });

  it('searches a replacement only for the PROBLEM rule', () => {
    const remarks = constructions.flatMap((item) => item.remarks);
    expect(remarks).toHaveLength(ROOM_COUNT);
    for (const remark of remarks) {
      expect(remark.ruleIds).toEqual(['r-heat']);
      expect(remark.replacement?.productId).toMatch(/^f-ok-/);
    }
  });

  it('reports the HINT rule without a remark or a replacement', () => {
    const ceilings = constructions.filter((item) => item.surface === 'CEILING');
    expect(ceilings).toHaveLength(ROOM_COUNT);
    for (const ceiling of ceilings) {
      expect(ceiling.hints.map((hint) => hint.ruleId)).toEqual(['r-weight']);
      expect(ceiling.remarks).toEqual([]);
    }
  });

  it('computes no replacement when only a HINT rule fires', () => {
    const hinted = constructionsOf(dataOf([weightHint]));
    expect(hinted.flatMap((item) => item.hints)).toHaveLength(ROOM_COUNT);
    expect(hinted.flatMap((item) => item.remarks)).toEqual([]);
  });
});

describe('cuts performance', () => {
  const data = dataOf([heatRule, weightHint]);
  const result = estimate(configuration, data);
  const budgetMs = BUDGET_PER_ROOM_MS * ROOM_COUNT;

  it(`cuts ${ROOM_COUNT} rooms of three constructions in under ${BUDGET_PER_ROOM_MS} ms per room`, () => {
    for (let index = 0; index < WARM_UP_RUNS; index += 1) {
      cuts(configuration, data, result);
    }
    const durations = Array.from({ length: MEASURED_RUNS }, () => {
      const start = performance.now();
      cuts(configuration, data, result);
      return performance.now() - start;
    });
    const typical = median(durations);
    console.info(
      `cuts median ${typical.toFixed(2)} ms total, ${(typical / ROOM_COUNT).toFixed(3)} ms per room`,
    );
    expect(
      typical,
      `${(typical / ROOM_COUNT).toFixed(3)} ms per room`,
    ).toBeLessThan(budgetMs);
  });
});
