import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { localizedNameDraftSchema } from '../../../../common/i18n/localized-text.schema';
import { templateLayersSchema } from './layer-template-admin.schema';

export const patchLayerTemplateSchema = z
  .object({
    name: localizedNameDraftSchema.optional(),
    layers: templateLayersSchema.optional(),
    revision: z.uuid(),
  })
  .strict();

export type PatchLayerTemplateInput = z.infer<typeof patchLayerTemplateSchema>;

export class PatchLayerTemplateDto extends createZodDto(
  patchLayerTemplateSchema,
) {}
