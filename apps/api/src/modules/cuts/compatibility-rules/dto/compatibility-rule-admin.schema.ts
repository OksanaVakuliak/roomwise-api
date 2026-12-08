import { CompatibilityRuleSchema } from '@roomwise/calc-engine';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { auditSchema } from '../../../../common/concurrency/audit.schema';

export const compatibilityRuleFieldsSchema = CompatibilityRuleSchema.omit({
  id: true,
  sortOrder: true,
}).extend({ enabled: z.boolean() });

export const compatibilityRuleAdminSchema = CompatibilityRuleSchema.extend({
  id: z.uuid(),
  enabled: z.boolean(),
  revision: z.uuid(),
}).extend(auditSchema.shape);

export const compatibilityRuleAdminListResponseSchema = z.object({
  items: z.array(compatibilityRuleAdminSchema),
});

export type CompatibilityRuleAdmin = z.infer<
  typeof compatibilityRuleAdminSchema
>;
export type CompatibilityRuleAdminListResponse = z.infer<
  typeof compatibilityRuleAdminListResponseSchema
>;

export class CompatibilityRuleAdminDto extends createZodDto(
  compatibilityRuleAdminSchema,
) {}

export class CompatibilityRuleAdminListResponseDto extends createZodDto(
  compatibilityRuleAdminListResponseSchema,
) {}
