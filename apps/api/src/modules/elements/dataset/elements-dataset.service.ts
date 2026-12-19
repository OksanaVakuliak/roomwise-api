import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client';
import type { ElementsDataset } from './elements-dataset.schema';

const SETTINGS_ID = 1;

function rewrittenBySeed() {
  return { revision: randomUUID(), updatedById: null };
}

@Injectable()
export class ElementsDatasetService {
  async upsert(
    dataset: ElementsDataset,
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    await this.upsertTypes(dataset, tx);
    await this.upsertDefaultSets(dataset, tx);
    await this.upsertSettings(dataset, tx);
  }

  private async upsertTypes(
    dataset: ElementsDataset,
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    const existing = await tx.elementType.findMany({
      select: { id: true, kind: true, updatedById: true },
    });
    const changedByAdmin = new Set(
      existing.filter((row) => row.updatedById !== null).map((row) => row.kind),
    );

    for (const type of dataset.elementTypes) {
      if (changedByAdmin.has(type.kind)) {
        continue;
      }
      const { id, constraints, ...rest } = type;
      const data = { ...rest, constraints: constraints ?? Prisma.DbNull };
      await tx.elementType.upsert({
        where: { kind: type.kind },
        create: { id, ...data },
        update: { ...data, ...rewrittenBySeed() },
      });
    }
  }

  private async upsertDefaultSets(
    dataset: ElementsDataset,
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    const roomTypes = await tx.roomType.findMany({
      select: { id: true, code: true },
    });
    const roomTypeIds = new Map(roomTypes.map((row) => [row.code, row.id]));
    const existing = await tx.elementDefaultSet.findMany({
      select: { roomTypeId: true, updatedById: true },
    });
    const changedByAdmin = new Set(
      existing
        .filter((row) => row.updatedById !== null)
        .map((row) => row.roomTypeId),
    );

    for (const set of dataset.defaultSets) {
      const roomTypeId = roomTypeIds.get(set.roomTypeCode);
      if (roomTypeId === undefined || changedByAdmin.has(roomTypeId)) {
        continue;
      }
      await tx.elementDefaultSet.upsert({
        where: { roomTypeId },
        create: { roomTypeId, items: set.items },
        update: { items: set.items, ...rewrittenBySeed() },
      });
    }
  }

  private async upsertSettings(
    dataset: ElementsDataset,
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    const existing = await tx.elementSettings.findUnique({
      where: { id: SETTINGS_ID },
      select: { updatedById: true },
    });
    if (existing?.updatedById != null) {
      return;
    }

    await tx.elementSettings.upsert({
      where: { id: SETTINGS_ID },
      create: { id: SETTINGS_ID, ...dataset.settings },
      update: { ...dataset.settings, ...rewrittenBySeed() },
    });
  }
}
