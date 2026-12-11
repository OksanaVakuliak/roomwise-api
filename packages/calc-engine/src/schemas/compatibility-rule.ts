import { z } from 'zod';
import { LocalizedTextSchema, RoomTypeCodeSchema } from './common';
import { CutSurfaceSchema } from './layer-template';

export const COMPAT_ATTRIBUTES = [
  'heatedFloorCompatible',
  'moistureResistant',
  'maxWeightKgSqm',
] as const;
export const CompatAttributeSchema = z.enum(COMPAT_ATTRIBUTES);
export type CompatAttribute = z.infer<typeof CompatAttributeSchema>;

export const COMPAT_ATTRIBUTE_KINDS: Readonly<
  Record<CompatAttribute, 'boolean' | 'number'>
> = {
  heatedFloorCompatible: 'boolean',
  moistureResistant: 'boolean',
  maxWeightKgSqm: 'number',
};

export const RuleSeveritySchema = z.enum(['PROBLEM', 'HINT']);
export type RuleSeverity = z.infer<typeof RuleSeveritySchema>;

export const RuleMessageSchema = z.object({
  title: z.string(),
  text: z.string(),
  suggestion: z.string(),
});
export type RuleMessage = z.infer<typeof RuleMessageSchema>;

export const LocalizedRuleMessageSchema = z.object({
  uk: RuleMessageSchema,
  en: RuleMessageSchema,
});
export type LocalizedRuleMessage = z.infer<typeof LocalizedRuleMessageSchema>;

export const CompatibilityRuleSchema = z.object({
  id: z.string(),
  key: z.string().min(1),
  severity: RuleSeveritySchema,
  subject: z.object({
    surface: CutSurfaceSchema,
    categoryId: z.string().optional(),
    materialTypeId: z.string().optional(),
  }),
  context: z.object({
    heatedFloor: z.literal(true).optional(),
    roomTypeCodes: z.array(RoomTypeCodeSchema).min(1).optional(),
    layerKeys: z.array(z.string()).min(1).optional(),
    surfaceLayerKeys: z.array(z.string().min(1)).min(1).optional(),
    optionIds: z.array(z.string()).min(1).optional(),
  }),
  requires: z
    .object({
      attribute: CompatAttributeSchema,
      equals: z.boolean().optional(),
      max: z.number().optional(),
    })
    .refine(
      (requires) =>
        (requires.equals === undefined) !== (requires.max === undefined),
    )
    .refine(
      (requires) =>
        (requires.equals === undefined) === (requires.max === undefined) ||
        (requires.equals === undefined ? 'number' : 'boolean') ===
          COMPAT_ATTRIBUTE_KINDS[requires.attribute],
      { path: ['attribute'] },
    ),
  message: LocalizedRuleMessageSchema,
  tag: z.object({ ok: LocalizedTextSchema, bad: LocalizedTextSchema }),
  sortOrder: z.int(),
});
export type CompatibilityRule = z.infer<typeof CompatibilityRuleSchema>;
