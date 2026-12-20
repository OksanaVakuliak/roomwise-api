import type { Cuts } from '@roomwise/calc-engine';
import { describe, expect, it } from 'vitest';
import type { CatalogSnapshotReadService } from '../../catalog/snapshot-read/catalog-snapshot-read.service';
import {
  SNAPSHOT_SCHEMA_VERSION,
  type Snapshot,
  SnapshotSchema,
} from '../snapshot/snapshot.schema';
import {
  type PresentVersionInput,
  VersionViewPresenter,
} from './version-view.presenter';
import { versionViewSchema } from './version-view.schema';

const IMAGE_ID = '3f1c9a52-8d0e-4f7a-9b61-2c5d7e8a1b34';

const name = (en: string) => ({ en, uk: `${en}-uk` });

const emptySection = { usdCents: 0, uahKopecks: null };

const buildSnapshot = (): Snapshot => ({
  schemaVersion: SNAPSHOT_SCHEMA_VERSION,
  createdAt: '2026-10-22T10:00:00.000Z',
  pricingVersion: 'v1',
  configuration: {
    scope: 'FULL',
    finishLevel: 'ROUGH',
    totalAreaSqm: 50,
    balconyAreaSqm: 0,
    balconyTiles: false,
    rooms: [
      {
        clientId: 'r1',
        roomTypeCode: 'BEDROOM',
        lengthM: 4,
        widthM: 3,
        heightM: 2.7,
        heatedFloor: false,
        selections: [{ categoryId: 'c1', productId: 'p1' }],
      },
    ],
    options: [],
    currency: 'USD',
  },
  style: { id: 's1', name: name('Modern') },
  rooms: [
    {
      clientId: 'r1',
      roomTypeCode: 'BEDROOM',
      roomTypeName: name('Bedroom'),
      lengthM: 4,
      widthM: 3,
      heightM: 2.7,
      heatedFloor: false,
    },
  ],
  lines: [
    {
      id: 'l1',
      section: 'MATERIALS',
      status: 'OK',
      roomClientId: 'r1',
      categoryId: 'c1',
      productId: 'p1',
      optionId: null,
      packageItemId: null,
      ruleId: null,
      quantity: 12,
      unit: 'SQM',
      unitPriceCents: 1000,
      amountCents: 12000,
      amountUahKopecks: null,
      warnings: [],
      error: null,
      roomName: name('Bedroom'),
      categoryName: name('Floor'),
      product: {
        name: name('Laminate'),
        brand: 'Brand',
        manufacturer: 'Maker',
        color: name('Oak'),
        size: name('120x20'),
        image: { id: IMAGE_ID, publicId: 'roomwise/laminate' },
      },
      optionName: null,
      packageItemName: null,
      ruleName: null,
    },
  ],
  estimate: {
    totals: {
      usdCents: 12000,
      uahKopecks: null,
      sections: {
        BASE: emptySection,
        OBJECT: emptySection,
        MATERIALS: emptySection,
        ENGINEERING: emptySection,
        ADDITIONAL: emptySection,
      },
    },
    warnings: [],
    incomplete: false,
    currency: 'USD',
  },
  pricing: {
    exchangeRate: null,
    baseRate: null,
    coefficients: {},
    rules: [],
  },
});

const message = (title: string) => ({
  uk: { title: `${title}-uk`, text: 'text', suggestion: 'suggestion' },
  en: { title, text: 'text', suggestion: 'suggestion' },
});

const remark = (
  number: number,
  severity: 'PROBLEM' | 'HINT',
  title: string,
) => ({
  number,
  layerKey: 'finish',
  ruleIds: [`rule-${number}`],
  severity,
  messages: [message(title)],
});

const construction = (
  surface: 'FLOOR' | 'WALLS' | 'CEILING',
  remarks: ReturnType<typeof remark>[],
  categoryId = 'c1',
) => ({
  surface,
  categoryId,
  productId: 'p1',
  areaShare: null,
  totalThicknessMm: 10,
  thicknessKnown: true,
  layers: [],
  remarks,
  hints: [],
});

