import { describe, expect, it } from 'vitest';
import {
  type Configuration,
  type Construction,
  CutsSchema,
  cuts,
  estimate,
  type LayerBinding,
  type LayerTemplate,
  type PricingData,
  type PricingOption,
  type TemplateLayer,
} from '../src';
import {
  CATEGORY,
  fullConfiguration,
  OPTION,
  PRODUCT,
  partialConfiguration,
  RULE,
  room,
  scopeData,
  select,
} from './fixtures/scope';

const name = { en: 'Layer', uk: 'Шар' };
const tileCategory = 'cat-floor-tile';
const tileProduct = 'p-floor-tile';
const tileRule = '00000000-0000-4000-8000-000000000031';
const projectOption = 'opt-project';
const floorLine = 'MATERIALS:a:cat-floor';

const layer = (
  key: string,
  binding: LayerBinding,
  overrides: Partial<TemplateLayer> = {},
): TemplateLayer => ({
  key,
  name,
  hatch: 'wood',
  thicknessMm: 5,
  binding,
  existingFrom: [],
  role: 'LAYER',
  ...overrides,
});

const finish = (key = 'finish'): TemplateLayer => ({
  key,
  name,
  hatch: 'tile',
  binding: { kind: 'FINISH' },
  existingFrom: [],
  role: 'LAYER',
});

const template = (
  id: string,
  layers: TemplateLayer[],
  overrides: Partial<LayerTemplate> = {},
): LayerTemplate => ({
  id,
  surface: 'FLOOR',
  categoryId: null,
  materialTypeId: null,
  name,
  layers,
  ...overrides,
});

const floorTemplate = template(
  'tpl-floor',
  [
    layer(
      'screed',
      { kind: 'BASE', ruleId: RULE.baseScreed },
      { thicknessMm: 50 },
    ),
    layer(
      'heating',
      { kind: 'NONE' },
      { thicknessMm: 3, when: { heatedFloor: true } },
    ),
    layer(
      'underlay',
      { kind: 'ACCESSORY', coefficientKey: 'laminate_underlay' },
      { thicknessMm: 3 },
    ),
    layer('prep', { kind: 'PREP' }, { thicknessMm: 5 }),
    finish('covering'),
    layer('cable', { kind: 'NONE' }, { thicknessMm: 10, role: 'INSERT' }),
  ],
  { categoryId: CATEGORY.floor },
);

const wallsTemplate = template(
  'tpl-walls',
  [layer('plaster', { kind: 'NONE' }, { thicknessMm: 12 }), finish()],
  { surface: 'WALLS' },
);

const tileTemplate = template('tpl-tile', [finish('tile_finish')]);

const extraProduct = (
  id: string,
  materialTypeId: string,
  thicknessMm?: number,
) => ({
  id,
  categoryId: CATEGORY.floor,
  materialTypeId,
  priceCents: 2000,
  unit: 'SQM' as const,
  wastePercentOverride: null,
  heatedFloorCompatible: true,
  available: true,
  ...(thicknessMm === undefined ? {} : { thicknessMm }),
});

const baseData: PricingData = {
  ...scopeData,
  accessories: { laminate_underlay: name },
  categories: [
    ...scopeData.categories,
    {
      id: tileCategory,
      wastePercent: 0,
      surface: 'FLOOR',
      requiresPutty: true,
    },
  ],
  materialTypes: [...scopeData.materialTypes, { id: 'mt-oak', code: 'OAK' }],
  products: [
    ...scopeData.products.map((item) =>
      item.id === PRODUCT.floor ? { ...item, thicknessMm: 8 } : item,
    ),
    extraProduct('p-bare', 'mt-generic'),
    extraProduct('p-oak', 'mt-oak', 15),
    {
      ...extraProduct(tileProduct, 'mt-generic', 9),
      categoryId: tileCategory,
      priceCents: 4000,
    },
  ],
  rules: [
    ...scopeData.rules,
    {
      id: tileRule,
      level: 'CATEGORY',
      categoryId: tileCategory,
      materialTypeId: null,
      name,
      quantityFormula: 'floorArea',
      surface: null,
      baseComponent: false,
      costFormula: 'quantity * price',
      laborFormula: null,
      sortOrder: 0,
    },
  ],
  options: [
    ...scopeData.options,
    {
      id: projectOption,
      code: null,
      kind: 'ADDITIONAL',
      priceCents: 10000,
      unit: 'PROJECT',
      roomTypeCodes: [],
      priceCoefficientKeys: [],
      scopes: ['FULL', 'PARTIAL'],
      minQuantity: null,
      maxQuantity: null,
      available: true,
    },
  ],
  layerTemplates: [floorTemplate, wallsTemplate, tileTemplate],
};

