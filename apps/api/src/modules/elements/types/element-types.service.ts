import { Inject, Injectable } from '@nestjs/common';
import {
  type ElementType,
  ElementTypeSchema,
  OpeningKindSchema,
} from '@roomwise/calc-engine';
import { ZodValidationException } from 'nestjs-zod';
import {
  staleRevisionError,
  updateWithRevision,
} from '../../../common/concurrency/revision';
import { AppError } from '../../../common/http/app-error';
import { ERROR_CODES } from '../../../common/http/error-codes';
import { PrismaService } from '../../../common/prisma/prisma.service';
import type { Prisma } from '../../../generated/prisma/client';
import type {
  ElementTypeAdmin,
  ElementTypeAdminListResponse,
} from './dto/element-type-admin.schema';
import type { PatchElementTypeInput } from './dto/patch-element-type.schema';

const ELEMENT_TYPE_ADMIN_INCLUDE = {
  updatedBy: { select: { id: true, login: true } },
} satisfies Prisma.ElementTypeInclude;

type ElementTypeRow = Prisma.ElementTypeGetPayload<{
  include: typeof ELEMENT_TYPE_ADMIN_INCLUDE;
}>;

@Injectable()
export class ElementTypesService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async list(): Promise<ElementTypeAdminListResponse> {
    const rows = await this.prisma.elementType.findMany({
      orderBy: [{ sortOrder: 'asc' }, { kind: 'asc' }],
      include: ELEMENT_TYPE_ADMIN_INCLUDE,
    });

    return { items: rows.map((row) => this.toAdmin(row)) };
  }

  async get(id: string): Promise<ElementTypeAdmin> {
    const row = await this.prisma.elementType.findUnique({
      where: { id },
      include: ELEMENT_TYPE_ADMIN_INCLUDE,
    });

    if (!row) {
      throw new AppError(ERROR_CODES.NOT_FOUND);
    }

    return this.toAdmin(row);
  }

  async update(
    id: string,
    input: PatchElementTypeInput,
    adminId: string,
  ): Promise<ElementTypeAdmin> {
    const existing = await this.get(id);

    if (existing.revision !== input.revision) {
      throw staleRevisionError(existing.revision);
    }

    const merged = this.validateMerged(existing, input);

    await updateWithRevision({
      id,
      expectedRevision: input.revision,
      updatedById: adminId,
      update: async ({ id: typeId, expectedRevision, mutation }) => {
        const result = await this.prisma.elementType.updateMany({
          where: { id: typeId, revision: expectedRevision },
          data: {
            name: merged.name,
            widthMm: merged.widthMm,
            heightMm: merged.heightMm,
            depthMm: merged.depthMm,
            bottomMm: merged.bottomMm,
            constraints: merged.constraints ?? undefined,
            ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
            revision: mutation.revision,
            updatedAt: mutation.updatedAt,
            updatedById: mutation.updatedById,
          },
        });

        return result.count;
      },
      readCurrentRevision: (typeId) => this.readRevision(typeId),
    });

    return this.get(id);
  }

  private validateMerged(
    existing: ElementTypeAdmin,
    input: PatchElementTypeInput,
  ): ElementType {
    const parsed = ElementTypeSchema.safeParse({
      id: existing.id,
      kind: existing.kind,
      name: input.name ?? existing.name,
      widthMm: input.widthMm ?? existing.widthMm,
      heightMm: input.heightMm ?? existing.heightMm,
      depthMm: input.depthMm ?? existing.depthMm,
      bottomMm: input.bottomMm ?? existing.bottomMm,
      constraints: input.constraints ?? existing.constraints,
    });

    if (!parsed.success) {
      throw new ZodValidationException(parsed.error);
    }

    if (
      input.constraints !== undefined &&
      !OpeningKindSchema.safeParse(existing.kind).success
    ) {
      throw new AppError(ERROR_CODES.VALIDATION_FAILED, {
        fields: [{ path: 'constraints', code: 'NOT_ALLOWED' }],
      });
    }

    return parsed.data;
  }

  private async readRevision(id: string): Promise<string | null> {
    const row = await this.prisma.elementType.findUnique({
      where: { id },
      select: { revision: true },
    });

    return row?.revision ?? null;
  }

  private toAdmin(row: ElementTypeRow): ElementTypeAdmin {
    return {
      id: row.id,
      kind: row.kind,
      name: row.name as ElementTypeAdmin['name'],
      enabled: row.enabled,
      widthMm: row.widthMm as ElementTypeAdmin['widthMm'],
      heightMm: row.heightMm as ElementTypeAdmin['heightMm'],
      depthMm: row.depthMm,
      bottomMm: row.bottomMm,
      constraints: row.constraints as ElementTypeAdmin['constraints'],
      sortOrder: row.sortOrder,
      revision: row.revision,
      updatedAt: row.updatedAt.toISOString(),
      updatedBy: row.updatedBy,
    };
  }
}
