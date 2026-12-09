import {
  CompatibilityRuleSchema,
  LayerTemplateSchema,
} from '@roomwise/calc-engine';
import { z } from 'zod';
import { PublicationStatus } from '../../../generated/prisma/enums';

export const seedLayerTemplateSchema = LayerTemplateSchema.and(
  z.object({
    id: z.uuid(),
    status: z.enum(PublicationStatus),
  }),
);
export type SeedLayerTemplate = z.infer<typeof seedLayerTemplateSchema>;

export const seedCompatibilityRuleSchema = CompatibilityRuleSchema.extend({
  id: z.uuid(),
  enabled: z.boolean(),
});
export type SeedCompatibilityRule = z.infer<typeof seedCompatibilityRuleSchema>;

export const cutsDatasetSchema = z
  .object({
    layerTemplates: z.array(seedLayerTemplateSchema),
    compatibilityRules: z.array(seedCompatibilityRuleSchema),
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

    const seenRuleIds = new Set<string>();
    const seenRuleKeys = new Set<string>();
    dataset.compatibilityRules.forEach((rule, index) => {
      if (seenRuleIds.has(rule.id)) {
        ctx.addIssue({
          code: 'custom',
          message: `Duplicate compatibility rule id ${rule.id}`,
          path: ['compatibilityRules', index, 'id'],
        });
      }
      seenRuleIds.add(rule.id);

      if (seenRuleKeys.has(rule.key)) {
        ctx.addIssue({
          code: 'custom',
          message: `Duplicate compatibility rule key ${rule.key}`,
          path: ['compatibilityRules', index, 'key'],
        });
      }
      seenRuleKeys.add(rule.key);
    });
  });
export type CutsDataset = z.infer<typeof cutsDatasetSchema>;
