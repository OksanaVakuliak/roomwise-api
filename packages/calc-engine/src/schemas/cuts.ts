import { z } from 'zod';
import {
  CentsSchema,
  LineComponentKindSchema,
  LocalizedTextSchema,
} from './common';
import {
  LocalizedRuleMessageSchema,
  RuleSeveritySchema,
} from './compatibility-rule';
import {
  CutSurfaceSchema,
  HatchMaterialSchema,
  LayerRoleSchema,
} from './layer-template';

export const CutLayerStatusSchema = z.enum([
  'NEW',
  'INCLUDED',
  'EXISTING',
  'PROBLEM',
]);
export type CutLayerStatus = z.infer<typeof CutLayerStatusSchema>;

export const CutLayerSourceSchema = z.object({
  lineId: z.string(),
  component: LineComponentKindSchema.optional(),
});
export type CutLayerSource = z.infer<typeof CutLayerSourceSchema>;

export const CutLayerSchema = z.object({
  key: z.string(),
  name: LocalizedTextSchema,
  hatch: HatchMaterialSchema,
  thicknessMm: z.number().nullable(),
  role: LayerRoleSchema,
  status: CutLayerStatusSchema,
  amountCents: CentsSchema.nullable(),
  sources: z.array(CutLayerSourceSchema),
  revision: z.int().min(1).nullable(),
});
export type CutLayer = z.infer<typeof CutLayerSchema>;

export const RemarkSchema = z.object({
  number: z.int().min(1),
  layerKey: z.string(),
  ruleIds: z.array(z.string()).min(1),
  severity: RuleSeveritySchema,
  messages: z.array(LocalizedRuleMessageSchema).min(1),
  replacement: z
    .object({ productId: z.string(), deltaCents: z.int() })
    .optional(),
});
export type Remark = z.infer<typeof RemarkSchema>;

export const CutHintSchema = z.object({
  ruleId: z.string(),
  layerKey: z.string(),
  message: LocalizedRuleMessageSchema,
});
export type CutHint = z.infer<typeof CutHintSchema>;

export const ConstructionSchema = z.object({
  surface: CutSurfaceSchema,
  categoryId: z.string(),
  productId: z.string().nullable(),
  areaShare: z.int().min(1).max(100).nullable(),
  totalThicknessMm: z.number().min(0),
  thicknessKnown: z.boolean(),
  layers: z.array(CutLayerSchema),
  remarks: z.array(RemarkSchema),
  hints: z.array(CutHintSchema),
});
export type Construction = z.infer<typeof ConstructionSchema>;

export const CutsSchema = z.object({
  rooms: z.array(
    z.object({
      roomClientId: z.string(),
      constructions: z.array(ConstructionSchema),
    }),
  ),
});
export type Cuts = z.infer<typeof CutsSchema>;
