import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { PublicationStatus } from '../../../../generated/prisma/enums';

export const updateLayerTemplateStatusSchema = z
  .object({
    status: z.enum(PublicationStatus),
    revision: z.uuid(),
  })
  .strict();

export type UpdateLayerTemplateStatusInput = z.infer<
  typeof updateLayerTemplateStatusSchema
>;

export class UpdateLayerTemplateStatusDto extends createZodDto(
  updateLayerTemplateStatusSchema,
) {}
