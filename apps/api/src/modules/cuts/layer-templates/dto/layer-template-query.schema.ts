import { CutSurfaceSchema } from '@roomwise/calc-engine';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export const listLayerTemplatesQuerySchema = z.object({
  surface: CutSurfaceSchema.optional(),
});

export type ListLayerTemplatesQuery = z.infer<
  typeof listLayerTemplatesQuerySchema
>;

export class ListLayerTemplatesQueryDto extends createZodDto(
  listLayerTemplatesQuerySchema,
) {}

export const layerTemplateIdParamSchema = z.object({
  id: z.uuid(),
});

export class LayerTemplateIdParamDto extends createZodDto(
  layerTemplateIdParamSchema,
) {}
