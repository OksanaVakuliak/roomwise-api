import { Inject, Injectable } from '@nestjs/common';
import { OpeningKindSchema } from '@roomwise/calc-engine';
import {
  staleRevisionError,
  updateWithRevision,
} from '../../../common/concurrency/revision';
import { AppError, type ErrorField } from '../../../common/http/app-error';
import { ERROR_CODES } from '../../../common/http/error-codes';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { isPrismaError } from '../../../common/prisma/prisma-error';
import type { Prisma } from '../../../generated/prisma/client';
import { CatalogPricingReadService } from '../../catalog/pricing-read/catalog-pricing-read.service';
import type {
  DefaultSetAdmin,
  DefaultSetAdminListResponse,
} from './dto/default-set-admin.schema';
import type { ReplaceDefaultSetInput } from './dto/replace-default-set.schema';

type RoomTypeName = Awaited<
  ReturnType<CatalogPricingReadService['roomTypeNames']>
>[number];

@Injectable()
export class DefaultSetsService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(CatalogPricingReadService)
    private readonly catalog: CatalogPricingReadService,
  ) {}

  async list(): Promise<DefaultSetAdminListResponse> {
    const [roomTypes, rows] = await Promise.all([
      this.catalog.roomTypeNames(),
      this.prisma.elementDefaultSet.findMany(),
    ]);
    const rowsByRoomType = new Map(rows.map((row) => [row.roomTypeId, row]));

    return {
      items: roomTypes.map((roomType) =>
        this.toAdmin(roomType, rowsByRoomType.get(roomType.id)),
      ),
    };
  }

  async replace(
    roomTypeId: string,
    input: ReplaceDefaultSetInput,
    adminId: string,
  ): Promise<DefaultSetAdmin> {
    const roomTypes = await this.catalog.roomTypeNames();
    const roomType = roomTypes.find((candidate) => candidate.id === roomTypeId);

    if (!roomType) {
      throw new AppError(ERROR_CODES.NOT_FOUND);
    }

    await this.assertItems(input.items);

    if (input.revision === null) {
      await this.createRow(roomTypeId, input, adminId);
    } else {
      await this.updateRow(roomTypeId, input.revision, input, adminId);
    }

    const row = await this.prisma.elementDefaultSet.findUnique({
      where: { roomTypeId },
    });

    return this.toAdmin(roomType, row ?? undefined);
  }

  private async createRow(
    roomTypeId: string,
    input: ReplaceDefaultSetInput,
    adminId: string,
  ): Promise<void> {
    try {
      await this.prisma.elementDefaultSet.create({
        data: {
          roomTypeId,
          items: input.items as Prisma.InputJsonValue,
          updatedById: adminId,
        },
      });
    } catch (error) {
      if (isPrismaError(error, 'P2002')) {
        throw staleRevisionError(await this.currentRevision(roomTypeId));
      }

      throw error;
    }
  }

  private async updateRow(
    roomTypeId: string,
    revision: string,
    input: ReplaceDefaultSetInput,
    adminId: string,
  ): Promise<void> {
    await updateWithRevision({
      id: roomTypeId,
      expectedRevision: revision,
      updatedById: adminId,
      update: async ({ id, expectedRevision, mutation }) => {
        const result = await this.prisma.elementDefaultSet.updateMany({
          where: { roomTypeId: id, revision: expectedRevision },
          data: {
            items: input.items as Prisma.InputJsonValue,
            revision: mutation.revision,
            updatedAt: mutation.updatedAt,
            updatedById: mutation.updatedById,
          },
        });

        return result.count;
      },
      readCurrentRevision: async (id) => {
        const row = await this.prisma.elementDefaultSet.findUnique({
          where: { roomTypeId: id },
          select: { revision: true },
        });

        return row?.revision ?? null;
      },
    });
  }

  private async currentRevision(roomTypeId: string): Promise<string> {
    const row = await this.prisma.elementDefaultSet.findUnique({
      where: { roomTypeId },
      select: { revision: true },
    });

    if (!row) {
      throw new AppError(ERROR_CODES.CONFLICT);
    }

    return row.revision;
  }

  private async assertItems(
    items: ReplaceDefaultSetInput['items'],
  ): Promise<void> {
    const types = await this.prisma.elementType.findMany({
      where: { id: { in: items.map((item) => item.elementTypeId) } },
      select: { id: true, kind: true },
    });
    const kinds = new Map(types.map((type) => [type.id, type.kind]));
    const fields: ErrorField[] = [];

    items.forEach((item, index) => {
      const kind = kinds.get(item.elementTypeId);

      if (kind === undefined) {
        fields.push({
          path: `items.${index}.elementTypeId`,
          code: 'UNKNOWN_ELEMENT_TYPE',
        });
      } else if (
        !OpeningKindSchema.safeParse(kind).success &&
        item.quantity !== 1
      ) {
        fields.push({
          path: `items.${index}.quantity`,
          code: 'TOO_BIG',
          params: { max: 1 },
        });
      }
    });

    if (fields.length > 0) {
      throw new AppError(ERROR_CODES.VALIDATION_FAILED, { fields });
    }
  }

  private toAdmin(
    roomType: RoomTypeName,
    row: { items: unknown; revision: string } | undefined,
  ): DefaultSetAdmin {
    return {
      roomTypeId: roomType.id,
      roomTypeCode: roomType.code,
      roomTypeName: roomType.name,
      items: (row?.items ?? []) as DefaultSetAdmin['items'],
      revision: row?.revision ?? null,
    };
  }
}
