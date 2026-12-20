import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

const sizeRangeInputSchema = z.object({
  min: z.int(),
  default: z.int(),
  max: z.int(),
});

export const patchElementTypeSchema = z
  .object({
    revision: z.uuid(),
    name: z.object({ uk: z.string(), en: z.string() }),
    enabled: z.boolean(),
    widthMm: sizeRangeInputSchema,
    heightMm: sizeRangeInputSchema,
    depthMm: z.int(),
    bottomMm: z.int(),
    constraints: z.object({
      minCornerOffsetMm: z.int(),
      minGapMm: z.int(),
      minTopGapMm: z.int(),
    }),
  })
  .partial()
  .required({ revision: true })
  .strict();

export type PatchElementTypeInput = z.infer<typeof patchElementTypeSchema>;

export class PatchElementTypeDto extends createZodDto(patchElementTypeSchema) {}
