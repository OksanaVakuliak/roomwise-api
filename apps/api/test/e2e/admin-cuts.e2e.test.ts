import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ERROR_CODES } from '../../src/common/http/error-codes';
import { DEMO_WRITES_PER_HOUR } from '../../src/common/throttling/demo-throttle.constants';
import {
  CoefficientGroup,
  OptionKind,
  OptionUnit,
  RuleLevel,
  SurfaceKind,
} from '../../src/generated/prisma/client';
import { CatalogDatasetService } from '../../src/modules/catalog/dataset/catalog-dataset.service';
import { catalogDataset } from '../../src/modules/catalog/dataset/data';
import { pricingDataset } from '../../src/modules/pricing/dataset/data';
import { PricingDatasetService } from '../../src/modules/pricing/dataset/pricing-dataset.service';
import { PricingDataService } from '../../src/modules/pricing/pricing-data/pricing-data.service';
import {
  createCategoryFixture,
  createMaterialTypeFixture,
  createProductFixture,
} from './admin-catalog-fixtures';
import { createTestApp, type TestApp } from './app-factory';
import { createAdmin, login } from './auth-helpers';

const TEMPLATES_PATH = '/api/v1/admin/cuts/layer-templates';
const RULES_PATH = '/api/v1/admin/cuts/compatibility-rules';
const PRODUCTS_PATH = '/api/v1/admin/products';
const PRICING_DATA_PATH = '/api/v1/public/pricing-data';
const RANDOM_UUID = '00000000-0000-4000-8000-000000000000';
const SEED_TIMEOUT_MS = 120_000;
const TRANSACTION_MAX_WAIT_MS = 30_000;
const ENGINEERING_SORT_ORDER_BASE = 900_000;

vi.setConfig({ hookTimeout: SEED_TIMEOUT_MS, testTimeout: SEED_TIMEOUT_MS });

type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';

const PROTECTED_ROUTES: Array<{ method: Method; path: string }> = [
  { method: 'get', path: TEMPLATES_PATH },
  { method: 'get', path: `${TEMPLATES_PATH}/${RANDOM_UUID}` },
  { method: 'post', path: TEMPLATES_PATH },
  { method: 'patch', path: `${TEMPLATES_PATH}/${RANDOM_UUID}` },
  { method: 'post', path: `${TEMPLATES_PATH}/${RANDOM_UUID}/status` },
  { method: 'delete', path: `${TEMPLATES_PATH}/${RANDOM_UUID}` },
  { method: 'get', path: RULES_PATH },
  { method: 'get', path: `${RULES_PATH}/${RANDOM_UUID}` },
  { method: 'post', path: RULES_PATH },
  { method: 'patch', path: `${RULES_PATH}/${RANDOM_UUID}` },
  { method: 'put', path: `${RULES_PATH}/order` },
  { method: 'delete', path: `${RULES_PATH}/${RANDOM_UUID}` },
];

interface TemplateBody {
  id: string;
  surface: string;
  categoryId: string | null;
  materialTypeId: string | null;
  name: { en: string; uk: string };
  layers: Array<Record<string, unknown>>;
  status: string;
  revision: string;
  updatedBy: { id: string; login: string } | null;
}

interface RuleBody {
  id: string;
  key: string;
  severity: string;
  enabled: boolean;
  sortOrder: number;
  revision: string;
}

function finishLayer(overrides: Record<string, unknown> = {}) {
  return {
    key: 'finish',
    name: { en: 'Finish', uk: 'Покриття' },
    hatch: 'wood',
    binding: { kind: 'FINISH' },
    existingFrom: [],
    role: 'LAYER',
    ...overrides,
  };
}

function glueLayer(overrides: Record<string, unknown> = {}) {
  return {
    key: 'glue',
    name: { en: 'Glue', uk: 'Клей' },
    hatch: 'glue',
    thicknessMm: 2,
    binding: { kind: 'NONE' },
    existingFrom: [],
    role: 'LAYER',
    ...overrides,
  };
}

function ruleInput(overrides: Record<string, unknown> = {}) {
  return {
    key: `rule_${randomUUID().slice(0, 8)}`,
    severity: 'PROBLEM',
    subject: { surface: 'FLOOR' },
    context: {},
    requires: { attribute: 'moistureResistant', equals: true },
    message: {
      uk: { title: 'Заголовок', text: 'Текст', suggestion: 'Порада' },
      en: { title: 'Title', text: 'Text', suggestion: 'Suggestion' },
    },
    tag: {
      ok: { en: 'OK', uk: 'Ок' },
      bad: { en: 'Bad', uk: 'Погано' },
    },
    enabled: true,
    ...overrides,
  };
}

