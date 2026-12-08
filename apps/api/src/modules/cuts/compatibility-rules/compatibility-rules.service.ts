import { Inject, Injectable } from '@nestjs/common';
import type { CompatibilityRule } from '@roomwise/calc-engine';
import {
  staleRevisionError,
  updateWithRevision,
} from '../../../common/concurrency/revision';
import { AppError, type ErrorField } from '../../../common/http/app-error';
import { ERROR_CODES } from '../../../common/http/error-codes';
import { assertTranslations } from '../../../common/i18n/translation-check';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { isPrismaError } from '../../../common/prisma/prisma-error';
import type { Prisma } from '../../../generated/prisma/client';
import { CatalogPricingReadService } from '../../catalog/pricing-read/catalog-pricing-read.service';
import { validUuids } from '../common/valid-uuids';
import type {
  CompatibilityRuleAdmin,
  CompatibilityRuleAdminListResponse,
} from './dto/compatibility-rule-admin.schema';
import type { CompatibilityRuleOrderInput } from './dto/compatibility-rule-params.schema';
import type { CreateCompatibilityRuleInput } from './dto/create-compatibility-rule.schema';
import type { PatchCompatibilityRuleInput } from './dto/patch-compatibility-rule.schema';

const COMPATIBILITY_RULE_ADMIN_INCLUDE = {
  updatedBy: { select: { id: true, login: true } },
} satisfies Prisma.CompatibilityRuleInclude;

type CompatibilityRuleRow = Prisma.CompatibilityRuleGetPayload<{
  include: typeof COMPATIBILITY_RULE_ADMIN_INCLUDE;
}>;

