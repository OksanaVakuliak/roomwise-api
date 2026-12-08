import { CutSurfaceSchema } from '@roomwise/calc-engine';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { localizedNameDraftSchema } from '../../../../common/i18n/localized-text.schema';
import { templateLayersSchema } from './layer-template-admin.schema';

export const createLayerTemplateSchema = z
  .object({
    surface: CutSurfaceSchema,
    categoryId: z.uuid().optional(),
    materialTypeId: z.uuid().optional(),
    name: localizedNameDraftSchema,
    layers: templateLayersSchema,
  })
  .strict()
  .superRefine((data, context) => {
    if (data.categoryId !== undefined && data.materialTypeId !== undefined) {
      context.addIssue({
        code: 'custom',
        path: ['materialTypeId'],
        message: 'Only one target is allowed',
      });
    }
  });

export type CreateLayerTemplateInput = z.infer<
  typeof createLayerTemplateSchema
>;

export class CreateLayerTemplateDto extends createZodDto(
  createLayerTemplateSchema,
) {}
