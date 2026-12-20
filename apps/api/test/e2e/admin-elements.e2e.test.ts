import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ERROR_CODES } from '../../src/common/http/error-codes';
import { ElementKind, RoomTypeCode } from '../../src/generated/prisma/client';
import { CatalogCache } from '../../src/modules/catalog/public/catalog-cache';
import { createTestApp, type TestApp } from './app-factory';
import { createAdmin, login } from './auth-helpers';

const TYPES = '/api/v1/admin/elements/types';
const SETS = '/api/v1/admin/elements/default-sets';
const SETTINGS = '/api/v1/admin/elements/settings';
const PUBLIC = '/api/v1/public/elements';
const RANDOM_UUID = '00000000-0000-4000-8000-000000000000';

const doorId = '6c1d1b63-1e3b-4d64-8d9f-2e2d7b2a0001';
const sillId = '6c1d1b63-1e3b-4d64-8d9f-2e2d7b2a0002';
const skirtingId = '6c1d1b63-1e3b-4d64-8d9f-2e2d7b2a0003';
const disabledId = '6c1d1b63-1e3b-4d64-8d9f-2e2d7b2a0004';

const constraints = { minCornerOffsetMm: 100, minGapMm: 300, minTopGapMm: 100 };

type Method = 'get' | 'put' | 'patch';

interface TypeBody {
  id: string;
  kind: string;
  enabled: boolean;
  name: { uk: string; en: string };
  widthMm: { min: number; default: number; max: number };
  revision: string;
  updatedBy: { id: string; login: string } | null;
}

interface SetBody {
  roomTypeId: string;
  roomTypeCode: string;
  items: Array<{ elementTypeId: string; quantity: number }>;
  revision: string | null;
}

function range(min: number, preferred: number, max: number) {
  return { min, default: preferred, max };
}

