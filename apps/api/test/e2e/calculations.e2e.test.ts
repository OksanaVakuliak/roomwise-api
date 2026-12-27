import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ERROR_CODES } from '../../src/common/http/error-codes';
import { PublicationStatus } from '../../src/generated/prisma/enums';
import { productIds } from '../../src/modules/catalog/dataset/data/products';
import { CatalogCache } from '../../src/modules/catalog/public/catalog-cache';
import { elementsDataset } from '../../src/modules/elements/dataset/data';
import { elementTypeIds } from '../../src/modules/elements/dataset/data/element-types';
import { ElementsDatasetService } from '../../src/modules/elements/dataset/elements-dataset.service';
import { PricingDataService } from '../../src/modules/pricing/pricing-data/pricing-data.service';
import { createTestApp, type TestApp } from './app-factory';
import {
  buildEmptyPartialConfiguration,
  buildNamedBedroomsConfiguration,
  buildProjectsConfiguration,
  newIdempotencyKey,
  projectsStyleId,
  seedProjectsData,
} from './projects-fixtures';

const SEED_TIMEOUT_MS = 120_000;
const CALCULATIONS = '/api/v1/public/calculations';
const IDEMPOTENCY_HEADER = 'Idempotency-Key';
const FORWARDED_FOR_HEADER = 'x-forwarded-for';
const IPS_PER_OCTET = 250;
const VALIDITY_DAYS = 14;
const MS_PER_DAY = 86_400_000;
const TIME_TOLERANCE_MS = 1000;
const STALE_PRICING_VERSION = '0000000000000000';
const PRICE_OFFSET_CENTS = 500;
const PUBLIC_ID_PATTERN = /^[A-Za-z0-9_-]{22}$/;
const UNKNOWN_PUBLIC_ID = 'AAAAAAAAAAAAAAAAAAAAAA';
const UNKNOWN_VERSION_NUMBER = 99;
const MODIFIED_PRICE_CENTS = 123_456;
const SNAPSHOT_SCHEMA_VERSION = 4;
const LEGACY_SNAPSHOT_SCHEMA_VERSION = 3;
const LIVING_ROOM_CLIENT_ID = 'living-room';
const BATHROOM_CLIENT_ID = 'bathroom';

vi.setConfig({ hookTimeout: SEED_TIMEOUT_MS, testTimeout: SEED_TIMEOUT_MS });

interface LineView {
  id: string;
  productId: string | null;
  roomName: string | null;
  categoryName: string | null;
  product: { name: string; brand: string } | null;
}