const withTemplates = (...templates: LayerTemplate[]): PricingData => ({
  ...baseData,
  layerTemplates: templates,
});

const run = (configuration: Configuration, data: PricingData = baseData) => {
  const result = estimate(configuration, data);
  return { result, output: cuts(configuration, data, result) };
};

type Run = ReturnType<typeof run>;

const bedroom = (selections: ReturnType<typeof select>[], clientId = 'a') =>
  room(clientId, { selections });

const only = (construction: Construction | undefined): Construction => {
  if (construction === undefined) {
    throw new Error('construction not found');
  }
  return construction;
};

const layerOf = (construction: Construction, key: string) => {
  const found = construction.layers.find((item) => item.key === key);
  if (found === undefined) {
    throw new Error(`layer ${key} not found`);
  }
  return found;
};

const keysOf = (construction: Construction) =>
  construction.layers.map((item) => item.key);

const componentsOf = (construction: Construction, key: string) =>
  layerOf(construction, key).sources.map((item) => item.component);

const floorOf = (configuration: Configuration, data: PricingData = baseData) =>
  only(run(configuration, data).output.rooms[0]?.constructions[0]);

const floorSelection = [select(CATEGORY.floor, PRODUCT.floor)];

const fullFloor = (overrides: Partial<Configuration> = {}) =>
  fullConfiguration({ rooms: [bedroom(floorSelection)], ...overrides });

const partialFloor = (overrides: Partial<Configuration> = {}) =>
  partialConfiguration({ rooms: [bedroom(floorSelection)], ...overrides });

const amountOfNew = (construction: Construction) =>
  construction.layers
    .filter((item) => item.status === 'NEW')
    .reduce((sum, item) => sum + (item.amountCents ?? 0), 0);

const constructionsOf = ({ output }: Run) =>
  output.rooms.flatMap((item) => item.constructions);

describe('template choice', () => {
  const generic = template('tpl-generic', [finish('generic_finish')]);
  const oak = template('tpl-oak', [finish('oak_finish')], {
    materialTypeId: 'mt-oak',
  });
  const categoryOnly = template('tpl-category', [finish('category_finish')], {
    categoryId: CATEGORY.floor,
  });
  const data = withTemplates(generic, categoryOnly, oak);

  it('prefers the material type of the product', () => {
    const configuration = fullConfiguration({
      rooms: [bedroom([select(CATEGORY.floor, 'p-oak')])],
    });
    expect(keysOf(floorOf(configuration, data))).toEqual(['oak_finish']);
  });

  it('falls back to the category', () => {
    expect(keysOf(floorOf(fullFloor(), data))).toEqual(['category_finish']);
  });

  it('ignores a selected product from another category', () => {
    const configuration = fullConfiguration({
      rooms: [bedroom([select(tileCategory, 'p-oak')])],
    });
    const construction = floorOf(configuration, data);
    expect(keysOf(construction)).toEqual(['generic_finish']);
    expect(construction.thicknessKnown).toBe(false);
  });

  it('falls back to the surface template', () => {
    const configuration = fullConfiguration({
      rooms: [bedroom([select(tileCategory, tileProduct)])],
    });
    expect(keysOf(floorOf(configuration, data))).toEqual(['generic_finish']);
  });

  it('builds a construction without a product from the category template', () => {
    const configuration = fullConfiguration({
      rooms: [bedroom([{ categoryId: CATEGORY.floor, productId: null }])],
    });
    const construction = floorOf(configuration, data);
    expect(keysOf(construction)).toEqual(['category_finish']);
    expect(construction.productId).toBeNull();
    expect(construction.layers[0]?.thicknessMm).toBeNull();
    expect(construction.layers[0]?.amountCents).toBeNull();
  });

  it('ignores templates of another surface', () => {
    const configuration = fullConfiguration({
      rooms: [bedroom([select(CATEGORY.wallPaint, PRODUCT.wallPaint)])],
    });
    const { output } = run(configuration, withTemplates(generic));
    expect(output.rooms[0]?.constructions).toEqual([]);
  });

  it('skips selections without a cut surface', () => {
    const configuration = fullConfiguration({
      rooms: [bedroom([select(CATEGORY.skirting, PRODUCT.skirting)])],
    });
    expect(run(configuration).output.rooms[0]?.constructions).toEqual([]);
  });

  it('skips selections of an unknown category', () => {
    const configuration = fullConfiguration({
      rooms: [bedroom([select('cat-unknown', 'p-unknown')])],
    });
    expect(run(configuration).output.rooms[0]?.constructions).toEqual([]);
  });
});

