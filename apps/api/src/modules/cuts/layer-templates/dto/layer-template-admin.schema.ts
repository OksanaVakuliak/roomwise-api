import { CutSurfaceSchema, TemplateLayerSchema } from '@roomwise/calc-engine';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { auditSchema } from '../../../../common/concurrency/audit.schema';
import { localizedNameDraftSchema } from '../../../../common/i18n/localized-text.schema';
import { PublicationStatus } from '../../../../generated/prisma/enums';

export const LAYER_TEMPLATE_MAX_LAYERS = 12;

export const templateLayersSchema = z
  .array(TemplateLayerSchema)
  .min(1)
  .max(LAYER_TEMPLATE_MAX_LAYERS)
  .superRefine((layers, context) => {
    const seen = new Set<string>();

    layers.forEach((layer, index) => {
      if (seen.has(layer.key)) {
        context.addIssue({
          code: 'custom',
          path: [index, 'key'],
          message: 'Duplicate',
        });
      }
      seen.add(layer.key);
    });
  });

export const layerTemplateAdminSchema = z
  .object({
    id: z.uuid(),
    surface: CutSurfaceSchema,
    categoryId: z.uuid().nullable(),
    materialTypeId: z.uuid().nullable(),
    name: localizedNameDraftSchema,
    layers: templateLayersSchema,
    status: z.enum(PublicationStatus),
    revision: z.uuid(),
  })
  .extend(auditSchema.shape);

export const layerTemplateAdminListResponseSchema = z.object({
  items: z.array(layerTemplateAdminSchema),
});

export type LayerTemplateAdmin = z.infer<typeof layerTemplateAdminSchema>;
export type LayerTemplateAdminListResponse = z.infer<
  typeof layerTemplateAdminListResponseSchema
>;

export class LayerTemplateAdminDto extends createZodDto(
  layerTemplateAdminSchema,
) {}

export class LayerTemplateAdminListResponseDto extends createZodDto(
  layerTemplateAdminListResponseSchema,
) {}
