import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export const compatibilityRuleIdParamSchema = z.object({
  id: z.uuid(),
});

export class CompatibilityRuleIdParamDto extends createZodDto(
  compatibilityRuleIdParamSchema,
) {}

export const compatibilityRuleOrderSchema = z.object({
  ids: z.array(z.uuid()),
});

export type CompatibilityRuleOrderInput = z.infer<
  typeof compatibilityRuleOrderSchema
>;

export class CompatibilityRuleOrderDto extends createZodDto(
  compatibilityRuleOrderSchema,
) {}