describe('structure', () => {
  it('returns empty constructions when there are no templates', () => {
    const configuration = fullConfiguration({
      rooms: [bedroom(floorSelection, 'a'), bedroom([], 'b')],
    });
    for (const layerTemplates of [undefined, []]) {
      const { output } = run(configuration, { ...baseData, layerTemplates });
      expect(output.rooms.map((item) => item.roomClientId)).toEqual(['a', 'b']);
      expect(
        output.rooms.every((item) => item.constructions.length === 0),
      ).toBe(true);
    }
  });

  it('keeps selection order and copies the selection', () => {
    const configuration = fullConfiguration({
      rooms: [
        bedroom([
          select(CATEGORY.wallPaint, PRODUCT.wallPaint),
          select(CATEGORY.floor, PRODUCT.floor),
        ]),
      ],
    });
    const constructions = run(configuration).output.rooms[0]?.constructions;
    expect(constructions?.map((item) => item.surface)).toEqual([
      'WALLS',
      'FLOOR',
    ]);
    expect(constructions?.[0]).toMatchObject({
      categoryId: CATEGORY.wallPaint,
      productId: PRODUCT.wallPaint,
      areaShare: null,
      remarks: [],
      hints: [],
    });
  });

  it('lists layers in template order without revisions', () => {
    const construction = floorOf(fullFloor());
    expect(keysOf(construction)).toEqual([
      'screed',
      'underlay',
      'prep',
      'covering',
      'cable',
    ]);
    expect(construction.layers.every((item) => item.revision === null)).toBe(
      true,
    );
  });

  it('creates two constructions for two coverings with shares', () => {
    const configuration = fullConfiguration({
      rooms: [
        bedroom([
          {
            categoryId: CATEGORY.floor,
            productId: PRODUCT.floor,
            areaShare: 60,
          },
          {
            categoryId: tileCategory,
            productId: tileProduct,
            areaShare: 40,
          },
        ]),
      ],
    });
    const constructions = constructionsOf(run(configuration));
    expect(constructions.map((item) => item.areaShare)).toEqual([60, 40]);
    expect(constructions.map((item) => item.categoryId)).toEqual([
      CATEGORY.floor,
      tileCategory,
    ]);
  });
});

