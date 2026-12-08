import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { Prisma } from '../../../generated/prisma/client';
import type { CutsDataset } from './cuts-dataset.schema';

export function buildCutsDatasetRows(
  dataset: CutsDataset,
): Prisma.LayerTemplateCreateManyInput[] {
  return dataset.layerTemplates.map((template) => ({
    id: template.id,
    surface: template.surface,
    categoryId: template.categoryId,
    materialTypeId: template.materialTypeId,
    name: template.name,
    layers: template.layers,
    status: template.status,
  }));
}

function rewrittenBySeed() {
  return { revision: randomUUID(), updatedById: null };
}

@Injectable()
export class CutsDatasetService {
  async upsert(
    dataset: CutsDataset,
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    for (const row of buildCutsDatasetRows(dataset)) {
      const { id, ...data } = row;
      await tx.layerTemplate.upsert({
        where: { id },
        create: row,
        update: { ...data, ...rewrittenBySeed() },
      });
    }
  }

  async replace(
    dataset: CutsDataset,
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    await tx.layerTemplate.deleteMany({});
    await tx.layerTemplate.createMany({ data: buildCutsDatasetRows(dataset) });
  }
}