describe('calculations e2e', () => {
  let testApp: TestApp;
  let currentPricingVersion: string;
  let created: request.Response;

  let ipCounter = 0;

  function savedBody(overrides: Record<string, unknown> = {}) {
    return {
      configuration: buildProjectsConfiguration(),
      styleId: projectsStyleId,
      clientPricingVersion: currentPricingVersion,
      clientTotalUsdCents: 1,
      ...overrides,
    };
  }

  function save(
    body: object,
    key: string | null = newIdempotencyKey(),
    lang = 'uk',
  ) {
    ipCounter += 1;
    const req = request(testApp.http)
      .post(`${CALCULATIONS}?lang=${lang}`)
      .set(
        FORWARDED_FOR_HEADER,
        `10.30.${Math.floor(ipCounter / IPS_PER_OCTET)}.${(ipCounter % IPS_PER_OCTET) + 1}`,
      );

    return (key === null ? req : req.set(IDEMPOTENCY_HEADER, key)).send(body);
  }

  function latest(publicId: string, lang = 'uk') {
    return request(testApp.http).get(
      `${CALCULATIONS}/${publicId}?lang=${lang}`,
    );
  }

  function findLine(lines: LineView[], productId: string): LineView {
    const line = lines.find((item) => item.productId === productId);
    expect(line).toBeDefined();

    return line as LineView;
  }

  function invalidateCaches(): void {
    testApp.app.get(PricingDataService).invalidate();
    testApp.app.get(CatalogCache).invalidate();
  }

  beforeAll(async () => {
    testApp = await createTestApp();
    await seedProjectsData(testApp);
    await testApp.prisma.$transaction((tx) =>
      testApp.app.get(ElementsDatasetService).upsert(elementsDataset, tx),
    );
    invalidateCaches();

    const pricing = await request(testApp.http)
      .get('/api/v1/public/pricing-data')
      .expect(200);
    currentPricingVersion = pricing.body.version as string;

    created = await save(savedBody());
  });

  afterAll(async () => {
    await testApp.close();
  });

  describe('POST /api/v1/public/calculations', () => {
    it('saves a snapshot equal to the live estimate', async () => {
      expect(created.status).toBe(201);

      const live = await request(testApp.http)
        .post('/api/v1/public/estimates')
        .send({ configuration: buildProjectsConfiguration() })
        .expect(200);
      const estimate = live.body.estimate;
      const { version } = created.body;

      expect(version.lines).toHaveLength(estimate.lines.length);
      version.lines.forEach((line: object, index: number) => {
        expect(line).toMatchObject(estimate.lines[index]);
      });
      expect(version.totals).toEqual(estimate.totals);
      expect(version.warnings).toEqual(estimate.warnings);
      expect(version.incomplete).toBe(estimate.incomplete);
      expect(version.pricingVersion).toBe(estimate.pricingVersion);
      expect(version.exchangeRate).toEqual(estimate.exchangeRate);
    });

    it('enriches lines with localized names', () => {
      const { version } = created.body;
      const flooring = findLine(
        version.lines,
        productIds.lightLaminateFlooring,
      );

      expect(flooring.product?.name).toBe('Ламінат світлого відтінку');
      expect(flooring.product?.brand).toBe('Stinova');
      expect(flooring.categoryName).toBe('Підлогове покриття');
      expect(flooring.roomName).toBe('Вітальня');
      expect(version.style).toEqual({
        id: projectsStyleId,
        name: 'Скандинавський',
      });
    });

    it('freezes cuts and derives risks in the version view', async () => {
      const { version } = created.body;

      expect(version.cuts.rooms).toEqual(expect.any(Array));
      expect(version.risks).toEqual(expect.any(Array));

      const row = await testApp.prisma.calculationVersion.findFirstOrThrow({
        where: { calculation: { publicId: version.publicId } },
      });
      expect(row.snapshot).toHaveProperty('schemaVersion', 4);
      expect(row.snapshot).toHaveProperty('cuts');

      const reopened = await latest(version.publicId).expect(200);
      expect(reopened.body.risks).toEqual(version.risks);
      expect(reopened.body.cuts).toEqual(version.cuts);
    });

    it('numbers the first version and lists it in versions', () => {
      const { version } = created.body;

      expect(version.number).toBe(1);
      expect(version.publicId).toMatch(PUBLIC_ID_PATTERN);
      expect(version.versions).toHaveLength(1);
      expect(version.versions[0]).toMatchObject({
        number: 1,
        totalUsdCents: version.totals.usdCents,
        expired: false,
      });
      expect(version.configuration).toEqual(buildProjectsConfiguration());
    });

    it('sets expiresAt from the validity setting', () => {
      const { version } = created.body;
      const lifetime =
        new Date(version.expiresAt).getTime() -
        new Date(version.createdAt).getTime();

      expect(version.expired).toBe(false);
      expect(Math.abs(lifetime - VALIDITY_DAYS * MS_PER_DAY)).toBeLessThan(
        TIME_TOLERANCE_MS,
      );
    });

    it('returns no price difference for the current pricing version', () => {
      expect(created.body.priceDifference).toBeNull();
    });

    it('returns the price difference for a stale pricing version', async () => {
      const savedTotal = created.body.version.totals.usdCents as number;
      const clientTotal = savedTotal + PRICE_OFFSET_CENTS;

      const response = await save(
        savedBody({
          clientPricingVersion: STALE_PRICING_VERSION,
          clientTotalUsdCents: clientTotal,
        }),
      );

      expect(response.status).toBe(201);
      expect(response.body.priceDifference).toEqual({
        clientTotalUsdCents: clientTotal,
        savedTotalUsdCents: savedTotal,
        diffCents: -PRICE_OFFSET_CENTS,
      });
    });

    it('keeps two bedrooms with distinct names after reopening', async () => {
      const response = await save(
        savedBody({ configuration: buildNamedBedroomsConfiguration() }),
      );
      expect(response.status).toBe(201);

      const reopened = await latest(response.body.version.publicId);
      const rooms = reopened.body.rooms as {
        name: string;
        roomTypeName: string;
      }[];

      expect(rooms.map((room) => room.name)).toEqual([
        'Master bedroom',
        'Kids room',
      ]);
      expect(rooms.map((room) => room.roomTypeName)).toEqual([
        'Спальня',
        'Спальня',
      ]);
      expect(
        reopened.body.configuration.rooms.map(
          (room: { name: string }) => room.name,
        ),
      ).toEqual(['Master bedroom', 'Kids room']);
    });

    it('keeps the area share of a selection in the saved configuration', async () => {
      const configuration = buildProjectsConfiguration();
      configuration.rooms[1].selections[1].areaShare = 60;

      const response = await save(savedBody({ configuration }));
      const reopened = await latest(response.body.version.publicId);

      expect(response.status).toBe(201);
      expect(response.body.version.configuration).toEqual(configuration);
      expect(reopened.body.configuration).toEqual(configuration);
      expect(
        response.body.version.warnings.map(
          (warning: { code: string }) => warning.code,
        ),
      ).toContain('AREA_SHARE_UNALLOCATED');
    });

    it('trims the room name', async () => {
      const configuration = buildNamedBedroomsConfiguration();
      configuration.rooms[0].name = '  Master bedroom  ';

      const response = await save(savedBody({ configuration }));

      expect(response.status).toBe(201);
      expect(response.body.version.rooms[0].name).toBe('Master bedroom');
    });

    it.each([
      ['empty', ''],
      ['blank', '   '],
      ['too long', 'a'.repeat(61)],
    ])('rejects a %s room name', async (_label, name) => {
      const configuration = buildNamedBedroomsConfiguration();
      configuration.rooms[0].name = name;

      const response = await save(savedBody({ configuration }));

      expect(response.status).toBe(400);
    });

    it('saves without a style when styleId is null', async () => {
      const response = await save(savedBody({ styleId: null }));

      expect(response.status).toBe(201);
      expect(response.body.version.style).toBeNull();
    });

    it('rejects a partial renovation with nothing picked with EMPTY_ESTIMATE', async () => {
      const before = await testApp.prisma.calculation.count();
      const configuration = buildEmptyPartialConfiguration();

      const response = await save(savedBody({ configuration }));

      expect(response.status).toBe(422);
      expect(response.body.error.code).toBe(ERROR_CODES.EMPTY_ESTIMATE);
      await expect(testApp.prisma.calculation.count()).resolves.toBe(before);
    });

    it('rejects an unknown style with STYLE_NOT_FOUND', async () => {
      const response = await save(savedBody({ styleId: randomUUID() }));

      expect(response.status).toBe(422);
      expect(response.body.error.code).toBe(ERROR_CODES.STYLE_NOT_FOUND);
    });

    it('rejects a draft style with STYLE_NOT_FOUND', async () => {
      const draft = await testApp.prisma.style.create({
        data: {
          name: { en: 'Draft', uk: 'Чернетка' },
          description: { en: 'Draft', uk: 'Чернетка' },
          sortOrder: 99,
          status: PublicationStatus.DRAFT,
        },
      });

      const response = await save(savedBody({ styleId: draft.id }));

      expect(response.status).toBe(422);
      expect(response.body.error.code).toBe(ERROR_CODES.STYLE_NOT_FOUND);
    });
  });

  describe('idempotency', () => {
    it('replays the first response for the same key and body', async () => {
      const key = newIdempotencyKey();
      const before = await testApp.prisma.calculation.count();

      const first = await save(savedBody(), key);
      const afterFirst = await testApp.prisma.calculation.count();
      const replay = await save(savedBody(), key);

      expect(first.status).toBe(201);
      expect(afterFirst).toBe(before + 1);
      expect(replay.status).toBe(first.status);
      expect(replay.body).toEqual(first.body);
      await expect(testApp.prisma.calculation.count()).resolves.toBe(
        afterFirst,
      );
    });

    it('answers 422 when the key is reused with another body', async () => {
      const key = newIdempotencyKey();
      await save(savedBody(), key);

      const response = await save(savedBody({ clientTotalUsdCents: 2 }), key);

      expect(response.status).toBe(422);
      expect(response.body.error.code).toBe(ERROR_CODES.IDEMPOTENCY_KEY_REUSED);
    });

    it('replays the stored result in the language of the repeat', async () => {
      const key = newIdempotencyKey();

      const first = await save(savedBody(), key, 'uk');
      const replay = await save(savedBody(), key, 'en');

      expect(first.status).toBe(201);
      expect(first.body.version.style.name).toBe('Скандинавський');
      expect(replay.status).toBe(201);
      expect(replay.body.version.publicId).toBe(first.body.version.publicId);
      expect(replay.body.version.number).toBe(first.body.version.number);
      expect(replay.body.version.style.name).toBe('Scandinavian');
    });

    it('answers 428 without the key', async () => {
      const response = await save(savedBody(), null);

      expect(response.status).toBe(428);
      expect(response.body.error.code).toBe(
        ERROR_CODES.IDEMPOTENCY_KEY_REQUIRED,
      );
    });
  });

  describe('GET /api/v1/public/calculations/{publicId}', () => {
    it('returns the latest version', async () => {
      const response = await latest(created.body.version.publicId);

      expect(response.status).toBe(200);
      expect(response.body).toEqual(created.body.version);
    });

    it('returns the same body for versions/1 of a single-version calculation', async () => {
      const { publicId } = created.body.version;

      const [byNumber, byLatest] = await Promise.all([
        request(testApp.http).get(
          `${CALCULATIONS}/${publicId}/versions/1?lang=uk`,
        ),
        latest(publicId),
      ]);

      expect(byNumber.status).toBe(200);
      expect(byNumber.body).toEqual(byLatest.body);
    });

    it('localizes names by lang', async () => {
      const { publicId } = created.body.version;

      const [uk, en] = await Promise.all([
        latest(publicId, 'uk'),
        latest(publicId, 'en'),
      ]);
      const enFlooring = findLine(
        en.body.lines,
        productIds.lightLaminateFlooring,
      );
      const ukFlooring = findLine(
        uk.body.lines,
        productIds.lightLaminateFlooring,
      );

      expect(en.body.style.name).toBe('Scandinavian');
      expect(uk.body.style.name).toBe('Скандинавський');
      expect(en.body.rooms[0].name).toBe('Living room');
      expect(uk.body.rooms[0].name).toBe('Вітальня');
      expect(enFlooring.product?.name).toBe('Light laminate flooring');
      expect(ukFlooring.product?.name).toBe('Ламінат світлого відтінку');
      expect(enFlooring.categoryName).toBe('Floor covering');
      expect(enFlooring.roomName).toBe('Living room');
      expect(en.body.lines.map((line: LineView) => line.id)).toEqual(
        uk.body.lines.map((line: LineView) => line.id),
      );
    });

    it('answers identical 404 bodies for unknown publicId and unknown number', async () => {
      const { publicId } = created.body.version;

      const responses = await Promise.all([
        request(testApp.http).get(`${CALCULATIONS}/${UNKNOWN_PUBLIC_ID}`),
        request(testApp.http).get(
          `${CALCULATIONS}/${publicId}/versions/${UNKNOWN_VERSION_NUMBER}`,
        ),
        request(testApp.http).get(
          `${CALCULATIONS}/${UNKNOWN_PUBLIC_ID}/versions/1`,
        ),
      ]);

      for (const response of responses) {
        expect(response.status).toBe(404);
        expect(response.body.error.code).toBe(
          ERROR_CODES.CALCULATION_NOT_FOUND,
        );
        expect(response.body).toEqual(responses[0].body);
      }
    });
  });

  describe('snapshot elements', () => {
    function withElements(livingRoom: unknown, bathroom: unknown = null) {
      const configuration = buildProjectsConfiguration();

      return {
        ...configuration,
        rooms: configuration.rooms.map((room) => ({
          ...room,
          elements:
            room.clientId === LIVING_ROOM_CLIENT_ID ? livingRoom : bathroom,
        })),
      };
    }

    function layoutOf(version: { elements: { rooms: object[] } }, id: string) {
      const room = version.elements.rooms.find(
        (item) => (item as { roomClientId: string }).roomClientId === id,
      ) as { layout: { openings: { kind: string }[] } };
      expect(room).toBeDefined();

      return room.layout;
    }

    function livingElementsOf(configuration: {
      rooms: { clientId: string; elements?: unknown }[];
    }) {
      return configuration.rooms.find(
        (room) => room.clientId === LIVING_ROOM_CLIENT_ID,
      )?.elements;
    }

    function placedElements() {
      return [
        {
          clientId: 'placed-door',
          typeId: elementTypeIds.DOOR_INTERIOR,
          origin: 'ADDED',
          placement: { wall: 'C', offsetMm: 1500, bottomMm: 0 },
          size: { widthMm: 900, heightMm: 2100 },
          swing: { side: 'RIGHT', opens: 'OUT' },
        },
        {
          clientId: 'placed-window',
          typeId: elementTypeIds.WINDOW,
          origin: 'ADDED',
          placement: { wall: 'D', offsetMm: 600, bottomMm: 900 },
          size: { widthMm: 1200, heightMm: 1400 },
        },
      ];
    }

    const placedOpenings = [
      {
        clientId: 'placed-door',
        wall: 'C',
        offsetMm: 1500,
        bottomMm: 0,
        widthMm: 900,
        heightMm: 2100,
        swing: { side: 'RIGHT', opens: 'OUT' },
      },
      {
        clientId: 'placed-window',
        wall: 'D',
        offsetMm: 600,
        bottomMm: 900,
        widthMm: 1200,
        heightMm: 1400,
        swing: null,
      },
    ];

    function savePlaced(livingRoom: unknown = placedElements()) {
      return save(
        savedBody({ configuration: withElements(livingRoom) }),
      ).expect(201);
    }

    function recalculate(publicId: string) {
      ipCounter += 1;

      return request(testApp.http)
        .post(`${CALCULATIONS}/${publicId}/versions?lang=uk`)
        .set(
          FORWARDED_FOR_HEADER,
          `10.31.${Math.floor(ipCounter / IPS_PER_OCTET)}.${(ipCounter % IPS_PER_OCTET) + 1}`,
        )
        .set(IDEMPOTENCY_HEADER, newIdempotencyKey())
        .send({ basedOnVersion: 1 });
    }

    function storeCalculation(
      publicId: string,
      snapshot: object,
      schemaVersion: number,
    ) {
      return testApp.prisma.calculation.create({
        data: {
          publicId,
          latestVersionNumber: 1,
          versions: {
            create: {
              number: 1,
              snapshot,
              snapshotSchemaVersion: schemaVersion,
              pricingVersion: currentPricingVersion,
              totalUsdCents: 1,
              incomplete: false,
              expiresAt: new Date(Date.now() + VALIDITY_DAYS * MS_PER_DAY),
            },
          },
        },
      });
    }

    it('stores schema version 4 in the row and the snapshot', async () => {
      const response = await save(
        savedBody({ configuration: withElements(null) }),
      ).expect(201);
      const row = await testApp.prisma.calculationVersion.findFirstOrThrow({
        where: { calculation: { publicId: response.body.version.publicId } },
      });

      expect(row.snapshotSchemaVersion).toBe(SNAPSHOT_SCHEMA_VERSION);
      expect(row.snapshot).toHaveProperty(
        'schemaVersion',
        SNAPSHOT_SCHEMA_VERSION,
      );
    });

    it('lays out the default set when elements is null', async () => {
      const response = await save(
        savedBody({ configuration: withElements(null) }),
      ).expect(201);
      const { version } = response.body;
      const living = layoutOf(version, LIVING_ROOM_CLIENT_ID);
      const bathroom = layoutOf(version, BATHROOM_CLIENT_ID);

      expect(living.openings.map((opening) => opening.kind)).toEqual(
        expect.arrayContaining(['DOOR_INTERIOR', 'WINDOW']),
      );
      expect(bathroom.openings.map((opening) => opening.kind)).toEqual([
        'DOOR_INTERIOR',
      ]);
      expect(version.elements.wallThicknessMm).toBe(
        elementsDataset.settings.wallThicknessMm,
      );
      expect(version.elements.types).toEqual(
        expect.arrayContaining([
          {
            id: elementTypeIds.DOOR_INTERIOR,
            kind: 'DOOR_INTERIOR',
            name: { uk: 'Міжкімнатні двері', en: 'Interior door' },
          },
        ]),
      );
      for (const room of version.configuration.rooms) {
        expect(room.elements).toBeNull();
      }
    });

    it('lays out the visitor set when elements is an array', async () => {
      const elements = [
        {
          clientId: 'only-window',
          typeId: elementTypeIds.WINDOW,
          origin: 'ADDED',
        },
      ];
      const response = await save(
        savedBody({ configuration: withElements(elements, []) }),
      ).expect(201);
      const { version } = response.body;

      expect(
        layoutOf(version, LIVING_ROOM_CLIENT_ID).openings.map(
          (opening) => opening.kind,
        ),
      ).toEqual(['WINDOW']);
      expect(layoutOf(version, BATHROOM_CLIENT_ID).openings).toEqual([]);
      expect(
        version.elements.types.map((type: { id: string }) => type.id),
      ).toEqual([elementTypeIds.WINDOW]);
      expect(
        version.configuration.rooms.find(
          (room: { clientId: string }) =>
            room.clientId === LIVING_ROOM_CLIENT_ID,
        ).elements,
      ).toEqual(elements);
    });

    it('does not change the totals with the elements set', async () => {
      const withDefaults = await save(
        savedBody({ configuration: withElements(null) }),
      ).expect(201);
      const withoutElements = await save(
        savedBody({ configuration: withElements([], []) }),
      ).expect(201);

      expect(withoutElements.body.version.totals).toEqual(
        withDefaults.body.version.totals,
      );
      expect(withoutElements.body.version.pricingVersion).toBe(
        withDefaults.body.version.pricingVersion,
      );
    });

    it('keeps the stored elements after the element catalog changes', async () => {
      const response = await save(
        savedBody({ configuration: withElements(null) }),
      ).expect(201);
      const { publicId } = response.body.version;
      const original = await latest(publicId).expect(200);
      const before = await testApp.prisma.elementType.findUniqueOrThrow({
        where: { id: elementTypeIds.WINDOW },
      });

      try {
        await testApp.prisma.elementType.update({
          where: { id: elementTypeIds.WINDOW },
          data: {
            name: { uk: 'Перейменоване', en: 'Renamed' },
            enabled: false,
          },
        });
        invalidateCaches();

        const after = await latest(publicId).expect(200);

        expect(after.body.elements).toEqual(original.body.elements);
        expect(after.body.configuration).toEqual(original.body.configuration);
      } finally {
        await testApp.prisma.elementType.update({
          where: { id: elementTypeIds.WINDOW },
          data: { name: before.name as object, enabled: before.enabled },
        });
        invalidateCaches();
      }
    });

    it('reads a stored v3 snapshot without elements', async () => {
      const { snapshot } =
        await testApp.prisma.calculationVersion.findFirstOrThrow({
          where: { calculation: { publicId: created.body.version.publicId } },
        });
      const legacy = JSON.parse(JSON.stringify(snapshot));
      delete legacy.elements;
      legacy.schemaVersion = LEGACY_SNAPSHOT_SCHEMA_VERSION;
      for (const room of legacy.configuration.rooms) {
        delete room.elements;
      }
      const publicId = 'LegacyV3SnapshotAAAAAA';
      await storeCalculation(publicId, legacy, LEGACY_SNAPSHOT_SCHEMA_VERSION);

      const response = await latest(publicId).expect(200);

      expect(response.body.elements).toBeUndefined();
      expect(response.body.lines.length).toBeGreaterThan(0);
    });

    it('keeps placement, size and swing in the configuration and the layout', async () => {
      const response = await savePlaced();
      const { version } = response.body;
      const reopened = await latest(version.publicId).expect(200);

      for (const view of [version, reopened.body]) {
        expect(livingElementsOf(view.configuration)).toEqual(placedElements());
        expect(layoutOf(view, LIVING_ROOM_CLIENT_ID).openings).toMatchObject(
          placedOpenings,
        );
      }
    });

    it('accepts a size outside the catalog range and clamps it in the layout', async () => {
      const [door, window] = placedElements();
      const elements = [
        { ...door, size: { widthMm: 5000, heightMm: 5000 } },
        { ...window, size: { widthMm: 100, heightMm: 100 } },
      ];

      const response = await savePlaced(elements);
      const { version } = response.body;

      expect(livingElementsOf(version.configuration)).toEqual(elements);
      expect(layoutOf(version, LIVING_ROOM_CLIENT_ID).openings).toMatchObject([
        { clientId: 'placed-door', widthMm: 1000, heightMm: 2200 },
        { clientId: 'placed-window', widthMm: 600, heightMm: 900 },
      ]);
    });

    it.each([
      [
        'an unknown wall',
        { placement: { wall: 'E', offsetMm: 0, bottomMm: 0 } },
      ],
      ['an unknown swing side', { swing: { side: 'MIDDLE', opens: 'IN' } }],
      ['a zero width', { size: { widthMm: 0, heightMm: 2000 } }],
      ['a zero height', { size: { widthMm: 800, heightMm: 0 } }],
    ])('rejects an element with %s', async (_label, invalid) => {
      const [door] = placedElements();

      const response = await save(
        savedBody({
          configuration: withElements([{ ...door, ...invalid }]),
        }),
      );

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe(ERROR_CODES.VALIDATION_FAILED);
    });

    it('does not change the totals with a placement', async () => {
      const elements = placedElements();
      const automatic = elements.map(
        ({ placement: _placement, ...element }) => element,
      );

      const placed = await savePlaced(elements);
      const unplaced = await savePlaced(automatic);

      expect(placed.body.version.totals).toEqual(unplaced.body.version.totals);
    });

    it('keeps the placement in a recalculated version', async () => {
      const original = await savePlaced();
      const { publicId } = original.body.version;

      const response = await recalculate(publicId).expect(201);

      expect(response.body.number).toBe(2);
      expect(livingElementsOf(response.body.configuration)).toEqual(
        placedElements(),
      );
      expect(response.body.elements).toEqual(original.body.version.elements);
    });

    it('reads a stored v4 snapshot with openings without swing', async () => {
      const original = await savePlaced();
      const { snapshot } =
        await testApp.prisma.calculationVersion.findFirstOrThrow({
          where: { calculation: { publicId: original.body.version.publicId } },
        });
      const legacy = JSON.parse(JSON.stringify(snapshot));
      for (const room of legacy.elements.rooms) {
        for (const opening of room.layout.openings) {
          delete opening.swing;
        }
      }
      const publicId = 'SwinglessV4SnapshotAAA';
      await storeCalculation(publicId, legacy, SNAPSHOT_SCHEMA_VERSION);

      const response = await latest(publicId).expect(200);
      const { openings } = layoutOf(response.body, LIVING_ROOM_CLIENT_ID);

      expect(openings).toHaveLength(placedOpenings.length);
      for (const opening of openings) {
        expect(opening).not.toHaveProperty('swing');
      }
    });
  });

  describe('snapshot immutability', () => {
    it('keeps names and amounts after catalog and price changes', async () => {
      const { publicId } = created.body.version;
      const original = await latest(publicId);
      const renamedId = productIds.lightLaminateFlooring;
      const repricedId = productIds.whiteMattePorcelainFloorTile;
      const archivedId = productIds.whiteGlossyWallTile;
      const before = await testApp.prisma.product.findMany({
        where: { id: { in: [renamedId, repricedId, archivedId] } },
      });

      try {
        await testApp.prisma.product.update({
          where: { id: renamedId },
          data: { name: { en: 'Renamed', uk: 'Перейменований' } },
        });
        await testApp.prisma.product.update({
          where: { id: repricedId },
          data: { priceCents: MODIFIED_PRICE_CENTS },
        });
        await testApp.prisma.product.update({
          where: { id: archivedId },
          data: { status: PublicationStatus.ARCHIVED },
        });
        invalidateCaches();

        const live = await request(testApp.http)
          .post('/api/v1/public/estimates')
          .send({ configuration: buildProjectsConfiguration() })
          .expect(200);
        const after = await latest(publicId);

        expect(live.body.estimate.totals.usdCents).not.toBe(
          original.body.totals.usdCents,
        );
        expect(after.status).toBe(200);
        const { priceStatus: originalStatus, ...originalView } = original.body;
        const { priceStatus: afterStatus, ...afterView } = after.body;
        expect(afterView).toEqual(originalView);
        expect(originalStatus.changed).toBe(false);
        expect(afterStatus.changed).toBe(true);
        expect(findLine(after.body.lines, renamedId).product?.name).toBe(
          'Ламінат світлого відтінку',
        );
      } finally {
        for (const product of before) {
          await testApp.prisma.product.update({
            where: { id: product.id },
            data: {
              name: product.name as object,
              priceCents: product.priceCents,
              status: product.status,
            },
          });
        }
        invalidateCaches();
      }
    });

    it('rejects updates of calculation_versions rows', async () => {
      const { publicId } = created.body.version;
      const calculation = await testApp.prisma.calculation.findUniqueOrThrow({
        where: { publicId },
      });

      await expect(
        testApp.prisma.$executeRawUnsafe(
          `UPDATE calculation_versions SET total_usd_cents = total_usd_cents + 1 WHERE calculation_id = '${calculation.id}'`,
        ),
      ).rejects.toThrow();
    });
  });
});
