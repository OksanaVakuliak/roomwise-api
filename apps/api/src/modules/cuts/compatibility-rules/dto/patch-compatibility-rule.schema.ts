import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { compatibilityRuleFieldsSchema } from './compatibility-rule-admin.schema';

export const patchCompatibilityRuleSchema = compatibilityRuleFieldsSchema
  .partial()
  .extend({ revision: z.uuid() })
  .strict();

export type PatchCompatibilityRuleInput = z.infer<
  typeof patchCompatibilityRuleSchema
>;

export class PatchCompatibilityRuleDto extends createZodDto(
  patchCompatibilityRuleSchema,
) {}
