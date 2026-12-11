import { describe, expect, it } from 'vitest';
import {
  type Configuration,
  type Construction,
  cuts,
  estimate,
  type PricingData,
  type PricingOption,
} from '../src';
import {
  CATEGORY,
  PRODUCT,
  partialConfiguration,
  room,
  scopeData,
  select,
} from './fixtures/scope';
import { finish, layer, template } from './support/cuts-templates';

const OPTIONS = {
  wiring: 'opt-wiring',
  pipes: 'opt-pipes',
  ventilation: 'opt-ventilation',
  light: 'opt-light',
} as const;

const insert = (
  key: string,
  optionId: string,
  hatch: 'cable' | 'pipe' | 'air',
) =>
  layer(
    key,
    { kind: 'OPTION', optionId },
    { hatch, thicknessMm: 10, role: 'INSERT' },
  );

const wallTemplate = template(
  'tpl-wall',
  [
    finish('paint'),
    insert('wiring_chase', OPTIONS.wiring, 'cable'),
    insert('wall_pipes', OPTIONS.pipes, 'pipe'),
    layer('plaster', { kind: 'NONE' }, { hatch: 'plaster', thicknessMm: 15 }),
    layer('wall_base', { kind: 'NONE' }, { hatch: 'brick', thicknessMm: 120 }),
  ],
  { surface: 'WALLS', categoryId: CATEGORY.wallPaint },
);

const floorTemplate = template(
  'tpl-floor',
  [
    finish('laminate'),
    insert('floor_pipes', OPTIONS.pipes, 'pipe'),
    layer('screed', { kind: 'NONE' }, { hatch: 'screed', thicknessMm: 50 }),
  ],
  { surface: 'FLOOR', categoryId: CATEGORY.floor },
);

const ceilingTemplate = template(
  'tpl-ceiling',
  [
    finish('canvas'),
    insert('vent_duct', OPTIONS.ventilation, 'air'),
    insert('light_embed', OPTIONS.light, 'cable'),
    layer('slab', { kind: 'NONE' }, { hatch: 'concrete', thicknessMm: 150 }),
  ],
  { surface: 'CEILING', categoryId: CATEGORY.ceiling },
);

const option = (
  id: string,
  unit: PricingOption['unit'],
  priceCoefficientKeys: string[],
  roomTypeCodes: string[] = [],
): PricingOption => ({
  id,
  code: null,
  kind: 'ENGINEERING',
  priceCents: null,
  unit,
  roomTypeCodes,
  priceCoefficientKeys,
  scopes: ['PARTIAL'],
  minQuantity: null,
  maxQuantity: null,
  available: true,
});

const data: PricingData = {
  ...scopeData,
  coefficients: {
    ...scopeData.coefficients,
    eng_wiring_sqm: 9,
    mat_wiring_sqm: 11,
    eng_pipes_room: 100,
    mat_pipes_room: 40,
    eng_vent_room: 85,
    mat_vent_room: 60,
    eng_light_piece: 12,
  },
  options: [
    ...scopeData.options,
    option(OPTIONS.wiring, 'ROOM_SQM', ['eng_wiring_sqm', 'mat_wiring_sqm']),
    option(
      OPTIONS.pipes,
      'ROOM',
      ['eng_pipes_room', 'mat_pipes_room'],
      ['BATHROOM', 'KITCHEN'],
    ),
    option(OPTIONS.ventilation, 'ROOM', ['eng_vent_room', 'mat_vent_room']),
    option(OPTIONS.light, 'PIECE', ['eng_light_piece']),
  ],
  layerTemplates: [wallTemplate, floorTemplate, ceilingTemplate],
};

const selections = [
  select(CATEGORY.floor, PRODUCT.floor),
  select(CATEGORY.wallPaint, PRODUCT.wallPaint),
  select(CATEGORY.ceiling, PRODUCT.ceiling),
];

const configure = (
  options: Configuration['options'],
  roomTypes: string[] = ['BEDROOM', 'BATHROOM'],
) =>
  partialConfiguration({
    rooms: roomTypes.map((code, index) =>
      room(`r${index}`, {
        roomTypeCode: code as Configuration['rooms'][number]['roomTypeCode'],
        selections,
      }),
    ),
    options,
  });

const run = (configuration: Configuration) => {
  const result = estimate(configuration, data);
  return { result, output: cuts(configuration, data, result) };
};

const constructionsOf = (
  configuration: Configuration,
  roomId: string,
): Construction[] =>
  run(configuration).output.rooms.find((item) => item.roomClientId === roomId)
    ?.constructions ?? [];

const insertsOf = (constructions: Construction[], key?: string) =>
  constructions.flatMap((construction) =>
    construction.layers
      .filter((item) => item.role === 'INSERT')
      .filter((item) => key === undefined || item.key === key)
      .map((item) => ({ surface: construction.surface, ...item })),
  );

const lineAmount = (configuration: Configuration, optionId: string) =>
  run(configuration).result.lines.find(
    (line) => line.id === `ENGINEERING:option:${optionId}`,
  );