const buildCuts = (): Cuts => ({
  rooms: [
    {
      roomClientId: 'r1',
      constructions: [
        construction('FLOOR', [
          remark(1, 'PROBLEM', 'Wet floor'),
          remark(2, 'HINT', 'Soft hint'),
        ]),
        construction('WALLS', [remark(1, 'PROBLEM', 'Heavy tile')]),
      ],
    },
  ],
});

const catalog = {
  imageRef: ({ id, publicId }: { id: string; publicId: string }) => ({
    id,
    thumb: `https://img.test/thumb/${publicId}`,
    card: `https://img.test/card/${publicId}`,
    zoom: `https://img.test/zoom/${publicId}`,
  }),
} as unknown as CatalogSnapshotReadService;

const presenter = new VersionViewPresenter(catalog);

const NOW = new Date('2026-10-23T12:00:00.000Z');

const buildInput = (
  overrides: Partial<PresentVersionInput> = {},
): PresentVersionInput => ({
  publicId: 'abc',
  version: {
    number: 2,
    snapshot: buildSnapshot(),
    pricingVersion: 'v1',
    incomplete: false,
    expiresAt: new Date('2026-11-01T00:00:00.000Z'),
    createdAt: new Date('2026-10-22T10:00:00.000Z'),
  },
  versions: [],
  priceStatus: null,
  lang: 'en',
  now: NOW,
  ...overrides,
});

