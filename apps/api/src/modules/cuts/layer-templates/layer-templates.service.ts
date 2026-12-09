import { Inject, Injectable } from '@nestjs/common';
import type { CutSurface, TemplateLayer } from '@roomwise/calc-engine';
import {
  staleRevisionError,
  updateWithRevision,
} from '../../../common/concurrency/revision';
import { AppError, type ErrorField } from '../../../common/http/app-error';
import { ERROR_CODES } from '../../../common/http/error-codes';
import type { LocalizedText } from '../../../common/i18n/localized-text.schema';
import { toLocalizedText } from '../../../common/i18n/to-localized-text';
import { assertTranslations } from '../../../common/i18n/translation-check';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { isPrismaError } from '../../../common/prisma/prisma-error';
import type { Prisma } from '../../../generated/prisma/client';
import { PublicationStatus } from '../../../generated/prisma/enums';
import { CatalogPricingReadService } from '../../catalog/pricing-read/catalog-pricing-read.service';
import { PricingBindingReadService } from '../../pricing/binding-read/pricing-binding-read.service';
import { validUuids } from '../common/valid-uuids';
import type { CreateLayerTemplateInput } from './dto/create-layer-template.schema';
import type {
  LayerTemplateAdmin,
  LayerTemplateAdminListResponse,
} from './dto/layer-template-admin.schema';
import type { ListLayerTemplatesQuery } from './dto/layer-template-query.schema';
import type { UpdateLayerTemplateStatusInput } from './dto/layer-template-status.schema';
import type { PatchLayerTemplateInput } from './dto/patch-layer-template.schema';

const LAYER_TEMPLATE_ADMIN_INCLUDE = {
  updatedBy: { select: { id: true, login: true } },
} satisfies Prisma.LayerTemplateInclude;

type LayerTemplateRow = Prisma.LayerTemplateGetPayload<{
  include: typeof LAYER_TEMPLATE_ADMIN_INCLUDE;
}>;

