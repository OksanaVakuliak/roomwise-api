import { Inject, Injectable } from '@nestjs/common';
import {
  staleRevisionError,
  updateWithRevision,
} from '../../../common/concurrency/revision';
import { AppError } from '../../../common/http/app-error';
import { ERROR_CODES } from '../../../common/http/error-codes';
import { PrismaService } from '../../../common/prisma/prisma.service';
import type {
  ElementSettingsAdmin,
  PatchElementSettingsInput,
} from './dto/element-settings.schema';

const SETTINGS_ID = 1;

@Injectable()
export class ElementSettingsService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async get(): Promise<ElementSettingsAdmin> {
    const row = await this.prisma.elementSettings.findUnique({
      where: { id: SETTINGS_ID },
      include: { updatedBy: { select: { id: true, login: true } } },
    });

    if (!row) {
      throw new AppError(ERROR_CODES.NOT_FOUND);
    }

    return {
      wallThicknessMm: row.wallThicknessMm,
      revision: row.revision,
      updatedAt: row.updatedAt.toISOString(),
      updatedBy: row.updatedBy,
    };
  }

  async update(
    input: PatchElementSettingsInput,
    adminId: string,
  ): Promise<ElementSettingsAdmin> {
    const existing = await this.get();

    if (existing.revision !== input.revision) {
      throw staleRevisionError(existing.revision);
    }

    await updateWithRevision({
      id: String(SETTINGS_ID),
      expectedRevision: input.revision,
      updatedById: adminId,
      update: async ({ expectedRevision, mutation }) => {
        const result = await this.prisma.elementSettings.updateMany({
          where: { id: SETTINGS_ID, revision: expectedRevision },
          data: {
            wallThicknessMm: input.wallThicknessMm,
            revision: mutation.revision,
            updatedAt: mutation.updatedAt,
            updatedById: mutation.updatedById,
          },
        });

        return result.count;
      },
      readCurrentRevision: async () => {
        const row = await this.prisma.elementSettings.findUnique({
          where: { id: SETTINGS_ID },
          select: { revision: true },
        });

        return row?.revision ?? null;
      },
    });

    return this.get();
  }
}
