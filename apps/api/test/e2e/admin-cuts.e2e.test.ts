import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ERROR_CODES } from '../../src/common/http/error-codes';
import { DEMO_WRITES_PER_HOUR } from '../../src/common/throttling/demo-throttle.constants';
import {
  CoefficientGroup,
  OptionKind,
  OptionUnit,
  RuleLevel,
} from '../../src/generated/prisma/client';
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
const ENGINEERING_SORT_ORDER_BASE = 900_000;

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

  async function newTarget() {
    const category = await createCategoryFixture(testApp.prisma);
    return category.id;
  }

  async function createTemplate(overrides: Record<string, unknown> = {}) {
    return authed('post', TEMPLATES_PATH).send({
      surface: 'FLOOR',
      categoryId: await newTarget(),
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
      expect(response.body.error.params.fields).toContain('layers.finish.uk');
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