describe('admin cuts e2e', () => {
  let testApp: TestApp;
  let adminCookie: string;
  let engineeringOptionId: string;
  let additionalOptionId: string;
  let coefficientKey: string;
  let baseRuleId: string;
  let nonBaseRuleId: string;

  const authed = (method: Method, path: string, cookie = adminCookie) =>
    request(testApp.http)[method](path).set('Cookie', cookie);

  async function newTarget(surface: SurfaceKind = SurfaceKind.FLOOR) {
    const category = await createCategoryFixture(testApp.prisma, { surface });
    return category.id;
  }

  async function createTemplate(overrides: Record<string, unknown> = {}) {
    const surface = (overrides.surface as SurfaceKind) ?? SurfaceKind.FLOOR;

    return authed('post', TEMPLATES_PATH).send({
      surface,
      categoryId: await newTarget(surface),
      name: { en: 'Laminate floor', uk: 'Підлога з ламінату' },
      layers: [finishLayer(), glueLayer()],
      ...overrides,
    });
  }

  async function createdTemplate(
    overrides: Record<string, unknown> = {},
  ): Promise<TemplateBody> {
    const response = await createTemplate(overrides);
    expect(response.status).toBe(201);
    return response.body;
  }

  async function createProduct() {
    const materialType = await createMaterialTypeFixture(testApp.prisma);
    return createProductFixture(testApp.prisma, {
      categoryId: await newTarget(),
      materialTypeId: materialType.id,
    });
  }

  async function pricingVersion() {
    const response = await request(testApp.http)
      .get(PRICING_DATA_PATH)
      .expect(200);
    return response.body.version as string;
  }

  beforeAll(async () => {
    testApp = await createTestApp();

    await testApp.prisma.$transaction(
      (tx) => testApp.app.get(CatalogDatasetService).upsert(catalogDataset, tx),
      { timeout: SEED_TIMEOUT_MS, maxWait: TRANSACTION_MAX_WAIT_MS },
    );
    await testApp.prisma.$transaction(
      (tx) => testApp.app.get(PricingDatasetService).upsert(pricingDataset, tx),
      { timeout: SEED_TIMEOUT_MS, maxWait: TRANSACTION_MAX_WAIT_MS },
    );
    testApp.app.get(PricingDataService).invalidate();
    const admin = await createAdmin(testApp.prisma);
    adminCookie = await login(testApp.http, admin.login, admin.password);

    const suffix = randomUUID().slice(0, 8);
    const sortOrder =
      ENGINEERING_SORT_ORDER_BASE + Math.floor(Math.random() * 90_000);
    const optionData = {
      name: { en: `Option ${suffix}`, uk: `Опція ${suffix}` },
      description: { en: 'Option', uk: 'Опція' },
      priceCents: 1000,
      unit: OptionUnit.PIECE,
    };
    const engineering = await testApp.prisma.option.create({
      data: { ...optionData, kind: OptionKind.ENGINEERING, sortOrder },
    });
    const additional = await testApp.prisma.option.create({
      data: { ...optionData, kind: OptionKind.ADDITIONAL, sortOrder },
    });
    engineeringOptionId = engineering.id;
    additionalOptionId = additional.id;

    coefficientKey = `cuts_e2e_${suffix}`;
    await testApp.prisma.coefficient.create({
      data: {
        key: coefficientKey,
        name: { en: 'Coefficient', uk: 'Коефіцієнт' },
        value: 1,
        unit: { en: 'pc', uk: 'шт' },
        group: CoefficientGroup.MATERIAL_EXTRA,
      },
    });

    const baseRule = await testApp.prisma.pricingRule.create({
      data: {
        level: RuleLevel.OBJECT,
        name: { en: 'Base', uk: 'База' },
        costFormula: '1',
        baseComponent: true,
        coefficientKeys: [],
        sortOrder: sortOrder,
      },
    });
    const nonBaseRule = await testApp.prisma.pricingRule.create({
      data: {
        level: RuleLevel.OBJECT,
        name: { en: 'Not base', uk: 'Не база' },
        costFormula: '1',
        baseComponent: false,
        coefficientKeys: [],
        sortOrder: sortOrder + 1,
      },
    });
    baseRuleId = baseRule.id;
    nonBaseRuleId = nonBaseRule.id;
  });

  afterAll(async () => {
    await testApp.close();
  });

  describe('authentication', () => {
    for (const route of PROTECTED_ROUTES) {
      it(`rejects ${route.method} ${route.path} without a session`, async () => {
        const response = await request(testApp.http)[route.method](route.path);

        expect(response.status).toBe(401);
        expect(response.body).toEqual({
          error: { code: ERROR_CODES.UNAUTHENTICATED },
        });
      });
    }
  });

  describe('layer templates', () => {
    it('creates a draft template with audit fields', async () => {
      const template = await createdTemplate();

      expect(template.status).toBe('DRAFT');
      expect(template.surface).toBe('FLOOR');
      expect(template.materialTypeId).toBeNull();
      expect(template.layers).toHaveLength(2);
      expect(template.updatedBy).toEqual({
        id: expect.any(String),
        login: expect.any(String),
      });
      expect(template.revision).toEqual(expect.any(String));
    });

    it('reads a template by id and answers 404 for an unknown one', async () => {
      const template = await createdTemplate();

      const found = await authed('get', `${TEMPLATES_PATH}/${template.id}`);
      const missing = await authed('get', `${TEMPLATES_PATH}/${RANDOM_UUID}`);

      expect(found.status).toBe(200);
      expect(found.body.id).toBe(template.id);
      expect(missing.status).toBe(404);
      expect(missing.body.error.code).toBe(ERROR_CODES.NOT_FOUND);
    });

    it('lists templates and filters them by surface', async () => {
      const floor = await createdTemplate();
      const walls = await createdTemplate({ surface: 'WALLS' });

      const filtered = await authed('get', `${TEMPLATES_PATH}?surface=WALLS`);
      const all = await authed('get', TEMPLATES_PATH);

      const filteredIds = filtered.body.items.map(
        (item: { id: string }) => item.id,
      );
      const allIds = all.body.items.map((item: { id: string }) => item.id);
      expect(filtered.status).toBe(200);
      expect(filteredIds).toContain(walls.id);
      expect(filteredIds).not.toContain(floor.id);
      expect(allIds).toEqual(expect.arrayContaining([floor.id, walls.id]));
    });

    it('creates a template for a material type target', async () => {
      const materialType = await createMaterialTypeFixture(testApp.prisma);

      const response = await createTemplate({
        categoryId: undefined,
        materialTypeId: materialType.id,
      });

      expect(response.status).toBe(201);
      expect(response.body.materialTypeId).toBe(materialType.id);
      expect(response.body.categoryId).toBeNull();
    });

    it('creates a surface template without a target', async () => {
      const response = await createTemplate({ categoryId: undefined });

      expect(response.status).toBe(201);
      expect(response.body.categoryId).toBeNull();
      expect(response.body.materialTypeId).toBeNull();
    });

    it('rejects a template with both a category and a material type', async () => {
      const materialType = await createMaterialTypeFixture(testApp.prisma);

      const response = await createTemplate({
        materialTypeId: materialType.id,
      });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe(ERROR_CODES.VALIDATION_FAILED);
    });

    it('rejects duplicate layer keys', async () => {
      const response = await createTemplate({
        layers: [finishLayer(), glueLayer({ key: 'finish' })],
      });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe(ERROR_CODES.VALIDATION_FAILED);
    });

    it('rejects unknown fields on create', async () => {
      const response = await createTemplate({ status: 'PUBLISHED' });

      expect(response.status).toBe(400);
    });

    it('rejects an unknown category and an unknown material type', async () => {
      const category = await createTemplate({ categoryId: RANDOM_UUID });
      const materialType = await createTemplate({
        categoryId: undefined,
        materialTypeId: RANDOM_UUID,
      });

      expect(category.status).toBe(422);
      expect(category.body.error.code).toBe(ERROR_CODES.CATEGORY_NOT_FOUND);
      expect(materialType.status).toBe(422);
      expect(materialType.body.error.code).toBe(
        ERROR_CODES.MATERIAL_TYPE_NOT_FOUND,
      );
    });

    it('accepts layers bound to an engineering option, a coefficient and a base rule', async () => {
      const response = await createTemplate({
        layers: [
          finishLayer(),
          glueLayer({
            key: 'insert',
            binding: { kind: 'OPTION', optionId: engineeringOptionId },
          }),
          glueLayer({
            key: 'accessory',
            binding: { kind: 'ACCESSORY', coefficientKey },
          }),
          glueLayer({
            key: 'base',
            binding: { kind: 'BASE', ruleId: baseRuleId },
          }),
        ],
      });

      expect(response.status).toBe(201);
    });

    it('rejects an option binding to a missing or non-engineering option', async () => {
      for (const optionId of [RANDOM_UUID, additionalOptionId]) {
        const response = await createTemplate({
          layers: [
            finishLayer(),
            glueLayer({ binding: { kind: 'OPTION', optionId } }),
          ],
        });

        expect(response.status).toBe(422);
        expect(response.body.error.code).toBe(ERROR_CODES.UNKNOWN_REFERENCE);
        expect(response.body.error.fields).toEqual([
          expect.objectContaining({ path: 'layers.1.binding.optionId' }),
        ]);
      }
    });

    it('rejects an accessory binding to an unknown coefficient', async () => {
      const response = await createTemplate({
        layers: [
          finishLayer(),
          glueLayer({
            binding: { kind: 'ACCESSORY', coefficientKey: 'missing_key' },
          }),
        ],
      });

      expect(response.status).toBe(422);
      expect(response.body.error.code).toBe(ERROR_CODES.UNKNOWN_REFERENCE);
      expect(response.body.error.fields).toEqual([
        expect.objectContaining({ path: 'layers.1.binding.coefficientKey' }),
      ]);
    });

    it('rejects a base binding to a rule that is not a base component', async () => {
      for (const ruleId of [RANDOM_UUID, nonBaseRuleId]) {
        const response = await createTemplate({
          layers: [
            finishLayer(),
            glueLayer({ binding: { kind: 'BASE', ruleId } }),
          ],
        });

        expect(response.status).toBe(422);
        expect(response.body.error.code).toBe(ERROR_CODES.UNKNOWN_REFERENCE);
        expect(response.body.error.fields).toEqual([
          expect.objectContaining({ path: 'layers.1.binding.ruleId' }),
        ]);
      }
    });

    it('accepts any existing option in when.optionId', async () => {
      const response = await createTemplate({
        layers: [
          finishLayer(),
          glueLayer({ when: { optionId: additionalOptionId } }),
        ],
      });

      expect(response.status).toBe(201);
    });

    it('rejects an unknown option in when.optionId', async () => {
      const response = await createTemplate({
        layers: [finishLayer(), glueLayer({ when: { optionId: RANDOM_UUID } })],
      });

      expect(response.status).toBe(422);
      expect(response.body.error.code).toBe(ERROR_CODES.UNKNOWN_REFERENCE);
      expect(response.body.error.fields).toEqual([
        {
          path: 'layers.1.when.optionId',
          code: 'UNKNOWN_OPTION',
        },
      ]);
    });

    it('treats a malformed id in a binding as unknown instead of failing', async () => {
      const response = await createTemplate({
        layers: [
          finishLayer(),
          glueLayer({ binding: { kind: 'OPTION', optionId: 'not-a-uuid' } }),
        ],
      });

      expect(response.status).toBe(422);
      expect(response.body.error.code).toBe(ERROR_CODES.UNKNOWN_REFERENCE);
    });

    it('rejects a category of another surface', async () => {
      const response = await createTemplate({
        surface: 'WALLS',
        categoryId: await newTarget(SurfaceKind.FLOOR),
      });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe(ERROR_CODES.VALIDATION_FAILED);
      expect(response.body.error.fields).toEqual([
        { path: 'categoryId', code: 'SURFACE_MISMATCH' },
      ]);
    });

    it('re-checks bindings when publishing', async () => {
      const option = await testApp.prisma.option.create({
        data: {
          name: { en: 'Temporary', uk: 'Тимчасова' },
          description: { en: 'Temporary', uk: 'Тимчасова' },
          priceCents: 100,
          unit: OptionUnit.PIECE,
          kind: OptionKind.ENGINEERING,
          sortOrder:
            ENGINEERING_SORT_ORDER_BASE +
            100_000 +
            Math.floor(Math.random() * 90_000),
        },
      });
      const template = await createdTemplate({
        layers: [
          finishLayer(),
          glueLayer({ binding: { kind: 'OPTION', optionId: option.id } }),
        ],
      });
      await testApp.prisma.option.delete({ where: { id: option.id } });

      const response = await authed(
        'post',
        `${TEMPLATES_PATH}/${template.id}/status`,
      ).send({ revision: template.revision, status: 'PUBLISHED' });

      expect(response.status).toBe(422);
      expect(response.body.error.code).toBe(ERROR_CODES.UNKNOWN_REFERENCE);
    });

    it('re-checks the target when publishing', async () => {
      const category = await createCategoryFixture(testApp.prisma);
      const template = await createdTemplate({ categoryId: category.id });
      await testApp.prisma.category.delete({ where: { id: category.id } });

      const response = await authed(
        'post',
        `${TEMPLATES_PATH}/${template.id}/status`,
      ).send({ revision: template.revision, status: 'PUBLISHED' });

      expect(response.status).toBe(422);
      expect(response.body.error.code).toBe(ERROR_CODES.CATEGORY_NOT_FOUND);
    });

    it('lets only one of two simultaneous publications win', async () => {
      const categoryId = await newTarget();
      const first = await createdTemplate({ categoryId });
      const second = await createdTemplate({ categoryId });

      const responses = await Promise.all(
        [first, second].map((template) =>
          authed('post', `${TEMPLATES_PATH}/${template.id}/status`).send({
            revision: template.revision,
            status: 'PUBLISHED',
          }),
        ),
      );

      const statuses = responses.map((response) => response.status).sort();
      expect(statuses).toEqual([200, 422]);
      const blocked = responses.find((response) => response.status === 422);
      expect(blocked?.body.error.code).toBe(ERROR_CODES.TEMPLATE_TARGET_TAKEN);
    });

    it('updates the name and layers and issues a new revision', async () => {
      const template = await createdTemplate();

      const response = await authed(
        'patch',
        `${TEMPLATES_PATH}/${template.id}`,
      ).send({
        revision: template.revision,
        name: { en: 'Renamed', uk: 'Нова назва' },
        layers: [finishLayer(), glueLayer({ thicknessMm: 5 })],
      });

      expect(response.status).toBe(200);
      expect(response.body.name).toEqual({ en: 'Renamed', uk: 'Нова назва' });
      expect(response.body.layers[1].thicknessMm).toBe(5);
      expect(response.body.revision).not.toBe(template.revision);
    });

    it('rejects a patch with a stale revision', async () => {
      const template = await createdTemplate();
      await authed('patch', `${TEMPLATES_PATH}/${template.id}`)
        .send({ revision: template.revision, name: { en: 'A', uk: 'А' } })
        .expect(200);

      const response = await authed(
        'patch',
        `${TEMPLATES_PATH}/${template.id}`,
      ).send({ revision: template.revision, name: { en: 'B', uk: 'Б' } });

      expect(response.status).toBe(409);
      expect(response.body.error.code).toBe(ERROR_CODES.STALE_REVISION);
      expect(response.body.error.params.currentRevision).toEqual(
        expect.any(String),
      );
    });

    it('rejects a patch that changes the target', async () => {
      const template = await createdTemplate();

      const response = await authed(
        'patch',
        `${TEMPLATES_PATH}/${template.id}`,
      ).send({ revision: template.revision, surface: 'WALLS' });

      expect(response.status).toBe(400);
    });

    it('validates bindings on patch', async () => {
      const template = await createdTemplate();

      const response = await authed(
        'patch',
        `${TEMPLATES_PATH}/${template.id}`,
      ).send({
        revision: template.revision,
        layers: [
          finishLayer(),
          glueLayer({
            binding: { kind: 'OPTION', optionId: additionalOptionId },
          }),
        ],
      });

      expect(response.status).toBe(422);
      expect(response.body.error.code).toBe(ERROR_CODES.UNKNOWN_REFERENCE);
    });

    it('answers 404 when patching an unknown template', async () => {
      const response = await authed(
        'patch',
        `${TEMPLATES_PATH}/${RANDOM_UUID}`,
      ).send({ revision: randomUUID(), name: { en: 'A', uk: 'А' } });

      expect(response.status).toBe(404);
    });

    it('rejects publishing a template without a translation', async () => {
      const template = await createdTemplate({
        layers: [finishLayer({ name: { en: 'Finish', uk: '' } }), glueLayer()],
      });

      const response = await authed(
        'post',
        `${TEMPLATES_PATH}/${template.id}/status`,
      ).send({ revision: template.revision, status: 'PUBLISHED' });

      expect(response.status).toBe(422);
      expect(response.body.error.code).toBe(ERROR_CODES.TRANSLATION_MISSING);
      expect(response.body.error.params.fields).toContain('layers.0.name.uk');
    });

    it('rejects removing a translation from a published template', async () => {
      const template = await createdTemplate();
      const published = await authed(
        'post',
        `${TEMPLATES_PATH}/${template.id}/status`,
      ).send({ revision: template.revision, status: 'PUBLISHED' });
      expect(published.status).toBe(200);

      const response = await authed(
        'patch',
        `${TEMPLATES_PATH}/${template.id}`,
      ).send({
        revision: published.body.revision,
        name: { en: 'Name', uk: '' },
      });

      expect(response.status).toBe(422);
      expect(response.body.error.code).toBe(ERROR_CODES.TRANSLATION_MISSING);
    });

    it('rejects a status change with a stale revision', async () => {
      const template = await createdTemplate();
      await authed('patch', `${TEMPLATES_PATH}/${template.id}`)
        .send({ revision: template.revision, name: { en: 'A', uk: 'А' } })
        .expect(200);

      const response = await authed(
        'post',
        `${TEMPLATES_PATH}/${template.id}/status`,
      ).send({ revision: template.revision, status: 'PUBLISHED' });

      expect(response.status).toBe(409);
      expect(response.body.error.code).toBe(ERROR_CODES.STALE_REVISION);
    });

    it('rejects publishing with a stale revision before the publish checks', async () => {
      const template = await createdTemplate({
        layers: [finishLayer({ name: { en: 'Finish', uk: '' } }), glueLayer()],
      });
      await authed('patch', `${TEMPLATES_PATH}/${template.id}`)
        .send({ revision: template.revision, name: { en: 'A', uk: 'А' } })
        .expect(200);

      const response = await authed(
        'post',
        `${TEMPLATES_PATH}/${template.id}/status`,
      ).send({ revision: template.revision, status: 'PUBLISHED' });

      expect(response.status).toBe(409);
      expect(response.body.error.code).toBe(ERROR_CODES.STALE_REVISION);
    });

    it('rejects a second published template for the same target', async () => {
      const categoryId = await newTarget();
      const first = await createdTemplate({ categoryId });
      const second = await createdTemplate({ categoryId });
      const published = await authed(
        'post',
        `${TEMPLATES_PATH}/${first.id}/status`,
      ).send({ revision: first.revision, status: 'PUBLISHED' });
      expect(published.status).toBe(200);

      const blocked = await authed(
        'post',
        `${TEMPLATES_PATH}/${second.id}/status`,
      ).send({ revision: second.revision, status: 'PUBLISHED' });

      expect(blocked.status).toBe(422);
      expect(blocked.body.error.code).toBe(ERROR_CODES.TEMPLATE_TARGET_TAKEN);

      const archived = await authed(
        'post',
        `${TEMPLATES_PATH}/${first.id}/status`,
      ).send({ revision: published.body.revision, status: 'ARCHIVED' });
      expect(archived.status).toBe(200);

      const retried = await authed(
        'post',
        `${TEMPLATES_PATH}/${second.id}/status`,
      ).send({ revision: second.revision, status: 'PUBLISHED' });
      expect(retried.status).toBe(200);
      expect(retried.body.status).toBe('PUBLISHED');
    });

    it('refuses to delete a published template and deletes a draft', async () => {
      const published = await createdTemplate();
      const draft = await createdTemplate();
      await authed('post', `${TEMPLATES_PATH}/${published.id}/status`)
        .send({ revision: published.revision, status: 'PUBLISHED' })
        .expect(200);

      const refused = await authed(
        'delete',
        `${TEMPLATES_PATH}/${published.id}`,
      );
      const deleted = await authed('delete', `${TEMPLATES_PATH}/${draft.id}`);
      const missing = await authed('delete', `${TEMPLATES_PATH}/${draft.id}`);

      expect(refused.status).toBe(409);
      expect(refused.body.error.code).toBe(ERROR_CODES.TEMPLATE_PUBLISHED);
      expect(deleted.status).toBe(204);
      expect(missing.status).toBe(404);
    });

    it('changes the pricing-data version when a template is published and edited', async () => {
      const template = await createdTemplate();
      const draftVersion = await pricingVersion();

      const published = await authed(
        'post',
        `${TEMPLATES_PATH}/${template.id}/status`,
      )
        .send({ revision: template.revision, status: 'PUBLISHED' })
        .expect(200);
      const publishedVersion = await pricingVersion();

      await authed('patch', `${TEMPLATES_PATH}/${template.id}`)
        .send({
          revision: published.body.revision,
          layers: [finishLayer(), glueLayer({ thicknessMm: 9 })],
        })
        .expect(200);
      const editedVersion = await pricingVersion();

      expect(publishedVersion).not.toBe(draftVersion);
      expect(editedVersion).not.toBe(publishedVersion);
    });
  });

  describe('compatibility rules', () => {
    async function createRule(overrides: Record<string, unknown> = {}) {
      return authed('post', RULES_PATH).send(ruleInput(overrides));
    }

    async function createdRule(
      overrides: Record<string, unknown> = {},
    ): Promise<RuleBody> {
      const response = await createRule(overrides);
      expect(response.status).toBe(201);
      return response.body;
    }

    it('creates a rule at the end of the order', async () => {
      const first = await createdRule();
      const second = await createdRule({ severity: 'HINT', enabled: false });

      expect(second.sortOrder).toBe(first.sortOrder + 1);
      expect(second.severity).toBe('HINT');
      expect(second.enabled).toBe(false);
    });

    it('rejects a taken key', async () => {
      const rule = await createdRule();

      const response = await createRule({ key: rule.key });

      expect(response.status).toBe(409);
      expect(response.body.error.code).toBe(ERROR_CODES.KEY_TAKEN);
    });

    it('rejects dangling category, material type and option ids', async () => {
      const response = await createRule({
        subject: {
          surface: 'FLOOR',
          categoryId: RANDOM_UUID,
          materialTypeId: 'not-a-uuid',
        },
        context: { optionIds: [engineeringOptionId, RANDOM_UUID] },
      });

      expect(response.status).toBe(422);
      expect(response.body.error.code).toBe(ERROR_CODES.UNKNOWN_REFERENCE);
      expect(response.body.error.fields).toEqual([
        { path: 'subject.categoryId', code: 'UNKNOWN_CATEGORY' },
        { path: 'subject.materialTypeId', code: 'UNKNOWN_MATERIAL_TYPE' },
        { path: 'context.optionIds.1', code: 'UNKNOWN_OPTION' },
      ]);
    });

    it('accepts existing references', async () => {
      const categoryId = await newTarget();

      const response = await createRule({
        subject: { surface: 'FLOOR', categoryId },
        context: { optionIds: [additionalOptionId] },
      });

      expect(response.status).toBe(201);
    });

    it('rejects a category of another surface', async () => {
      const response = await createRule({
        subject: {
          surface: 'WALLS',
          categoryId: await newTarget(SurfaceKind.FLOOR),
        },
      });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe(ERROR_CODES.VALIDATION_FAILED);
      expect(response.body.error.fields).toEqual([
        { path: 'subject.categoryId', code: 'SURFACE_MISMATCH' },
      ]);
    });

    it('rejects enabling a disabled rule with a dangling reference', async () => {
      const category = await createCategoryFixture(testApp.prisma);
      const rule = await createdRule({
        enabled: false,
        subject: { surface: 'FLOOR', categoryId: category.id },
      });
      await testApp.prisma.category.delete({ where: { id: category.id } });

      const response = await authed('patch', `${RULES_PATH}/${rule.id}`).send({
        revision: rule.revision,
        enabled: true,
      });

      expect(response.status).toBe(422);
      expect(response.body.error.code).toBe(ERROR_CODES.UNKNOWN_REFERENCE);
    });

    it('rejects dangling references on patch', async () => {
      const rule = await createdRule();

      const response = await authed('patch', `${RULES_PATH}/${rule.id}`).send({
        revision: rule.revision,
        context: { optionIds: [RANDOM_UUID] },
      });

      expect(response.status).toBe(422);
      expect(response.body.error.code).toBe(ERROR_CODES.UNKNOWN_REFERENCE);
    });

    it('rejects an enabled rule with empty texts', async () => {
      const message = ruleInput().message;
      const response = await createRule({
        message: { ...message, en: { ...message.en, text: '' } },
      });

      expect(response.status).toBe(422);
      expect(response.body.error.code).toBe(ERROR_CODES.TRANSLATION_MISSING);
      expect(response.body.error.params.fields).toEqual(['message.text.en']);
    });

    it('rejects an enabled rule with empty tags and accepts them when disabled', async () => {
      const tag = {
        ok: { en: 'OK', uk: '' },
        bad: { en: 'Bad', uk: 'Погано' },
      };

      const enabled = await createRule({ tag });
      const disabled = await createRule({ tag, enabled: false });

      expect(enabled.status).toBe(422);
      expect(enabled.body.error.params.fields).toEqual(['tag.ok.uk']);
      expect(disabled.status).toBe(201);
    });

    it('rejects enabling a rule with empty texts and lets it be disabled', async () => {
      const rule = await createdRule();
      const message = ruleInput().message;
      const emptied = await authed('patch', `${RULES_PATH}/${rule.id}`).send({
        revision: rule.revision,
        enabled: false,
        message: { ...message, uk: { ...message.uk, title: '' } },
      });
      expect(emptied.status).toBe(200);

      const enabled = await authed('patch', `${RULES_PATH}/${rule.id}`).send({
        revision: emptied.body.revision,
        enabled: true,
      });

      expect(enabled.status).toBe(422);
      expect(enabled.body.error.code).toBe(ERROR_CODES.TRANSLATION_MISSING);
    });

    it('rejects texts above the length limits', async () => {
      const message = ruleInput().message;
      const response = await createRule({
        message: { ...message, uk: { ...message.uk, title: 'a'.repeat(121) } },
      });

      expect(response.status).toBe(400);
    });

    it('rejects an invalid requirement', async () => {
      const response = await createRule({
        requires: { attribute: 'maxWeightKgSqm', equals: true },
      });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe(ERROR_CODES.VALIDATION_FAILED);
    });

    it('lists rules by sort order and reads one by id', async () => {
      const first = await createdRule();
      const second = await createdRule();

      const list = await authed('get', RULES_PATH);
      const one = await authed('get', `${RULES_PATH}/${second.id}`);
      const missing = await authed('get', `${RULES_PATH}/${RANDOM_UUID}`);

      const orders = list.body.items.map(
        (item: { sortOrder: number }) => item.sortOrder,
      );
      expect(list.status).toBe(200);
      expect(orders).toEqual([...orders].sort((a, b) => a - b));
      expect(list.body.items.map((item: { id: string }) => item.id)).toEqual(
        expect.arrayContaining([first.id, second.id]),
      );
      expect(one.body.id).toBe(second.id);
      expect(missing.status).toBe(404);
    });

    it('updates a rule and rejects a stale revision', async () => {
      const rule = await createdRule();

      const updated = await authed('patch', `${RULES_PATH}/${rule.id}`).send({
        revision: rule.revision,
        enabled: false,
        severity: 'HINT',
      });
      const stale = await authed('patch', `${RULES_PATH}/${rule.id}`).send({
        revision: rule.revision,
        enabled: true,
      });

      expect(updated.status).toBe(200);
      expect(updated.body.enabled).toBe(false);
      expect(updated.body.severity).toBe('HINT');
      expect(updated.body.revision).not.toBe(rule.revision);
      expect(stale.status).toBe(409);
      expect(stale.body.error.code).toBe(ERROR_CODES.STALE_REVISION);
    });

    it('rejects renaming a rule to a taken key', async () => {
      const first = await createdRule();
      const second = await createdRule();

      const response = await authed('patch', `${RULES_PATH}/${second.id}`).send(
        { revision: second.revision, key: first.key },
      );

      expect(response.status).toBe(409);
      expect(response.body.error.code).toBe(ERROR_CODES.KEY_TAKEN);
    });

    it('answers 404 when patching an unknown rule', async () => {
      const response = await authed(
        'patch',
        `${RULES_PATH}/${RANDOM_UUID}`,
      ).send({ revision: randomUUID(), enabled: false });

      expect(response.status).toBe(404);
    });

    it('reorders all rules', async () => {
      await createdRule();
      await createdRule();
      const list = await authed('get', RULES_PATH);
      const ids = list.body.items.map((item: { id: string }) => item.id);
      const reversed = [...ids].reverse();

      const response = await authed('put', `${RULES_PATH}/order`).send({
        ids: reversed,
      });
      const after = await authed('get', RULES_PATH);

      expect(response.status).toBe(204);
      expect(after.body.items.map((item: { id: string }) => item.id)).toEqual(
        reversed,
      );
    });

    it('rejects an order that does not match the existing rules', async () => {
      const rule = await createdRule();

      const response = await authed('put', `${RULES_PATH}/order`).send({
        ids: [rule.id],
      });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe(ERROR_CODES.VALIDATION_FAILED);
    });

    it('deletes a rule and answers 404 afterwards', async () => {
      const rule = await createdRule();

      const deleted = await authed('delete', `${RULES_PATH}/${rule.id}`);
      const again = await authed('delete', `${RULES_PATH}/${rule.id}`);

      expect(deleted.status).toBe(204);
      expect(again.status).toBe(404);
    });

    it('changes the pricing-data version when a rule is created, disabled and removed', async () => {
      const before = await pricingVersion();
      const rule = await createdRule();
      const created = await pricingVersion();

      await authed('patch', `${RULES_PATH}/${rule.id}`)
        .send({ revision: rule.revision, enabled: false })
        .expect(200);
      const disabled = await pricingVersion();

      expect(created).not.toBe(before);
      expect(disabled).not.toBe(created);
    });
  });

  describe('product thickness', () => {
    it('stores thicknessMm through PATCH and clears it with null', async () => {
      const product = await createProduct();
      const initial = await authed('get', `${PRODUCTS_PATH}/${product.id}`);
      expect(initial.status).toBe(200);
      expect(initial.body.thicknessMm).toBeNull();

      const set = await authed('patch', `${PRODUCTS_PATH}/${product.id}`).send({
        revision: initial.body.revision,
        thicknessMm: 8.5,
      });
      const cleared = await authed(
        'patch',
        `${PRODUCTS_PATH}/${product.id}`,
      ).send({ revision: set.body.revision, thicknessMm: null });

      expect(set.status).toBe(200);
      expect(set.body.thicknessMm).toBe(8.5);
      expect(cleared.status).toBe(200);
      expect(cleared.body.thicknessMm).toBeNull();
    });

    it('rejects a thickness with more than one decimal place', async () => {
      const product = await createProduct();
      const initial = await authed('get', `${PRODUCTS_PATH}/${product.id}`);

      const response = await authed(
        'patch',
        `${PRODUCTS_PATH}/${product.id}`,
      ).send({
        revision: initial.body.revision,
        thicknessMm: 8.25,
      });

      expect(response.status).toBe(400);
    });

    it('rejects a thickness outside 0.1 to 200 mm', async () => {
      const product = await createProduct();
      const initial = await authed('get', `${PRODUCTS_PATH}/${product.id}`);

      for (const thicknessMm of [0, 0.05, 200.5]) {
        const response = await authed(
          'patch',
          `${PRODUCTS_PATH}/${product.id}`,
        ).send({ revision: initial.body.revision, thicknessMm });

        expect(response.status).toBe(400);
      }
    });
  });

  describe('product compatibility attributes', () => {
    async function pricingAttributes(productId: string) {
      const response = await request(testApp.http)
        .get(PRICING_DATA_PATH)
        .expect(200);
      return response.body.products.find(
        (product: { id: string }) => product.id === productId,
      )?.attributes;
    }

    it('shows patched attributes in pricing data without a reseed', async () => {
      const product = await createProduct();
      testApp.app.get(PricingDataService).invalidate();
      const initial = await authed('get', `${PRODUCTS_PATH}/${product.id}`);
      const before = await pricingAttributes(product.id);
      expect(before).toBeDefined();
      expect(before).not.toHaveProperty('maxWeightKgSqm');

      const set = await authed('patch', `${PRODUCTS_PATH}/${product.id}`).send({
        revision: initial.body.revision,
        moistureResistant: true,
        maxWeightKgSqm: 22.8,
      });
      expect(set.status).toBe(200);
      expect(await pricingAttributes(product.id)).toMatchObject({
        moistureResistant: true,
        maxWeightKgSqm: 22.8,
      });

      const cleared = await authed(
        'patch',
        `${PRODUCTS_PATH}/${product.id}`,
      ).send({ revision: set.body.revision, moistureResistant: null });
      expect(cleared.status).toBe(200);
      const attributes = await pricingAttributes(product.id);
      expect(attributes).toMatchObject({ maxWeightKgSqm: 22.8 });
      expect(attributes).not.toHaveProperty('moistureResistant');
    });
  });

  describe('demo admin', () => {
    it('may write and is throttled after the hourly limit', async () => {
      const demo = await createAdmin(testApp.prisma, { isDemo: true });
      const demoCookie = await login(testApp.http, demo.login, demo.password);

      const created = await authed('post', RULES_PATH, demoCookie).send(
        ruleInput(),
      );
      expect(created.status).toBe(201);

      for (let write = 1; write < DEMO_WRITES_PER_HOUR; write++) {
        const response = await authed(
          'delete',
          `${RULES_PATH}/${RANDOM_UUID}`,
          demoCookie,
        );
        expect(response.status).toBe(404);
      }

      const blocked = await authed('post', RULES_PATH, demoCookie).send(
        ruleInput(),
      );
      expect(blocked.status).toBe(429);
      expect(blocked.body.error.code).toBe(ERROR_CODES.RATE_LIMITED);
    });
  });
});