@Injectable()
export class LayerTemplatesService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(CatalogPricingReadService)
    private readonly catalog: CatalogPricingReadService,
    @Inject(PricingBindingReadService)
    private readonly pricing: PricingBindingReadService,
  ) {}

  async list(
    query: ListLayerTemplatesQuery,
  ): Promise<LayerTemplateAdminListResponse> {
    const rows = await this.prisma.layerTemplate.findMany({
      where: query.surface ? { surface: query.surface } : {},
      orderBy: [{ surface: 'asc' }, { updatedAt: 'desc' }, { id: 'asc' }],
      include: LAYER_TEMPLATE_ADMIN_INCLUDE,
    });

    return { items: rows.map((row) => this.toAdmin(row)) };
  }

  async get(id: string): Promise<LayerTemplateAdmin> {
    const row = await this.prisma.layerTemplate.findUnique({
      where: { id },
      include: LAYER_TEMPLATE_ADMIN_INCLUDE,
    });

    if (!row) {
      throw new AppError(ERROR_CODES.NOT_FOUND);
    }

    return this.toAdmin(row);
  }

  async create(
    input: CreateLayerTemplateInput,
    adminId: string,
  ): Promise<LayerTemplateAdmin> {
    await this.assertTargetExists(
      input.surface,
      input.categoryId,
      input.materialTypeId,
    );
    await this.assertBindings(input.layers);

    const created = await this.prisma.layerTemplate.create({
      data: {
        surface: input.surface,
        categoryId: input.categoryId ?? null,
        materialTypeId: input.materialTypeId ?? null,
        name: input.name,
        layers: input.layers as Prisma.InputJsonValue,
        status: PublicationStatus.DRAFT,
        updatedById: adminId,
      },
      include: LAYER_TEMPLATE_ADMIN_INCLUDE,
    });

    return this.toAdmin(created);
  }

  async update(
    id: string,
    input: PatchLayerTemplateInput,
    adminId: string,
  ): Promise<LayerTemplateAdmin> {
    const existing = await this.get(id);

    if (existing.revision !== input.revision) {
      throw staleRevisionError(existing.revision);
    }

    if (input.layers !== undefined) {
      await this.assertBindings(input.layers);
    }

    if (existing.status === PublicationStatus.PUBLISHED) {
      this.assertPublishable(
        input.name ?? existing.name,
        input.layers ?? existing.layers,
      );
    }

    await updateWithRevision({
      id,
      expectedRevision: input.revision,
      updatedById: adminId,
      update: async ({ id: templateId, expectedRevision, mutation }) => {
        const result = await this.prisma.layerTemplate.updateMany({
          where: { id: templateId, revision: expectedRevision },
          data: {
            ...(input.name !== undefined ? { name: input.name } : {}),
            ...(input.layers !== undefined
              ? { layers: input.layers as Prisma.InputJsonValue }
              : {}),
            revision: mutation.revision,
            updatedAt: mutation.updatedAt,
            updatedById: mutation.updatedById,
          },
        });

        return result.count;
      },
      readCurrentRevision: (templateId) => this.readRevision(templateId),
    });

    return this.get(id);
  }

  async updateStatus(
    id: string,
    input: UpdateLayerTemplateStatusInput,
    adminId: string,
  ): Promise<LayerTemplateAdmin> {
    if (input.status === PublicationStatus.PUBLISHED) {
      const template = await this.get(id);

      if (template.revision !== input.revision) {
        throw staleRevisionError(template.revision);
      }

      this.assertPublishable(template.name, template.layers);
      await this.assertTargetExists(
        template.surface,
        template.categoryId ?? undefined,
        template.materialTypeId ?? undefined,
      );
      await this.assertBindings(template.layers);
      await this.assertTargetFree(template);
    }

    try {
      await updateWithRevision({
        id,
        expectedRevision: input.revision,
        updatedById: adminId,
        update: async ({ id: templateId, expectedRevision, mutation }) => {
          const result = await this.prisma.layerTemplate.updateMany({
            where: { id: templateId, revision: expectedRevision },
            data: {
              status: input.status,
              revision: mutation.revision,
              updatedAt: mutation.updatedAt,
              updatedById: mutation.updatedById,
            },
          });

          return result.count;
        },
        readCurrentRevision: (templateId) => this.readRevision(templateId),
      });
    } catch (error) {
      throw isPrismaError(error, 'P2002')
        ? new AppError(ERROR_CODES.TEMPLATE_TARGET_TAKEN)
        : error;
    }

    return this.get(id);
  }

  async remove(id: string): Promise<void> {
    const result = await this.prisma.layerTemplate.deleteMany({
      where: { id, status: { not: PublicationStatus.PUBLISHED } },
    });

    if (result.count > 0) {
      return;
    }

    const template = await this.prisma.layerTemplate.findUnique({
      where: { id },
      select: { id: true },
    });

    throw new AppError(
      template ? ERROR_CODES.TEMPLATE_PUBLISHED : ERROR_CODES.NOT_FOUND,
    );
  }

  private assertPublishable(
    name: LocalizedText,
    layers: TemplateLayer[],
  ): void {
    assertTranslations({
      name,
      ...Object.fromEntries(
        layers.map((layer, index) => [`layers.${index}.name`, layer.name]),
      ),
    });
  }

  private async assertTargetFree(template: LayerTemplateAdmin): Promise<void> {
    const taken = await this.prisma.layerTemplate.findFirst({
      where: {
        id: { not: template.id },
        status: PublicationStatus.PUBLISHED,
        surface: template.surface as CutSurface,
        categoryId: template.categoryId,
        materialTypeId: template.materialTypeId,
      },
      select: { id: true },
    });

    if (taken) {
      throw new AppError(ERROR_CODES.TEMPLATE_TARGET_TAKEN, {
        params: { templateId: taken.id },
      });
    }
  }

  private async assertTargetExists(
    surface: CutSurface,
    categoryId: string | undefined,
    materialTypeId: string | undefined,
  ): Promise<void> {
    if (categoryId !== undefined) {
      const found = await this.catalog.categorySurfaces(
        validUuids([categoryId]),
      );
      const categorySurface = found.get(categoryId);

      if (categorySurface === undefined) {
        throw new AppError(ERROR_CODES.CATEGORY_NOT_FOUND);
      }

      if (categorySurface !== surface) {
        throw new AppError(ERROR_CODES.VALIDATION_FAILED, {
          fields: [{ path: 'categoryId', code: 'SURFACE_MISMATCH' }],
        });
      }
    }

    if (materialTypeId !== undefined) {
      const found = await this.catalog.existingMaterialTypeIds(
        validUuids([materialTypeId]),
      );

      if (!found.has(materialTypeId)) {
        throw new AppError(ERROR_CODES.MATERIAL_TYPE_NOT_FOUND);
      }
    }
  }

  private async assertBindings(layers: TemplateLayer[]): Promise<void> {
    const optionIds: string[] = [];
    const whenOptionIds: string[] = [];
    const coefficientKeys: string[] = [];
    const ruleIds: string[] = [];

    for (const { binding, when } of layers) {
      if (binding.kind === 'OPTION') {
        optionIds.push(binding.optionId);
      } else if (binding.kind === 'ACCESSORY') {
        coefficientKeys.push(binding.coefficientKey);
      } else if (binding.kind === 'BASE') {
        ruleIds.push(binding.ruleId);
      } else if (binding.kind === 'PREP' && binding.ruleId !== undefined) {
        ruleIds.push(binding.ruleId);
      }

      if (when?.optionId !== undefined) {
        whenOptionIds.push(when.optionId);
      }
    }

    const [options, whenOptions, keys, rules] = await Promise.all([
      this.catalog.existingEngineeringOptionIds(validUuids(optionIds)),
      this.catalog.existingOptionIds(validUuids(whenOptionIds)),
      this.pricing.existingCoefficientKeys(coefficientKeys),
      this.pricing.baseComponentRuleIds(validUuids(ruleIds)),
    ]);
    const fields: ErrorField[] = [];

    layers.forEach(({ binding, when }, index) => {
      const path = `layers.${index}.binding`;

      if (when?.optionId !== undefined && !whenOptions.has(when.optionId)) {
        fields.push({
          path: `layers.${index}.when.optionId`,
          code: 'UNKNOWN_OPTION',
        });
      }

      if (binding.kind === 'OPTION' && !options.has(binding.optionId)) {
        fields.push({ path: `${path}.optionId`, code: 'UNKNOWN_OPTION' });
      } else if (
        binding.kind === 'ACCESSORY' &&
        !keys.has(binding.coefficientKey)
      ) {
        fields.push({
          path: `${path}.coefficientKey`,
          code: 'UNKNOWN_COEFFICIENT',
        });
      } else if (
        (binding.kind === 'BASE' || binding.kind === 'PREP') &&
        binding.ruleId !== undefined &&
        !rules.has(binding.ruleId)
      ) {
        fields.push({ path: `${path}.ruleId`, code: 'UNKNOWN_BASE_RULE' });
      }
    });

    if (fields.length > 0) {
      throw new AppError(ERROR_CODES.UNKNOWN_REFERENCE, { fields });
    }
  }

  private async readRevision(id: string): Promise<string | null> {
    const row = await this.prisma.layerTemplate.findUnique({
      where: { id },
      select: { revision: true },
    });

    return row?.revision ?? null;
  }

  private toAdmin(row: LayerTemplateRow): LayerTemplateAdmin {
    return {
      id: row.id,
      surface: row.surface as CutSurface,
      categoryId: row.categoryId,
      materialTypeId: row.materialTypeId,
      name: toLocalizedText(row.name),
      layers: row.layers as TemplateLayer[],
      status: row.status,
      revision: row.revision,
      updatedAt: row.updatedAt.toISOString(),
      updatedBy: row.updatedBy,
    };
  }
}
