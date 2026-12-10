import { z } from 'zod';
import {
  CentsSchema,
  LocalizedTextSchema,
  OptionCodeSchema,
  OptionKindSchema,
  OptionUnitSchema,
  ProductUnitSchema,
  RangeSchema,
  RateSourceSchema,
  RuleLevelSchema,
  ScopeSchema,
  SurfaceKindSchema,
} from './common';
import { CompatibilityRuleSchema } from './compatibility-rule';
import { LayerTemplateSchema } from './layer-template';

export const ExchangeRateSchema = z.object({
  rate: z.string().regex(/^\d+\.\d{4}$/),
  date: z.string(),
  source: RateSourceSchema,
});
export type ExchangeRate = z.infer<typeof ExchangeRateSchema>;

export const PricingLimitsSchema = z.object({
  totalAreaSqm: RangeSchema,
  rooms: RangeSchema,
  roomSideM: RangeSchema,
  roomHeightM: RangeSchema,
  missingAreaHintSqm: z.number().min(0),
});
export type PricingLimits = z.infer<typeof PricingLimitsSchema>;

export const PricingRuleSchema = z
  .object({
    id: z.string(),
    level: RuleLevelSchema,
    categoryId: z.string().nullable(),
    materialTypeId: z.string().nullable(),
    name: LocalizedTextSchema,
    quantityFormula: z.string().nullable(),
    surface: z.enum(['FLOOR', 'WALLS', 'CEILING']).nullable(),
    baseComponent: z.boolean(),
    costFormula: z.string().max(500),
    laborFormula: z.string().max(500).nullable(),
    sortOrder: z.int(),
  })
  .refine(
    (rule) =>
      (rule.level === 'OBJECT' || rule.level === 'SURFACE') ===
      (rule.quantityFormula === null),
    { path: ['quantityFormula'] },
  )
  .refine((rule) => (rule.level === 'SURFACE') === (rule.surface !== null), {
    path: ['surface'],
  })
  .refine((rule) => rule.level !== 'SURFACE' || rule.categoryId === null, {
    path: ['categoryId'],
  })
  .refine((rule) => !rule.baseComponent || rule.level === 'OBJECT', {
    path: ['baseComponent'],
  })
  .refine(
    (rule) =>
      rule.laborFormula === null ||
      rule.level === 'CATEGORY' ||
      rule.level === 'MATERIAL_TYPE',
    { path: ['laborFormula'] },
  );
export type PricingRule = z.infer<typeof PricingRuleSchema>;

export const PricingRoomTypeSchema = z.object({
  id: z.string(),
  code: z.string(),
});
export type PricingRoomType = z.infer<typeof PricingRoomTypeSchema>;

export const PricingCategorySchema = z.object({
  id: z.string(),
  wastePercent: z.number().min(0),
  surface: SurfaceKindSchema,
  requiresPutty: z.boolean().default(true),
});
export type PricingCategory = z.infer<typeof PricingCategorySchema>;

export const SurfacePrepSchema = z.enum(['FULL', 'PUTTY', 'NONE']);
export type SurfacePrep = z.infer<typeof SurfacePrepSchema>;

export const PricingMaterialTypeSchema = z.object({
  id: z.string(),
  code: z.string(),
  surfacePrep: SurfacePrepSchema.default('FULL'),
});
export type PricingMaterialType = z.infer<typeof PricingMaterialTypeSchema>;

export const PricingProductSchema = z.object({
  id: z.string(),
  categoryId: z.string(),
  materialTypeId: z.string(),
  priceCents: CentsSchema,
  unit: ProductUnitSchema,
  wastePercentOverride: z.number().min(0).nullable(),
  heatedFloorCompatible: z.boolean(),
  available: z.boolean(),
  thicknessMm: z.number().min(0.1).max(200).nullable().optional(),
  attributes: z
    .record(z.string(), z.union([z.boolean(), z.number()]))
    .optional(),
});
export type PricingProduct = z.infer<typeof PricingProductSchema>;

export const PricingPackageItemSchema = z.object({
  id: z.string(),
  includedInBase: z.boolean(),
  priceCents: CentsSchema.nullable(),
  unit: OptionUnitSchema.nullable(),
});
export type PricingPackageItem = z.infer<typeof PricingPackageItemSchema>;

const PricingOptionObjectSchema = z.object({
  id: z.string(),
  code: OptionCodeSchema.nullable(),
  kind: OptionKindSchema,
  priceCents: CentsSchema.nullable(),
  unit: OptionUnitSchema,
  roomTypeCodes: z.array(z.string()),
  priceCoefficientKeys: z.array(z.string()),
  scopes: z.array(ScopeSchema).min(1),
  minQuantity: z.int().nullable(),
  maxQuantity: z.int().nullable(),
  available: z.boolean(),
});

export function findOptionPriceSourceViolation(
  priceCents: number | null,
  priceCoefficientKeys: readonly string[],
): { path: 'priceCents' | 'priceCoefficientKeys'; message: string } | null {
  const hasKeys = priceCoefficientKeys.length > 0;
  if (priceCents !== null && hasKeys) {
    return {
      path: 'priceCents',
      message: 'priceCents must be null when priceCoefficientKeys is set',
    };
  }
  if (priceCents === null && !hasKeys) {
    return {
      path: 'priceCoefficientKeys',
      message: 'priceCoefficientKeys is required when priceCents is null',
    };
  }
  return null;
}

export const PricingOptionSchema = PricingOptionObjectSchema.superRefine(
  (option, context) => {
    const violation = findOptionPriceSourceViolation(
      option.priceCents,
      option.priceCoefficientKeys,
    );
    if (violation !== null) {
      context.addIssue({
        code: 'custom',
        path: [violation.path],
        message: violation.message,
      });
    }
  },
);
export type PricingOption = z.infer<typeof PricingOptionSchema>;

export const PricingDataSchema = z.object({
  version: z.string().regex(/^[0-9a-f]{16}$/),
  exchangeRate: ExchangeRateSchema.nullable(),
  limits: PricingLimitsSchema,
  coefficients: z.record(z.string(), z.number()),
  accessories: z.record(z.string(), LocalizedTextSchema).optional(),
  rules: z.array(PricingRuleSchema),
  roomTypes: z.array(PricingRoomTypeSchema),
  categories: z.array(PricingCategorySchema),
  materialTypes: z.array(PricingMaterialTypeSchema),
  products: z.array(PricingProductSchema),
  packageItems: z.array(PricingPackageItemSchema),
  options: z.array(PricingOptionSchema),
  layerTemplates: z.array(LayerTemplateSchema).optional(),
  compatibilityRules: z.array(CompatibilityRuleSchema).optional(),
});
export type PricingData = z.infer<typeof PricingDataSchema>;