describe('thickness', () => {
  it('takes the finish thickness from the product', () => {
    const construction = floorOf(fullFloor());
    expect(layerOf(construction, 'covering').thicknessMm).toBe(8);
    expect(construction.totalThicknessMm).toBe(66);
    expect(construction.thicknessKnown).toBe(true);
  });

  it('reports an unknown finish thickness and sums the known layers', () => {
    const configuration = fullConfiguration({
      rooms: [bedroom([select(CATEGORY.floor, 'p-bare')])],
    });
    const construction = floorOf(configuration);
    expect(layerOf(construction, 'covering').thicknessMm).toBeNull();
    expect(construction.thicknessKnown).toBe(false);
    expect(construction.totalThicknessMm).toBe(58);
  });

  it('does not add inserts to the total', () => {
    const construction = floorOf(fullFloor());
    expect(layerOf(construction, 'cable').thicknessMm).toBe(10);
    expect(construction.totalThicknessMm).toBe(50 + 3 + 5 + 8);
  });

  it('rounds the total to one decimal', () => {
    const data = withTemplates(
      template('tpl', [
        layer('first', { kind: 'NONE' }, { thicknessMm: 0.1 }),
        layer('second', { kind: 'NONE' }, { thicknessMm: 0.2 }),
        finish(),
      ]),
    );
    const configuration = fullConfiguration({
      rooms: [bedroom([{ categoryId: CATEGORY.floor, productId: null }])],
    });
    expect(floorOf(configuration, data).totalThicknessMm).toBe(0.3);
  });
});

describe('conditional layers', () => {
  const optionTemplate = template('tpl', [
    layer('extra', { kind: 'NONE' }, { when: { optionId: OPTION.extra } }),
    finish(),
  ]);

  it('includes the heated floor layer only for a heated room', () => {
    const configuration = fullConfiguration({
      rooms: [
        room('hot', { heatedFloor: true, selections: floorSelection }),
        room('cold', { selections: floorSelection }),
      ],
    });
    const { output } = run(configuration);
    expect(keysOf(only(output.rooms[0]?.constructions[0]))).toContain(
      'heating',
    );
    expect(keysOf(only(output.rooms[1]?.constructions[0]))).not.toContain(
      'heating',
    );
  });

  it('includes a layer without heated floor only for a cold room', () => {
    const coldTemplate = template(
      'tpl-cold',
      [
        finish(),
        layer('glue', { kind: 'NONE' }, { when: { heatedFloor: false } }),
      ],
      { categoryId: CATEGORY.floor },
    );
    const configuration = fullConfiguration({
      rooms: [
        room('hot', { heatedFloor: true, selections: floorSelection }),
        room('cold', { selections: floorSelection }),
      ],
    });
    const { output } = run(configuration, withTemplates(coldTemplate));
    expect(keysOf(only(output.rooms[0]?.constructions[0]))).not.toContain(
      'glue',
    );
    expect(keysOf(only(output.rooms[1]?.constructions[0]))).toContain('glue');
  });

  it('includes an option layer only in the rooms of the option', () => {
    const configuration = partialConfiguration({
      rooms: [bedroom(floorSelection, 'a'), bedroom(floorSelection, 'b')],
      options: [{ optionId: OPTION.extra, roomClientIds: ['a'] }],
    });
    const { output } = run(configuration, withTemplates(optionTemplate));
    expect(keysOf(only(output.rooms[0]?.constructions[0]))).toContain('extra');
    expect(keysOf(only(output.rooms[1]?.constructions[0]))).not.toContain(
      'extra',
    );
  });

  it('applies an option without a room list only when it is project-wide', () => {
    const configuration = partialConfiguration({
      rooms: [bedroom(floorSelection, 'b')],
      options: [{ optionId: OPTION.extra }],
    });
    const data = withTemplates(optionTemplate);
    const perRoom = {
      ...data,
      options: data.options.map((option) =>
        option.id === OPTION.extra
          ? { ...option, unit: 'ROOM' as const }
          : option,
      ),
    };
    expect(keysOf(floorOf(configuration, data))).toContain('extra');
    expect(keysOf(floorOf(configuration, perRoom))).not.toContain('extra');
  });

  it('drops an option layer where the estimate does not charge the option', () => {
    const configuration = partialConfiguration({
      rooms: [bedroom(floorSelection, 'b')],
      options: [{ optionId: OPTION.extra, roomClientIds: ['b'] }],
    });
    const withOption = (patch: Partial<PricingOption>) => {
      const data = withTemplates(optionTemplate);
      return {
        ...data,
        options: data.options.map((option) =>
          option.id === OPTION.extra ? { ...option, ...patch } : option,
        ),
      };
    };
    for (const patch of [
      { roomTypeCodes: ['BATHROOM'] },
      { available: false },
      { scopes: ['FULL' as const] },
    ]) {
      const construction = floorOf(configuration, withOption(patch));
      expect(keysOf(construction)).not.toContain('extra');
    }
  });

  it('drops an option layer when the option is not selected', () => {
    const construction = floorOf(partialFloor(), withTemplates(optionTemplate));
    expect(keysOf(construction)).toEqual(['finish']);
  });
});