describe('admin elements e2e', () => {
  let testApp: TestApp;
  let adminId: string;
  let adminCookie: string;
  let demoCookie: string;
  let bedroomId: string;
  let kitchenId: string;

  const authed = (method: Method, path: string, cookie = adminCookie) =>
    request(testApp.http)[method](path).set('Cookie', cookie);

  async function publicVersion(): Promise<string> {
    const response = await request(testApp.http).get(PUBLIC).expect(200);
    return response.body.version;
  }

  async function getType(id: string): Promise<TypeBody> {
    const response = await authed('get', `${TYPES}/${id}`).expect(200);
    return response.body;
  }

  async function getSettings() {
    const response = await authed('get', SETTINGS).expect(200);
    return response.body as { wallThicknessMm: number; revision: string };
  }

  async function getSet(roomTypeId: string): Promise<SetBody> {
    const response = await authed('get', SETS).expect(200);
    return response.body.items.find(
      (entry: SetBody) => entry.roomTypeId === roomTypeId,
    );
  }

  function errorPaths(response: request.Response): string[] {
    return (response.body.error.fields ?? []).map(
      (field: { path: string }) => field.path,
    );
  }

  beforeAll(async () => {
    testApp = await createTestApp();
    const { prisma } = testApp;
    const admin = await createAdmin(prisma);
    adminId = admin.id;
    adminCookie = await login(testApp.http, admin.login, admin.password);
    const demo = await createAdmin(prisma, { isDemo: true });
    demoCookie = await login(testApp.http, demo.login, demo.password);

    const bedroom = await prisma.roomType.create({
      data: {
        code: RoomTypeCode.BEDROOM,
        name: { en: 'Bedroom', uk: 'Спальня' },
        sortOrder: 1,
      },
    });
    const kitchen = await prisma.roomType.create({
      data: {
        code: RoomTypeCode.KITCHEN,
        name: { en: 'Kitchen', uk: 'Кухня' },
        sortOrder: 2,
      },
    });
    bedroomId = bedroom.id;
    kitchenId = kitchen.id;

    await prisma.elementType.createMany({
      data: [
        {
          id: doorId,
          kind: ElementKind.DOOR_INTERIOR,
          name: { en: 'Interior door', uk: 'Міжкімнатні двері' },
          widthMm: range(600, 800, 1000),
          heightMm: range(1900, 2000, 2200),
          depthMm: 40,
          bottomMm: 0,
          constraints,
          sortOrder: 1,
        },
        {
          id: sillId,
          kind: ElementKind.WINDOW_SILL,
          name: { en: 'Window sill', uk: 'Підвіконня' },
          widthMm: range(20, 30, 50),
          heightMm: range(20, 30, 50),
          depthMm: 250,
          bottomMm: 0,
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
          id: disabledId,
          kind: ElementKind.ARCH,
          name: { en: 'Arch', uk: 'Арка' },
          enabled: false,
          widthMm: range(600, 900, 1500),
          heightMm: range(1900, 2100, 2400),
          depthMm: 0,
          bottomMm: 0,
          constraints,
          sortOrder: 4,
        },
      ],
    });
    await prisma.elementSettings.create({
      data: { id: 1, wallThicknessMm: 120 },
    });
    testApp.app.get(CatalogCache).invalidate();
  });

  afterAll(async () => {
    await testApp.close();
  });

  describe('authentication', () => {
    const routes: Array<{ method: Method; path: string }> = [
      { method: 'get', path: TYPES },
      { method: 'get', path: `${TYPES}/${RANDOM_UUID}` },
      { method: 'patch', path: `${TYPES}/${RANDOM_UUID}` },
      { method: 'get', path: SETS },
      { method: 'put', path: `${SETS}/${RANDOM_UUID}` },
      { method: 'get', path: SETTINGS },
      { method: 'patch', path: SETTINGS },
    ];

    it.each(routes)('answers 401 for $method $path', async (route) => {
      const response = await request(testApp.http)[route.method](route.path);

      expect(response.status).toBe(401);
      expect(response.body.error.code).toBe(ERROR_CODES.UNAUTHENTICATED);
    });
  });

  describe('types', () => {
    it('lists every type including disabled ones in order', async () => {
      const response = await authed('get', TYPES).expect(200);

      expect(response.body.items.map((type: TypeBody) => type.id)).toEqual([
        doorId,
        sillId,
        skirtingId,
        disabledId,
      ]);
      expect(
        response.body.items.find((type: TypeBody) => type.id === disabledId)
          .enabled,
      ).toBe(false);
    });

    it('reads one type', async () => {
      const type = await getType(doorId);

      expect(type.kind).toBe('DOOR_INTERIOR');
      expect(type.updatedBy).toBeNull();
    });

    it('answers 404 for an unknown id', async () => {
      const response = await authed('get', `${TYPES}/${RANDOM_UUID}`);

      expect(response.status).toBe(404);
      expect(response.body.error.code).toBe(ERROR_CODES.NOT_FOUND);

      const patched = await authed('patch', `${TYPES}/${RANDOM_UUID}`).send({
        revision: randomUUID(),
        enabled: true,
      });
      expect(patched.status).toBe(404);
    });

    it('updates a type, bumps the revision and changes the public version', async () => {
      const before = await getType(doorId);
      const versionBefore = await publicVersion();

      const response = await authed('patch', `${TYPES}/${doorId}`).send({
        revision: before.revision,
        name: { uk: 'Двері', en: 'Door' },
        widthMm: range(700, 900, 1100),
      });

      expect(response.status).toBe(200);
      expect(response.body.name).toEqual({ uk: 'Двері', en: 'Door' });
      expect(response.body.widthMm).toEqual(range(700, 900, 1100));
      expect(response.body.revision).not.toBe(before.revision);
      expect(response.body.updatedBy).toEqual({
        id: adminId,
        login: expect.any(String),
      });
      expect(await publicVersion()).not.toBe(versionBefore);
    });

    it('disables a type and drops it from the public catalog', async () => {
      const before = await getType(skirtingId);
      const versionBefore = await publicVersion();

      const response = await authed('patch', `${TYPES}/${skirtingId}`).send({
        revision: before.revision,
        enabled: false,
      });

      expect(response.status).toBe(200);
      expect(response.body.enabled).toBe(false);
      const catalog = await request(testApp.http).get(PUBLIC).expect(200);
      expect(catalog.body.version).not.toBe(versionBefore);
      expect(
        catalog.body.types.map((type: { id: string }) => type.id),
      ).not.toContain(skirtingId);

      await authed('patch', `${TYPES}/${skirtingId}`)
        .send({ revision: response.body.revision, enabled: true })
        .expect(200);
    });

    it('rejects min above max with a field path', async () => {
      const { revision } = await getType(doorId);

      const response = await authed('patch', `${TYPES}/${doorId}`).send({
        revision,
        widthMm: range(1200, 1300, 1000),
      });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe(ERROR_CODES.VALIDATION_FAILED);
      expect(
        errorPaths(response).some((path) => path.startsWith('widthMm')),
      ).toBe(true);
    });

    it('rejects an empty name', async () => {
      const { revision } = await getType(doorId);

      const response = await authed('patch', `${TYPES}/${doorId}`).send({
        revision,
        name: { uk: '  ', en: 'Door' },
      });

      expect(response.status).toBe(400);
      expect(errorPaths(response)).toContain('name.uk');
    });

    it('rejects a negative value', async () => {
      const { revision } = await getType(doorId);

      const response = await authed('patch', `${TYPES}/${doorId}`).send({
        revision,
        widthMm: range(-5, 800, 1000),
        bottomMm: -1,
      });

      expect(response.status).toBe(400);
      expect(errorPaths(response)).toEqual(
        expect.arrayContaining(['widthMm.min', 'bottomMm']),
      );
    });

    it('rejects a type that no longer fits under 4000 mm', async () => {
      const { revision } = await getType(doorId);

      const response = await authed('patch', `${TYPES}/${doorId}`).send({
        revision,
        bottomMm: 2500,
      });

      expect(response.status).toBe(400);
      expect(errorPaths(response)).toContain('bottomMm');
    });

    it('rejects unknown properties and constraints on a finishing kind', async () => {
      const { revision } = await getType(sillId);

      const unknown = await authed('patch', `${TYPES}/${sillId}`).send({
        revision,
        kind: 'WINDOW',
      });
      expect(unknown.status).toBe(400);

      const finishing = await authed('patch', `${TYPES}/${sillId}`).send({
        revision,
        constraints,
      });
      expect(finishing.status).toBe(400);
      expect(errorPaths(finishing)).toContain('constraints');
    });

    it('answers 409 STALE_REVISION with the current revision', async () => {
      const current = await getType(doorId);

      const response = await authed('patch', `${TYPES}/${doorId}`).send({
        revision: randomUUID(),
        enabled: true,
      });

      expect(response.status).toBe(409);
      expect(response.body.error.code).toBe(ERROR_CODES.STALE_REVISION);
      expect(response.body.error.params.currentRevision).toBe(current.revision);
    });
  });

  describe('default sets', () => {
    it('lists one entry per room type, empty without a row', async () => {
      const response = await authed('get', SETS).expect(200);

      expect(
        response.body.items.map((entry: SetBody) => entry.roomTypeId),
      ).toEqual([bedroomId, kitchenId]);
      expect(response.body.items[0]).toMatchObject({
        roomTypeCode: 'BEDROOM',
        roomTypeName: { en: 'Bedroom', uk: 'Спальня' },
        items: [],
        revision: null,
      });
    });

    it('creates the row with a null revision and replaces it afterwards', async () => {
      const versionBefore = await publicVersion();

      const created = await authed('put', `${SETS}/${bedroomId}`).send({
        revision: null,
        items: [
          { elementTypeId: doorId, quantity: 2 },
          { elementTypeId: sillId, quantity: 1 },
        ],
      });

      expect(created.status).toBe(200);
      expect(created.body.items).toHaveLength(2);
      expect(created.body.revision).toEqual(expect.any(String));
      const versionCreated = await publicVersion();
      expect(versionCreated).not.toBe(versionBefore);

      const replaced = await authed('put', `${SETS}/${bedroomId}`).send({
        revision: created.body.revision,
        items: [{ elementTypeId: disabledId, quantity: 1 }],
      });

      expect(replaced.status).toBe(200);
      expect(replaced.body.items).toEqual([
        { elementTypeId: disabledId, quantity: 1 },
      ]);
      expect(replaced.body.revision).not.toBe(created.body.revision);
      expect(await publicVersion()).not.toBe(versionCreated);
      expect(await getSet(bedroomId)).toMatchObject({
        items: [{ elementTypeId: disabledId, quantity: 1 }],
      });
    });

    it('answers 409 when creating over an existing row', async () => {
      const current = await getSet(bedroomId);

      const response = await authed('put', `${SETS}/${bedroomId}`).send({
        revision: null,
        items: [],
      });

      expect(response.status).toBe(409);
      expect(response.body.error.code).toBe(ERROR_CODES.STALE_REVISION);
      expect(response.body.error.params.currentRevision).toBe(current.revision);
    });

    it('answers 409 on a stale revision', async () => {
      const current = await getSet(bedroomId);

      const response = await authed('put', `${SETS}/${bedroomId}`).send({
        revision: randomUUID(),
        items: [],
      });

      expect(response.status).toBe(409);
      expect(response.body.error.params.currentRevision).toBe(current.revision);
    });

    it('answers 404 for an unknown room type', async () => {
      const response = await authed('put', `${SETS}/${RANDOM_UUID}`).send({
        revision: null,
        items: [],
      });

      expect(response.status).toBe(404);
      expect(response.body.error.code).toBe(ERROR_CODES.NOT_FOUND);
    });

    it('rejects an unknown element type', async () => {
      const response = await authed('put', `${SETS}/${kitchenId}`).send({
        revision: null,
        items: [
          { elementTypeId: doorId, quantity: 1 },
          { elementTypeId: RANDOM_UUID, quantity: 1 },
        ],
      });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe(ERROR_CODES.VALIDATION_FAILED);
      expect(errorPaths(response)).toContain('items.1.elementTypeId');
    });

    it('rejects a finishing kind with a quantity other than one', async () => {
      const response = await authed('put', `${SETS}/${kitchenId}`).send({
        revision: null,
        items: [{ elementTypeId: sillId, quantity: 2 }],
      });

      expect(response.status).toBe(400);
      expect(errorPaths(response)).toContain('items.0.quantity');
    });

    it('rejects an opening kind above the quantity limit', async () => {
      const response = await authed('put', `${SETS}/${kitchenId}`).send({
        revision: null,
        items: [{ elementTypeId: doorId, quantity: 7 }],
      });

      expect(response.status).toBe(400);
      expect(errorPaths(response)).toContain('items.0.quantity');
    });

    it('rejects a duplicate element type', async () => {
      const response = await authed('put', `${SETS}/${kitchenId}`).send({
        revision: null,
        items: [
          { elementTypeId: doorId, quantity: 1 },
          { elementTypeId: doorId, quantity: 1 },
        ],
      });

      expect(response.status).toBe(400);
      expect(errorPaths(response)).toContain('items.1.elementTypeId');
    });

    it('leaves the stored set unchanged after a rejected write', async () => {
      expect((await getSet(kitchenId)).revision).toBeNull();
    });
  });

  describe('settings', () => {
    it('reads the settings', async () => {
      const settings = await getSettings();

      expect(settings.wallThicknessMm).toBe(120);
    });

    it('updates the wall thickness and changes the public version', async () => {
      const before = await getSettings();
      const versionBefore = await publicVersion();

      const response = await authed('patch', SETTINGS).send({
        revision: before.revision,
        wallThicknessMm: 50,
      });

      expect(response.status).toBe(200);
      expect(response.body.wallThicknessMm).toBe(50);
      expect(response.body.revision).not.toBe(before.revision);
      expect(await publicVersion()).not.toBe(versionBefore);

      await authed('patch', SETTINGS)
        .send({ revision: response.body.revision, wallThicknessMm: 400 })
        .expect(200);
    });

    it.each([49, 401])('rejects a wall thickness of %i', async (value) => {
      const { revision } = await getSettings();

      const response = await authed('patch', SETTINGS).send({
        revision,
        wallThicknessMm: value,
      });

      expect(response.status).toBe(400);
      expect(errorPaths(response)).toContain('wallThicknessMm');
    });

    it('answers 409 on a stale revision', async () => {
      const current = await getSettings();

      const response = await authed('patch', SETTINGS).send({
        revision: randomUUID(),
        wallThicknessMm: 150,
      });

      expect(response.status).toBe(409);
      expect(response.body.error.code).toBe(ERROR_CODES.STALE_REVISION);
      expect(response.body.error.params.currentRevision).toBe(current.revision);
    });
  });

  describe('demo admin', () => {
    it('may read', async () => {
      await authed('get', TYPES, demoCookie).expect(200);
      await authed('get', SETS, demoCookie).expect(200);
      await authed('get', SETTINGS, demoCookie).expect(200);
    });

    it('answers 403 DEMO_FORBIDDEN for every write and changes nothing', async () => {
      const type = await getType(doorId);
      const settings = await getSettings();
      const set = await getSet(bedroomId);
      const version = await publicVersion();

      const responses = await Promise.all([
        authed('patch', `${TYPES}/${doorId}`, demoCookie).send({
          revision: type.revision,
          enabled: false,
        }),
        authed('put', `${SETS}/${bedroomId}`, demoCookie).send({
          revision: set.revision,
          items: [],
        }),
        authed('patch', SETTINGS, demoCookie).send({
          revision: settings.revision,
          wallThicknessMm: 200,
        }),
      ]);

      for (const response of responses) {
        expect(response.status).toBe(403);
        expect(response.body.error.code).toBe(ERROR_CODES.DEMO_FORBIDDEN);
      }
      expect(await getType(doorId)).toEqual(type);
      expect(await getSettings()).toEqual(settings);
      expect(await publicVersion()).toBe(version);
    });
  });
});
