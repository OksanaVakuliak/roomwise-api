import { CompatibilityRuleSchema } from '@roomwise/calc-engine';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { auditSchema } from '../../../../common/concurrency/audit.schema';
import {
  LOCALIZED_DESCRIPTION_MAX_LENGTH,
  LOCALIZED_NAME_MAX_LENGTH,
  localizedNameDraftSchema,
} from '../../../../common/i18n/localized-text.schema';

const ruleMessageSchema = z.object({
  title: z.string().max(LOCALIZED_NAME_MAX_LENGTH),
  text: z.string().max(LOCALIZED_DESCRIPTION_MAX_LENGTH),
  suggestion: z.string().max(LOCALIZED_DESCRIPTION_MAX_LENGTH),
});

const ruleLimitsSchema = z.object({
  message: z.object({ uk: ruleMessageSchema, en: ruleMessageSchema }),
  tag: z.object({
    ok: localizedNameDraftSchema,
    bad: localizedNameDraftSchema,
  }),
});

export const compatibilityRuleFieldsSchema = CompatibilityRuleSchema.omit({
  id: true,
  sortOrder: true,
})
  .extend(ruleLimitsSchema.shape)
  .extend({ enabled: z.boolean() });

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