describe('VersionViewPresenter', () => {
  it('localizes texts to the requested language', () => {
    const uk = presenter.present(buildInput({ lang: 'uk' }));
    const en = presenter.present(buildInput({ lang: 'en' }));

    expect(uk.style?.name).toBe('Modern-uk');
    expect(uk.rooms[0].name).toBe('Bedroom-uk');
    expect(uk.lines[0].roomName).toBe('Bedroom-uk');
    expect(uk.lines[0].categoryName).toBe('Floor-uk');
    expect(uk.lines[0].product?.name).toBe('Laminate-uk');
    expect(uk.lines[0].product?.color).toBe('Oak-uk');
    expect(en.style?.name).toBe('Modern');
    expect(en.rooms[0].name).toBe('Bedroom');
    expect(en.lines[0].product?.size).toBe('120x20');
    expect(en.lines[0].optionName).toBeNull();
  });

  it('passes the snapshot elements through and omits them for old snapshots', () => {
    const elements = { wallThicknessMm: 120, types: [], rooms: [] };
    const snapshot = { ...buildSnapshot(), elements };
    const version = { ...buildInput().version, snapshot };

    const current = presenter.present(buildInput({ version }));
    const legacy = presenter.present(buildInput());

    expect(current.elements).toEqual(elements);
    expect(legacy.elements).toBeUndefined();
  });

  it('localizes accessory names and defaults to none for old snapshots', () => {
    const snapshot = buildSnapshot();
    snapshot.pricing.accessories = { glue: name('Glue') };
    const version = { ...buildInput().version, snapshot };

    const uk = presenter.present(buildInput({ lang: 'uk', version }));
    const en = presenter.present(buildInput({ lang: 'en', version }));
    const old = presenter.present(buildInput());

    expect(uk.accessories).toEqual({ glue: 'Glue-uk' });
    expect(en.accessories).toEqual({ glue: 'Glue' });
    expect(old.accessories).toEqual({});
    expect(versionViewSchema.safeParse(uk).success).toBe(true);
  });

  it('uses the custom room name and keeps the room type name apart', () => {
    const snapshot = buildSnapshot();
    snapshot.rooms[0].name = 'Master bedroom';
    const version = { ...buildInput().version, snapshot };

    const uk = presenter.present(buildInput({ lang: 'uk', version }));
    const en = presenter.present(buildInput({ lang: 'en', version }));

    expect(uk.rooms[0].name).toBe('Master bedroom');
    expect(uk.rooms[0].roomTypeName).toBe('Bedroom-uk');
    expect(uk.lines[0].roomName).toBe('Master bedroom');
    expect(en.rooms[0].name).toBe('Master bedroom');
    expect(en.rooms[0].roomTypeName).toBe('Bedroom');
    expect(en.lines[0].roomName).toBe('Master bedroom');
    expect(versionViewSchema.safeParse(en).success).toBe(true);
  });

  it('falls back to the room type name for a snapshot without a room name', () => {
    const snapshot = SnapshotSchema.parse(buildSnapshot());
    expect(snapshot.rooms[0]).not.toHaveProperty('name');

    const view = presenter.present(
      buildInput({
        lang: 'uk',
        version: { ...buildInput().version, snapshot },
      }),
    );

    expect(view.rooms[0].name).toBe('Bedroom-uk');
    expect(view.rooms[0].roomTypeName).toBe('Bedroom-uk');
    expect(view.lines[0].roomName).toBe('Bedroom-uk');
  });

  it('maps the product image to an image reference', () => {
    const view = presenter.present(buildInput());

    expect(view.lines[0].product?.image).toEqual({
      id: IMAGE_ID,
      thumb: 'https://img.test/thumb/roomwise/laminate',
      card: 'https://img.test/card/roomwise/laminate',
      zoom: 'https://img.test/zoom/roomwise/laminate',
    });
  });

  it('keeps a missing image, product and style as null', () => {
    const snapshot = buildSnapshot();
    snapshot.lines[0].product = { ...snapshot.lines[0].product!, image: null };
    snapshot.lines.push({ ...snapshot.lines[0], id: 'l2', product: null });
    snapshot.style = null;

    const view = presenter.present(
      buildInput({ version: { ...buildInput().version, snapshot } }),
    );

    expect(view.lines[0].product?.image).toBeNull();
    expect(view.lines[1].product).toBeNull();
    expect(view.style).toBeNull();
  });

  it('marks a version expired exactly at its expiry time', () => {
    const expiredAt = (expiresAt: Date) =>
      presenter.present(
        buildInput({ version: { ...buildInput().version, expiresAt } }),
      ).expired;

    expect(expiredAt(new Date(NOW.getTime() + 1))).toBe(false);
    expect(expiredAt(NOW)).toBe(true);
    expect(expiredAt(new Date(NOW.getTime() - 1))).toBe(true);
  });

  it('lists versions newest first with their own expiry flags', () => {
    const view = presenter.present(
      buildInput({
        versions: [
          {
            number: 1,
            createdAt: new Date('2026-10-01T00:00:00.000Z'),
            totalUsdCents: 100,
            expiresAt: NOW,
          },
          {
            number: 3,
            createdAt: new Date('2026-10-22T00:00:00.000Z'),
            totalUsdCents: 300,
            expiresAt: new Date(NOW.getTime() + 1),
          },
          {
            number: 2,
            createdAt: new Date('2026-10-10T00:00:00.000Z'),
            totalUsdCents: 200,
            expiresAt: new Date(NOW.getTime() - 1),
          },
        ],
      }),
    );

    expect(view.versions.map((item) => item.number)).toEqual([3, 2, 1]);
    expect(view.versions.map((item) => item.expired)).toEqual([
      false,
      true,
      true,
    ]);
    expect(view.versions[0].createdAt).toBe('2026-10-22T00:00:00.000Z');
  });

  it('takes totals, warnings and exchange rate from the snapshot', () => {
    const snapshot = buildSnapshot();
    snapshot.pricing.exchangeRate = {
      rate: '44.5483',
      date: '2026-10-22',
      source: 'NBU',
    };

    const view = presenter.present(
      buildInput({ version: { ...buildInput().version, snapshot } }),
    );

    expect(view.totals).toEqual(snapshot.estimate.totals);
    expect(view.warnings).toEqual([]);
    expect(view.exchangeRate).toEqual(snapshot.pricing.exchangeRate);
  });

  it('produces output that satisfies the view schema', () => {
    const view = presenter.present(
      buildInput({
        versions: [
          {
            number: 1,
            createdAt: new Date('2026-10-01T00:00:00.000Z'),
            totalUsdCents: 100,
            expiresAt: NOW,
          },
        ],
      }),
    );

    expect(versionViewSchema.safeParse(view).success).toBe(true);
  });

  describe('cuts and risks', () => {
    const withCuts = (cuts: Cuts | undefined, custom?: string) => {
      const snapshot = buildSnapshot();
      snapshot.cuts = cuts;
      if (custom) {
        snapshot.rooms[0].name = custom;
      }
      return { ...buildInput().version, snapshot };
    };

    it('exposes the frozen cuts with both languages', () => {
      const cuts = buildCuts();

      const view = presenter.present(buildInput({ version: withCuts(cuts) }));

      expect(view.cuts).toEqual(cuts);
      expect(versionViewSchema.safeParse(view).success).toBe(true);
    });

    it('derives risks from PROBLEM remarks only', () => {
      const view = presenter.present(
        buildInput({ lang: 'uk', version: withCuts(buildCuts()) }),
      );

      expect(view.risks).toEqual([
        {
          roomClientId: 'r1',
          roomName: 'Bedroom-uk',
          surface: 'FLOOR',
          categoryId: 'c1',
          number: 1,
          ruleId: 'rule-1',
          title: { uk: 'Wet floor-uk', en: 'Wet floor' },
        },
        {
          roomClientId: 'r1',
          roomName: 'Bedroom-uk',
          surface: 'WALLS',
          categoryId: 'c1',
          number: 1,
          ruleId: 'rule-1',
          title: { uk: 'Heavy tile-uk', en: 'Heavy tile' },
        },
      ]);
    });

    it('emits one risk per message of a merged PROBLEM remark', () => {
      const merged = remark(3, 'PROBLEM', 'First rule');
      merged.messages.push(message('Second rule'));
      merged.ruleIds.push('rule-b');
      const cuts: Cuts = {
        rooms: [
          {
            roomClientId: 'r1',
            constructions: [construction('FLOOR', [merged])],
          },
        ],
      };

      const view = presenter.present(
        buildInput({ lang: 'uk', version: withCuts(cuts) }),
      );

      expect(view.risks).toEqual([
        {
          roomClientId: 'r1',
          roomName: 'Bedroom-uk',
          surface: 'FLOOR',
          categoryId: 'c1',
          number: 3,
          ruleId: 'rule-3',
          title: { uk: 'First rule-uk', en: 'First rule' },
        },
        {
          roomClientId: 'r1',
          roomName: 'Bedroom-uk',
          surface: 'FLOOR',
          categoryId: 'c1',
          number: 3,
          ruleId: 'rule-b',
          title: { uk: 'Second rule-uk', en: 'Second rule' },
        },
      ]);
    });

    it('tells apart two constructions on the same surface', () => {
      const cuts: Cuts = {
        rooms: [
          {
            roomClientId: 'r1',
            constructions: [
              construction('FLOOR', [remark(1, 'PROBLEM', 'Wet floor')], 'c1'),
              construction('FLOOR', [remark(1, 'PROBLEM', 'Wet floor')], 'c2'),
            ],
          },
        ],
      };

      const view = presenter.present(buildInput({ version: withCuts(cuts) }));

      expect(view.risks.map((risk) => risk.categoryId)).toEqual(['c1', 'c2']);
    });

    it('names the risk room by its custom name', () => {
      const view = presenter.present(
        buildInput({ version: withCuts(buildCuts(), 'Master bedroom') }),
      );

      expect(view.risks.map((risk) => risk.roomName)).toEqual([
        'Master bedroom',
        'Master bedroom',
      ]);
    });

    it('gives no cuts and no risks for a snapshot without cuts', () => {
      const view = presenter.present(buildInput());

      expect(view.cuts).toBeUndefined();
      expect(view.risks).toEqual([]);
      expect(versionViewSchema.safeParse(view).success).toBe(true);
    });
  });
});