describe('statuses', () => {
  it('marks BASE as INCLUDED in FULL with its source', () => {
    const screed = layerOf(floorOf(fullFloor()), 'screed');
    expect(screed.status).toBe('INCLUDED');
    expect(screed.amountCents).toBeNull();
    expect(screed.sources).toEqual([{ lineId: `BASE:${RULE.baseScreed}` }]);
  });

  it('has no sources for an INCLUDED layer without a BASE line', () => {
    const data = withTemplates(
      template('tpl', [
        layer('ghost', { kind: 'BASE', ruleId: 'missing-rule' }),
        finish(),
      ]),
    );
    const ghost = layerOf(floorOf(fullFloor(), data), 'ghost');
    expect(ghost.status).toBe('INCLUDED');
    expect(ghost.sources).toEqual([]);
  });

  it('marks BASE as EXISTING in PARTIAL', () => {
    const screed = layerOf(floorOf(partialFloor()), 'screed');
    expect(screed).toMatchObject({
      status: 'EXISTING',
      amountCents: 0,
      sources: [],
    });
  });

  it('marks a layer EXISTING from its finish level and NEW otherwise', () => {
    const data = withTemplates(
      template('tpl', [
        layer('old', { kind: 'NONE' }, { existingFrom: ['LIVED_IN'] }),
        finish(),
      ]),
    );
    const lived = layerOf(
      floorOf(fullFloor({ finishLevel: 'LIVED_IN' }), data),
      'old',
    );
    expect(lived).toMatchObject({ status: 'EXISTING', amountCents: 0 });
    const rough = layerOf(floorOf(fullFloor(), data), 'old');
    expect(rough).toMatchObject({
      status: 'NEW',
      amountCents: null,
      sources: [],
    });
  });
});