@Injectable()
export class CompatibilityRulesService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(CatalogPricingReadService)
    private readonly catalog: CatalogPricingReadService,
  ) {}

  async list(): Promise<CompatibilityRuleAdminListResponse> {
    const rows = await this.prisma.compatibilityRule.findMany({
      orderBy: [{ sortOrder: 'asc' }, { key: 'asc' }],
      include: COMPATIBILITY_RULE_ADMIN_INCLUDE,
    });

    return { items: rows.map((row) => this.toAdmin(row)) };
  }

  async get(id: string): Promise<CompatibilityRuleAdmin> {
    const row = await this.prisma.compatibilityRule.findUnique({
      where: { id },
      include: COMPATIBILITY_RULE_ADMIN_INCLUDE,
    });

    if (!row) {
      throw new AppError(ERROR_CODES.NOT_FOUND);
    }

    return this.toAdmin(row);
  }

  async create(
    input: CreateCompatibilityRuleInput,
    adminId: string,
  ): Promise<CompatibilityRuleAdmin> {
    await this.assertReferences(input.subject, input.context);

    if (input.enabled) {
      this.assertTranslated(input);
    }

    const aggregate = await this.prisma.compatibilityRule.aggregate({
      _max: { sortOrder: true },
    });

    try {
      const created = await this.prisma.compatibilityRule.create({
        data: {
          key: input.key,
          severity: input.severity,
          subject: input.subject as Prisma.InputJsonValue,
          context: input.context as Prisma.InputJsonValue,
          requires: input.requires as Prisma.InputJsonValue,
          message: input.message as Prisma.InputJsonValue,
          tag: input.tag as Prisma.InputJsonValue,
          enabled: input.enabled,
          sortOrder: (aggregate._max.sortOrder ?? -1) + 1,
          updatedById: adminId,
        },
        include: COMPATIBILITY_RULE_ADMIN_INCLUDE,
      });

      return this.toAdmin(created);
    } catch (error) {
      throw this.mapKeyConflict(error);
    }
  }

  async update(
    id: string,
    input: PatchCompatibilityRuleInput,
    adminId: string,
  ): Promise<CompatibilityRuleAdmin> {
    const existing = await this.get(id);

    if (existing.revision !== input.revision) {
      throw staleRevisionError(existing.revision);
    }

    if (
      input.subject !== undefined ||
      input.context !== undefined ||
      (input.enabled === true && !existing.enabled)
    ) {
      await this.assertReferences(
        input.subject ?? existing.subject,
        input.context ?? existing.context,
      );
    }

    if (input.enabled ?? existing.enabled) {
      this.assertTranslated({
        message: input.message ?? existing.message,
        tag: input.tag ?? existing.tag,
      });
    }

    try {
      await updateWithRevision({
        id,
        expectedRevision: input.revision,
        updatedById: adminId,
        update: async ({ id: ruleId, expectedRevision, mutation }) => {
          const result = await this.prisma.compatibilityRule.updateMany({
            where: { id: ruleId, revision: expectedRevision },
            data: {
              ...this.toData(input),
              ...(input.key !== undefined ? { key: input.key } : {}),
              ...(input.severity !== undefined
                ? { severity: input.severity }
                : {}),
              ...(input.enabled !== undefined
                ? { enabled: input.enabled }
                : {}),
              revision: mutation.revision,
              updatedAt: mutation.updatedAt,
              updatedById: mutation.updatedById,
            },
          });

          return result.count;
        },
        readCurrentRevision: (ruleId) => this.readRevision(ruleId),
      });
    } catch (error) {
      throw this.mapKeyConflict(error);
    }

    return this.get(id);
  }

  async reorder(
    input: CompatibilityRuleOrderInput,
    adminId: string,
  ): Promise<void> {
    const existing = await this.prisma.compatibilityRule.findMany({
      select: { id: true },
    });
    const existingIds = new Set(existing.map((rule) => rule.id));
    const providedIds = new Set(input.ids);

    const isMismatched =
      providedIds.size !== input.ids.length ||
      providedIds.size !== existingIds.size ||
      input.ids.some((id) => !existingIds.has(id));

    if (isMismatched) {
      throw new AppError(ERROR_CODES.VALIDATION_FAILED, {
        params: { ids: input.ids },
      });
    }

    const updatedAt = new Date();

    try {
      await this.prisma.$transaction(
        input.ids.map((id, index) =>
          this.prisma.compatibilityRule.update({
            where: { id },
            data: { sortOrder: index, updatedAt, updatedById: adminId },
          }),
        ),
      );
    } catch (error) {
      if (isPrismaError(error, 'P2025')) {
        throw new AppError(ERROR_CODES.VALIDATION_FAILED, {
          params: { ids: input.ids },
        });
      }

      if (isPrismaError(error, 'P2034')) {
        throw new AppError(ERROR_CODES.CONFLICT);
      }

      throw error;
    }
  }

  async remove(id: string): Promise<void> {
    const result = await this.prisma.compatibilityRule.deleteMany({
      where: { id },
    });

    if (result.count === 0) {
      throw new AppError(ERROR_CODES.NOT_FOUND);
    }
  }

  private assertTranslated(rule: {
    message: CompatibilityRule['message'];
    tag: CompatibilityRule['tag'];
  }): void {
    const { uk, en } = rule.message;

    assertTranslations({
      'message.title': { uk: uk.title, en: en.title },
      'message.text': { uk: uk.text, en: en.text },
      'message.suggestion': { uk: uk.suggestion, en: en.suggestion },
      'tag.ok': rule.tag.ok,
      'tag.bad': rule.tag.bad,
    });
  }

  private async assertReferences(
    subject: CompatibilityRule['subject'],
    context: CompatibilityRule['context'],
  ): Promise<void> {
    const optionIds = context.optionIds ?? [];
    const [categories, materialTypes, options] = await Promise.all([
      this.catalog.categorySurfaces(validUuids([subject.categoryId ?? ''])),
      this.catalog.existingMaterialTypeIds(
        validUuids([subject.materialTypeId ?? '']),
      ),
      this.catalog.existingOptionIds(validUuids(optionIds)),
    ]);
    const fields: ErrorField[] = [];

    if (subject.categoryId !== undefined) {
      const categorySurface = categories.get(subject.categoryId);

      if (categorySurface === undefined) {
        fields.push({ path: 'subject.categoryId', code: 'UNKNOWN_CATEGORY' });
      } else if (categorySurface !== subject.surface) {
        throw new AppError(ERROR_CODES.VALIDATION_FAILED, {
          fields: [{ path: 'subject.categoryId', code: 'SURFACE_MISMATCH' }],
        });
      }
    }

    if (
      subject.materialTypeId !== undefined &&
      !materialTypes.has(subject.materialTypeId)
    ) {
      fields.push({
        path: 'subject.materialTypeId',
        code: 'UNKNOWN_MATERIAL_TYPE',
      });
    }

    optionIds.forEach((optionId, index) => {
      if (!options.has(optionId)) {
        fields.push({
          path: `context.optionIds.${index}`,
          code: 'UNKNOWN_OPTION',
        });
      }
    });

    if (fields.length > 0) {
      throw new AppError(ERROR_CODES.UNKNOWN_REFERENCE, { fields });
    }
  }

  private toData(input: PatchCompatibilityRuleInput) {
    return {
      ...(input.subject !== undefined
        ? { subject: input.subject as Prisma.InputJsonValue }
        : {}),
      ...(input.context !== undefined
        ? { context: input.context as Prisma.InputJsonValue }
        : {}),
      ...(input.requires !== undefined
        ? { requires: input.requires as Prisma.InputJsonValue }
        : {}),
      ...(input.message !== undefined
        ? { message: input.message as Prisma.InputJsonValue }
        : {}),
      ...(input.tag !== undefined
        ? { tag: input.tag as Prisma.InputJsonValue }
        : {}),
    };
  }

  private mapKeyConflict(error: unknown): unknown {
    return isPrismaError(error, 'P2002')
      ? new AppError(ERROR_CODES.KEY_TAKEN)
      : error;
  }

  private async readRevision(id: string): Promise<string | null> {
    const row = await this.prisma.compatibilityRule.findUnique({
      where: { id },
      select: { revision: true },
    });

    return row?.revision ?? null;
  }

  private toAdmin(row: CompatibilityRuleRow): CompatibilityRuleAdmin {
    return {
      id: row.id,
      key: row.key,
      severity: row.severity,
      subject: row.subject as CompatibilityRule['subject'],
      context: row.context as CompatibilityRule['context'],
      requires: row.requires as CompatibilityRule['requires'],
      message: row.message as CompatibilityRule['message'],
      tag: row.tag as CompatibilityRule['tag'],
      enabled: row.enabled,
      sortOrder: row.sortOrder,
      revision: row.revision,
      updatedAt: row.updatedAt.toISOString(),
      updatedBy: row.updatedBy,
    };
  }
}
