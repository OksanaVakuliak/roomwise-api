import { createZodDto } from 'nestjs-zod';
import type { z } from 'zod';
import { compatibilityRuleFieldsSchema } from './compatibility-rule-admin.schema';

export const createCompatibilityRuleSchema =
  compatibilityRuleFieldsSchema.strict();

export type CreateCompatibilityRuleInput = z.infer<
  typeof createCompatibilityRuleSchema
>;

export class CreateCompatibilityRuleDto extends createZodDto(
  createCompatibilityRuleSchema,
) {}