describe('prices of NEW layers', () => {
  const onlyFinish = withTemplates(template('tpl', [finish()]));

  it('gives the accessory its component and the rest to the finish in FULL', () => {
    const construction = floorOf(fullFloor());
    expect(layerOf(construction, 'underlay')).toMatchObject({
      status: 'NEW',
      amountCents: 2400,
      sources: [{ lineId: floorLine, component: 'ACCESSORY' }],
    });
    expect(layerOf(construction, 'covering')).toMatchObject({
      amountCents: 24000,
      sources: [{ lineId: floorLine, component: 'MATERIAL' }],
    });
    expect(layerOf(construction, 'prep')).toMatchObject({
      amountCents: null,
      sources: [],
    });
  });

  it('puts an accessory without a layer on the finish', () => {
    const covering = layerOf(floorOf(fullFloor(), onlyFinish), 'finish');
    expect(covering.amountCents).toBe(26400);
    expect(covering.sources.map((item) => item.component)).toEqual([
      'MATERIAL',
      'ACCESSORY',
    ]);
  });

  it('puts the unclaimed prep and labor on the finish in PARTIAL', () => {
    const { output, result } = run(partialFloor(), onlyFinish);
    const line = result.lines.find((item) => item.id === floorLine);
    const construction = only(output.rooms[0]?.constructions[0]);
    expect(layerOf(construction, 'finish').amountCents).toBe(line?.amountCents);
    expect(componentsOf(construction, 'finish')).toEqual([
      'MATERIAL',
      'ACCESSORY',
      'LABOR',
      'PREP',
    ]);
  });

  it('gives prep to the prep layer and labor to the finish in PARTIAL', () => {
    const { output, result } = run(partialFloor());
    const construction = only(output.rooms[0]?.constructions[0]);
    const line = result.lines.find((item) => item.id === floorLine);
    const prep = line?.components?.find((item) => item.kind === 'PREP');
    const labor = line?.components?.find((item) => item.kind === 'LABOR');
    expect(layerOf(construction, 'prep')).toMatchObject({
      amountCents: prep?.amountCents,
      sources: [{ lineId: floorLine, component: 'PREP' }],
    });
    expect(layerOf(construction, 'covering').amountCents).toBe(
      24000 + (labor?.amountCents ?? 0),
    );
    expect(componentsOf(construction, 'covering')).toEqual([
      'MATERIAL',
      'LABOR',
    ]);
  });

  it('keeps the prep on the finish when the prep layer is EXISTING', () => {
    const data = withTemplates(
      template('tpl', [
        layer('prep', { kind: 'PREP' }, { existingFrom: ['ROUGH'] }),
        finish(),
      ]),
    );
    const construction = floorOf(partialFloor(), data);
    expect(layerOf(construction, 'prep').status).toBe('EXISTING');
    expect(componentsOf(construction, 'finish')).toContain('PREP');
  });

  it('leaves NONE and an unmatched accessory unpriced', () => {
    const data = withTemplates(
      template('tpl', [
        layer('air', { kind: 'NONE' }),
        layer('foam', { kind: 'ACCESSORY', coefficientKey: 'foam' }),
        finish(),
      ]),
    );
    const construction = floorOf(fullFloor(), data);
    expect(layerOf(construction, 'air')).toMatchObject({
      amountCents: null,
      sources: [],
    });
    expect(layerOf(construction, 'foam')).toMatchObject({
      amountCents: null,
      sources: [],
    });
  });

  it('leaves material layers unpriced when the line is not OK', () => {
    const data: PricingData = {
      ...baseData,
      products: baseData.products.map((item) =>
        item.id === PRODUCT.floor ? { ...item, available: false } : item,
      ),
    };
    const construction = floorOf(fullFloor(), data);
    for (const key of ['underlay', 'covering']) {
      expect(layerOf(construction, key)).toMatchObject({
        amountCents: null,
        sources: [],
      });
    }
  });

  it('prices only the first of two layers with the same binding', () => {
    const data = withTemplates(
      template('tpl', [
        layer('first', { kind: 'PREP' }),
        layer('second', { kind: 'PREP' }),
        finish(),
      ]),
    );
    const construction = floorOf(partialFloor(), data);
    expect(layerOf(construction, 'first').amountCents).not.toBeNull();
    expect(layerOf(construction, 'second').amountCents).toBeNull();
  });
});

describe('sum invariant', () => {
  const selections = [
    select(CATEGORY.floor, PRODUCT.floor),
    select(CATEGORY.wallPaint, PRODUCT.wallPaint),
  ];
  const configurations: [string, Configuration][] = [
    ['FULL', fullConfiguration({ rooms: [bedroom(selections)] })],
    ['PARTIAL', partialConfiguration({ rooms: [bedroom(selections)] })],
  ];

  it.each(configurations)('holds in %s', (_label, configuration) => {
    const { output, result } = run(configuration);
    const total = (output.rooms[0]?.constructions ?? []).reduce(
      (sum, item) => sum + amountOfNew(item),
      0,
    );
    const materials = result.lines
      .filter((line) => line.section === 'MATERIALS')
      .reduce((sum, line) => sum + line.amountCents, 0);
    expect(total).toBe(materials);
    expect(total).toBeGreaterThan(0);
  });
});