describe('wiring option', () => {
  const configuration = configure([
    { optionId: OPTIONS.wiring, roomClientIds: ['r0', 'r1'] },
  ]);

  it('adds a wiring chase insert to the wall of every selected room', () => {
    for (const roomId of ['r0', 'r1']) {
      const inserts = insertsOf(constructionsOf(configuration, roomId));
      expect(inserts.map((item) => [item.surface, item.key])).toEqual([
        ['WALLS', 'wiring_chase'],
      ]);
    }
  });

  it('prices the chase with the room share of the option line', () => {
    const line = lineAmount(configuration, OPTIONS.wiring);
    expect(line?.status).toBe('OK');
    const amounts = ['r0', 'r1'].map((roomId) => {
      const [chase] = insertsOf(
        constructionsOf(configuration, roomId),
        'wiring_chase',
      );
      expect(chase?.sources).toEqual([
        { lineId: `ENGINEERING:option:${OPTIONS.wiring}` },
      ]);
      return chase?.amountCents ?? 0;
    });
    expect(amounts[0]).toBe(Math.round(12 * 20 * 100));
    expect(amounts[0]).toBe(amounts[1]);
    expect(amounts[0] + amounts[1]).toBe(line?.amountCents);
  });
});

describe('pipes option', () => {
  const configuration = configure(
    [{ optionId: OPTIONS.pipes, roomClientIds: ['r0', 'r1', 'r2'] }],
    ['BEDROOM', 'BATHROOM', 'LIVING_ROOM'],
  );

  it('adds pipe inserts to the wall and the floor of a bathroom', () => {
    const inserts = insertsOf(constructionsOf(configuration, 'r1'));
    expect(inserts.map((item) => [item.surface, item.key])).toEqual([
      ['FLOOR', 'floor_pipes'],
      ['WALLS', 'wall_pipes'],
    ]);
  });

  it('skips a bedroom and a living room even when they are selected', () => {
    expect(insertsOf(constructionsOf(configuration, 'r0'))).toEqual([]);
    expect(insertsOf(constructionsOf(configuration, 'r2'))).toEqual([]);
  });

  it('prices only the bathroom with the whole option line', () => {
    const line = lineAmount(configuration, OPTIONS.pipes);
    const total = insertsOf(constructionsOf(configuration, 'r1')).reduce(
      (sum, item) => sum + (item.amountCents ?? 0),
      0,
    );
    expect(total).toBe(line?.amountCents);
    expect(total).toBeGreaterThan(0);
  });
});

describe('ceiling options', () => {
  const configuration = configure([
    { optionId: OPTIONS.ventilation, roomClientIds: ['r0'] },
    { optionId: OPTIONS.light, quantity: 4 },
  ]);

  it('puts ventilation and light embeds into the ceiling cut only', () => {
    const inserts = insertsOf(constructionsOf(configuration, 'r0'));
    expect(inserts.map((item) => [item.surface, item.key])).toEqual([
      ['CEILING', 'vent_duct'],
      ['CEILING', 'light_embed'],
    ]);
  });

  it('prices each insert with its option line', () => {
    const inserts = insertsOf(constructionsOf(configuration, 'r0'));
    const vent = lineAmount(configuration, OPTIONS.ventilation);
    expect(inserts[0]?.amountCents).toBe(vent?.amountCents);
    expect(inserts[0]?.sources).toEqual([
      { lineId: `ENGINEERING:option:${OPTIONS.ventilation}` },
    ]);
    expect(inserts[1]?.sources).toEqual([
      { lineId: `ENGINEERING:option:${OPTIONS.light}` },
    ]);
  });
});

describe('light embeds placed in chosen rooms', () => {
  const configuration = configure([
    { optionId: OPTIONS.light, quantity: 4, roomClientIds: ['r0'] },
  ]);

  it('adds the embeds only to the ceiling of the chosen room', () => {
    expect(
      insertsOf(constructionsOf(configuration, 'r0'), 'light_embed'),
    ).toHaveLength(1);
    expect(
      insertsOf(constructionsOf(configuration, 'r1'), 'light_embed'),
    ).toEqual([]);
  });

  it('gives the chosen room the whole option line', () => {
    const [embed] = insertsOf(
      constructionsOf(configuration, 'r0'),
      'light_embed',
    );
    expect(embed?.amountCents).toBe(
      lineAmount(configuration, OPTIONS.light)?.amountCents,
    );
    expect(embed?.amountCents).toBeGreaterThan(0);
  });
});

describe('option not selected', () => {
  it('leaves no insert layers in any construction', () => {
    const configuration = configure([]);
    for (const roomId of ['r0', 'r1']) {
      expect(insertsOf(constructionsOf(configuration, roomId))).toEqual([]);
    }
  });
});

describe('sum of inserts per option', () => {
  it('equals the option line over all constructions of the room', () => {
    const configuration = configure(
      [{ optionId: OPTIONS.pipes, roomClientIds: ['r0', 'r1'] }],
      ['KITCHEN', 'BATHROOM'],
    );
    const line = lineAmount(configuration, OPTIONS.pipes);
    const total = ['r0', 'r1'].reduce(
      (sum, roomId) =>
        sum +
        insertsOf(constructionsOf(configuration, roomId)).reduce(
          (inner, item) => inner + (item.amountCents ?? 0),
          0,
        ),
      0,
    );
    expect(total).toBe(line?.amountCents);
  });
});
