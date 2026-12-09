import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { Prisma } from '../../../generated/prisma/client';
import { PublicationStatus } from '../../../generated/prisma/enums';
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

export function buildCompatibilityRuleRows(
  dataset: CutsDataset,
): Prisma.CompatibilityRuleCreateManyInput[] {
  return dataset.compatibilityRules.map((rule) => ({
    id: rule.id,
    key: rule.key,
    severity: rule.severity,
    subject: rule.subject,
    context: rule.context,
    requires: rule.requires,
    message: rule.message,
    tag: rule.tag,
    enabled: rule.enabled,
    sortOrder: rule.sortOrder,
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
      const published = await tx.layerTemplate.findFirst({
        where: {
          surface: row.surface,
          categoryId: row.categoryId ?? null,
          materialTypeId: row.materialTypeId ?? null,
          status: PublicationStatus.PUBLISHED,
        },
        select: { id: true },
      });
      await tx.layerTemplate.upsert({
        where: { id: published?.id ?? id },
        create: row,
        update: { ...data, ...rewrittenBySeed() },
      });
    }

    for (const row of buildCompatibilityRuleRows(dataset)) {
      const { id, ...data } = row;
      const existing =
        (await tx.compatibilityRule.findUnique({
          where: { id },
          select: { id: true },
        })) ??
        (await tx.compatibilityRule.findUnique({
          where: { key: row.key },
          select: { id: true },
        }));
      await tx.compatibilityRule.upsert({
        where: { id: existing?.id ?? id },
        create: row,
        update: { ...data, ...rewrittenBySeed() },
      });
    }
  }

  async replace(
    dataset: CutsDataset,
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    await tx.compatibilityRule.deleteMany({});
    await tx.layerTemplate.deleteMany({});
    await tx.layerTemplate.createMany({ data: buildCutsDatasetRows(dataset) });
    await tx.compatibilityRule.createMany({
      data: buildCompatibilityRuleRows(dataset),
    });
  }
}
