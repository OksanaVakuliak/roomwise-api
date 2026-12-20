import {
  ElementConstraintsSchema,
  ElementKindSchema,
  SizeRangeSchema,
} from '@roomwise/calc-engine';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { auditSchema } from '../../../../common/concurrency/audit.schema';

export const elementTypeAdminSchema = z
  .object({
    id: z.uuid(),
    kind: ElementKindSchema,
    name: z.object({ uk: z.string(), en: z.string() }),
    enabled: z.boolean(),
    widthMm: SizeRangeSchema,
    heightMm: SizeRangeSchema,
    depthMm: z.int(),
    bottomMm: z.int(),
    constraints: ElementConstraintsSchema.nullable(),
    sortOrder: z.int(),
    revision: z.uuid(),
  })
  .extend(auditSchema.shape);

export const elementTypeAdminListResponseSchema = z.object({
  items: z.array(elementTypeAdminSchema),
});

export type ElementTypeAdmin = z.infer<typeof elementTypeAdminSchema>;
export type ElementTypeAdminListResponse = z.infer<
  typeof elementTypeAdminListResponseSchema
>;

export class ElementTypeAdminDto extends createZodDto(elementTypeAdminSchema) {}

export class ElementTypeAdminListResponseDto extends createZodDto(
  elementTypeAdminListResponseSchema,
) {}
