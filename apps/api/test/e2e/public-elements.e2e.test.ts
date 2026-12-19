import { ElementCatalogSchema } from '@roomwise/calc-engine';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ElementKind, RoomTypeCode } from '../../src/generated/prisma/client';
import { CatalogCache } from '../../src/modules/catalog/public/catalog-cache';
import { createTestApp, type TestApp } from './app-factory';

const PATH = '/api/v1/public/elements';
const FOREIGN_VERSION = 'ffffffffffffffff';
const WALL_THICKNESS_MM = 120;

const interiorDoorId = '5b0c0a52-0d2a-4c53-9c8e-1d1c6a1f0001';
const windowId = '5b0c0a52-0d2a-4c53-9c8e-1d1c6a1f0002';
const skirtingId = '5b0c0a52-0d2a-4c53-9c8e-1d1c6a1f0003';
const disabledSillId = '5b0c0a52-0d2a-4c53-9c8e-1d1c6a1f0004';

const openingConstraints = {
  minCornerOffsetMm: 100,
  minGapMm: 300,
  minTopGapMm: 100,
};

function range(min: number, preferred: number, max: number) {
  return { min, default: preferred, max };
}

describe('public elements e2e', () => {
  let testApp: TestApp;

  beforeAll(async () => {
    testApp = await createTestApp();
  });

  afterAll(async () => {
    await testApp.close();
  });

  describe('with an empty database', () => {
    it('returns no types', async () => {
      const response = await request(testApp.http).get(PATH).expect(200);

      expect(response.body.types).toEqual([]);
      expect(response.body.defaultSets).toEqual([]);
      expect(ElementCatalogSchema.safeParse(response.body).success).toBe(true);
    });
  });

  describe('with seeded elements', () => {
    beforeAll(async () => {
      const { prisma } = testApp;
      const bedroom = await prisma.roomType.create({
        data: {
          code: RoomTypeCode.BEDROOM,
          name: { en: 'Bedroom', uk: 'Спальня' },
          sortOrder: 1,
        },
      });

      await prisma.elementType.createMany({
        data: [
          {
            id: interiorDoorId,
            kind: ElementKind.DOOR_INTERIOR,
            name: { en: 'Interior door', uk: 'Міжкімнатні двері' },
            widthMm: range(600, 800, 1000),
            heightMm: range(1900, 2000, 2200),
            depthMm: 40,
            bottomMm: 0,
            constraints: openingConstraints,
            sortOrder: 1,
          },
          {
            id: windowId,
            kind: ElementKind.WINDOW,
            name: { en: 'Window', uk: 'Вікно' },
            widthMm: range(600, 1400, 2400),
            heightMm: range(900, 1500, 1800),
            depthMm: 70,
            bottomMm: 850,
            constraints: { ...openingConstraints, minCornerOffsetMm: 300 },
            sortOrder: 2,
          },
          {
            id: skirtingId,
            kind: ElementKind.SKIRTING_FLOOR,
            name: { en: 'Floor skirting', uk: 'Плінтус підлоговий' },
            widthMm: range(40, 60, 120),
            heightMm: range(40, 60, 120),
            depthMm: 15,
            bottomMm: 0,
            sortOrder: 3,
          },
          {
            id: disabledSillId,
            kind: ElementKind.WINDOW_SILL,
            name: { en: 'Window sill', uk: 'Підвіконня' },
            enabled: false,
            widthMm: range(20, 30, 50),
            heightMm: range(20, 30, 50),
            depthMm: 250,
            bottomMm: 0,
            sortOrder: 4,
          },
        ],
      });
      await prisma.elementDefaultSet.create({
        data: {
          roomTypeId: bedroom.id,
          items: [
            { elementTypeId: interiorDoorId, quantity: 1 },
            { elementTypeId: windowId, quantity: 1 },
            { elementTypeId: skirtingId, quantity: 1 },
            { elementTypeId: disabledSillId, quantity: 1 },
          ],
        },
      });
      await prisma.elementSettings.create({
        data: { id: 1, wallThicknessMm: WALL_THICKNESS_MM },
      });
      testApp.app.get(CatalogCache).invalidate();
    });

    it('returns a catalog that passes ElementCatalogSchema', async () => {
      const response = await request(testApp.http).get(PATH).expect(200);

      const parsed = ElementCatalogSchema.safeParse(response.body);
      expect(parsed.success).toBe(true);
      expect(response.body.settings.wallThicknessMm).toBe(WALL_THICKNESS_MM);
      expect(
        response.body.types.map((type: { id: string }) => type.id),
      ).toEqual([interiorDoorId, windowId, skirtingId]);
    });

    it('omits a disabled type from types and default sets', async () => {
      const response = await request(testApp.http).get(PATH).expect(200);

      const typeIds = response.body.types.map(
        (type: { id: string }) => type.id,
      );
      expect(typeIds).not.toContain(disabledSillId);
      expect(response.body.defaultSets).toHaveLength(1);
      expect(response.body.defaultSets[0].roomTypeCode).toBe('BEDROOM');
      expect(
        response.body.defaultSets[0].items.map(
          (item: { elementTypeId: string }) => item.elementTypeId,
        ),
      ).toEqual([interiorDoorId, windowId, skirtingId]);
    });

    it('sets an ETag and answers 304 on a matching If-None-Match', async () => {
      const first = await request(testApp.http).get(PATH).expect(200);

      expect(first.headers.etag).toBe(`"${first.body.version}"`);

      const second = await request(testApp.http)
        .get(PATH)
        .set('If-None-Match', first.headers.etag)
        .expect(304);

      expect(second.text).toBe('');
    });

    it('answers 200 when If-None-Match carries another version', async () => {
      await request(testApp.http)
        .get(PATH)
        .set('If-None-Match', `"${FOREIGN_VERSION}"`)
        .expect(200);
    });
  });
});