describe('option allocation', () => {
  const projectData = withTemplates(
    template('tpl', [
      layer('project', { kind: 'OPTION', optionId: projectOption }),
      finish(),
    ]),
  );
  const projectLine = 'ADDITIONAL:option:opt-project';

  const projectAmounts = (value: Run) =>
    constructionsOf(value).map(
      (construction) => layerOf(construction, 'project').amountCents,
    );

  it('splits the line over rooms to the cent, ties to the earlier room', () => {
    const configuration = fullConfiguration({
      rooms: ['a', 'b', 'c'].map((id) => bedroom(floorSelection, id)),
      options: [{ optionId: projectOption, roomClientIds: ['a', 'b', 'c'] }],
    });
    const value = run(configuration, projectData);
    expect(projectAmounts(value)).toEqual([3334, 3333, 3333]);
    const line = value.result.lines.find((item) => item.id === projectLine);
    expect(line?.amountCents).toBe(10000);
    const first = only(value.output.rooms[0]?.constructions[0]);
    expect(layerOf(first, 'project').sources[0]).toStrictEqual({
      lineId: projectLine,
    });
  });

  it('splits inside a room by the area shares of its constructions', () => {
    const configuration = fullConfiguration({
      rooms: [
        bedroom([
          {
            categoryId: CATEGORY.floor,
            productId: PRODUCT.floor,
            areaShare: 60,
          },
          {
            categoryId: tileCategory,
            productId: tileProduct,
            areaShare: 40,
          },
        ]),
        bedroom(floorSelection, 'b'),
      ],
      options: [{ optionId: projectOption, roomClientIds: ['a', 'b'] }],
    });
    expect(projectAmounts(run(configuration, projectData))).toEqual([
      3000, 2000, 5000,
    ]);
  });

  it('keeps the part of a covered room without a bound layer out of the cut', () => {
    const configuration = fullConfiguration({
      rooms: [bedroom(floorSelection), bedroom([], 'b')],
      options: [{ optionId: projectOption, roomClientIds: ['a', 'b'] }],
    });
    expect(projectAmounts(run(configuration, projectData))).toEqual([5000]);
  });

  it('spreads a project option without a room list over the rooms with its layer', () => {
    const configuration = fullConfiguration({
      rooms: [
        bedroom(floorSelection),
        bedroom([], 'b'),
        bedroom(floorSelection, 'c'),
      ],
      options: [{ optionId: projectOption }],
    });
    expect(projectAmounts(run(configuration, projectData))).toEqual([
      5000, 5000,
    ]);
  });

  it('keeps the share of a room whose project option layer is EXISTING', () => {
    const configuration = fullConfiguration({
      finishLevel: 'LIVED_IN',
      rooms: [
        bedroom(floorSelection),
        bedroom([select(tileCategory, tileProduct)], 'b'),
      ],
      options: [{ optionId: projectOption }],
    });
    const data = withTemplates(
      template(
        'tpl-existing',
        [
          layer(
            'project',
            { kind: 'OPTION', optionId: projectOption },
            { existingFrom: ['LIVED_IN'] },
          ),
          finish(),
        ],
        { categoryId: CATEGORY.floor },
      ),
      template('tpl-new', [
        layer('project', { kind: 'OPTION', optionId: projectOption }),
        finish(),
      ]),
    );
    expect(projectAmounts(run(configuration, data))).toEqual([0, 5000]);
  });

  it('drops the share of an EXISTING option layer in the same room', () => {
    const configuration = fullConfiguration({
      finishLevel: 'LIVED_IN',
      rooms: [
        bedroom([
          {
            categoryId: CATEGORY.floor,
            productId: PRODUCT.floor,
            areaShare: 50,
          },
          { categoryId: tileCategory, productId: tileProduct, areaShare: 50 },
        ]),
      ],
      options: [{ optionId: projectOption }],
    });
    const data = withTemplates(
      template(
        'tpl-existing',
        [
          layer(
            'project',
            { kind: 'OPTION', optionId: projectOption },
            { existingFrom: ['LIVED_IN'] },
          ),
          finish(),
        ],
        { categoryId: CATEGORY.floor },
      ),
      template('tpl-new', [
        layer('project', { kind: 'OPTION', optionId: projectOption }),
        finish(),
      ]),
    );
    expect(projectAmounts(run(configuration, data))).toEqual([0, 5000]);
  });

  it('weights rooms by area for a per-square-metre option', () => {
    const configuration = partialConfiguration({
      rooms: [
        room('a', { selections: floorSelection }),
        room('b', { lengthM: 3, widthM: 3, selections: floorSelection }),
      ],
      options: [{ optionId: OPTION.electrics, roomClientIds: ['a', 'b'] }],
    });
    const data = withTemplates(
      template('tpl', [
        layer('wiring', { kind: 'OPTION', optionId: OPTION.electrics }),
        finish(),
      ]),
    );
    const { output, result } = run(configuration, data);
    const parts = output.rooms.map(
      (item) => layerOf(only(item.constructions[0]), 'wiring').amountCents,
    );
    const line = result.lines.find(
      (item) => item.id === 'ENGINEERING:option:opt-electrics',
    );
    expect(line?.status).toBe('OK');
    expect((parts[0] ?? 0) + (parts[1] ?? 0)).toBe(line?.amountCents);
    expect(parts).toEqual([24240, 18180]);
  });

  it('leaves the layer unpriced when the option line is not OK', () => {
    const configuration = fullFloor({
      options: [{ optionId: projectOption, roomClientIds: ['a'] }],
    });
    const broken = {
      ...projectData,
      options: projectData.options.map((option) =>
        option.id === projectOption
          ? { ...option, priceCents: null, priceCoefficientKeys: ['missing'] }
          : option,
      ),
    };
    expect(layerOf(floorOf(configuration, broken), 'project')).toMatchObject({
      amountCents: null,
      sources: [],
    });
  });

  it('drops an option layer when the option is unknown, not selected or not charged here', () => {
    const ghost = withTemplates(
      template('tpl', [
        layer('wiring', { kind: 'OPTION', optionId: 'missing' }),
        finish(),
      ]),
    );
    const electrics = withTemplates(
      template('tpl', [
        layer('wiring', { kind: 'OPTION', optionId: OPTION.electrics }),
        finish(),
      ]),
    );
    const inFull = fullFloor({
      options: [{ optionId: OPTION.electrics, roomClientIds: ['a'] }],
    });
    expect(keysOf(floorOf(fullFloor(), ghost))).not.toContain('wiring');
    expect(keysOf(floorOf(fullFloor(), projectData))).not.toContain('project');
    expect(keysOf(floorOf(inFull, electrics))).not.toContain('wiring');
  });

  it('prices only the first of two layers bound to one option', () => {
    const data = withTemplates(
      template('tpl', [
        layer('one', { kind: 'OPTION', optionId: projectOption }),
        layer('two', { kind: 'OPTION', optionId: projectOption }),
        finish(),
      ]),
    );
    const configuration = fullFloor({
      options: [{ optionId: projectOption, roomClientIds: ['a'] }],
    });
    const construction = floorOf(configuration, data);
    expect(layerOf(construction, 'one').amountCents).toBe(10000);
    expect(layerOf(construction, 'two').amountCents).toBeNull();
  });

  it('keeps the sum with the material lines and the option line', () => {
    const configuration = fullConfiguration({
      rooms: ['a', 'b', 'c'].map((id) => bedroom(floorSelection, id)),
      options: [{ optionId: projectOption, roomClientIds: ['a', 'b', 'c'] }],
    });
    const value = run(configuration, projectData);
    const total = constructionsOf(value).reduce(
      (sum, item) => sum + amountOfNew(item),
      0,
    );
    const materials = value.result.lines
      .filter((line) => line.section === 'MATERIALS')
      .reduce((sum, line) => sum + line.amountCents, 0);
    expect(total).toBe(materials + 10000);
  });
});

describe('contract', () => {
  const configuration = partialConfiguration({
    rooms: [
      room('a', {
        heatedFloor: true,
        selections: [
          select(CATEGORY.floor, PRODUCT.floor),
          select(CATEGORY.wallPaint, PRODUCT.wallPaint),
        ],
      }),
    ],
    options: [{ optionId: OPTION.extra, roomClientIds: ['a'] }],
  });

  it('passes the schema', () => {
    const { output } = run(configuration);
    expect(() => CutsSchema.parse(output)).not.toThrow();
  });

  it('is deterministic and does not mutate its inputs', () => {
    const result = estimate(configuration, baseData);
    const snapshot = structuredClone({ configuration, baseData, result });
    const first = cuts(configuration, baseData, result);
    const second = cuts(configuration, baseData, result);
    expect(second).toEqual(first);
    expect({ configuration, baseData, result }).toEqual(snapshot);
  });
});
