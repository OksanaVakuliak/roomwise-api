import { LayerTemplateSchema } from '@roomwise/calc-engine';
import { z } from 'zod';
import { PublicationStatus } from '../../../generated/prisma/enums';

export const seedLayerTemplateSchema = LayerTemplateSchema.and(
  z.object({
    id: z.uuid(),
    status: z.enum(PublicationStatus),
  }),
);
export type SeedLayerTemplate = z.infer<typeof seedLayerTemplateSchema>;

export const cutsDatasetSchema = z
  .object({
    layerTemplates: z.array(seedLayerTemplateSchema),
  })
  .superRefine((dataset, ctx) => {
    const seenIds = new Set<string>();
    const seenTargets = new Set<string>();
    dataset.layerTemplates.forEach((template, index) => {
      if (seenIds.has(template.id)) {
        ctx.addIssue({
          code: 'custom',
          message: `Duplicate layer template id ${template.id}`,
          path: ['layerTemplates', index, 'id'],
        });
      }
      seenIds.add(template.id);

      if (template.status !== PublicationStatus.PUBLISHED) {
        return;
      }
      const target = [
        template.surface,
        template.categoryId,
        template.materialTypeId,
      ].join(':');
      if (seenTargets.has(target)) {
        ctx.addIssue({
          code: 'custom',
          message: `Duplicate published layer template target ${target}`,
          path: ['layerTemplates', index],
        });
      }
      seenTargets.add(target);
    });
  });
export type CutsDataset = z.infer<typeof cutsDatasetSchema>;
