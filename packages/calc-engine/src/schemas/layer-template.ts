import { z } from 'zod';
import { FinishLevelSchema, LocalizedTextSchema } from './common';

export const HATCH_MATERIALS = [
  'wood',
  'glue',
  'cable',
  'screed',
  'concrete',
  'plaster',
  'putty',
  'paint',
  'tile',
  'gypsum',
  'insulation',
  'pipe',
  'air',
  'membrane',
  'brick',
] as const;
export const HatchMaterialSchema = z.enum(HATCH_MATERIALS);
export type HatchMaterial = z.infer<typeof HatchMaterialSchema>;

export const CutSurfaceSchema = z.enum(['FLOOR', 'WALLS', 'CEILING']);
export type CutSurface = z.infer<typeof CutSurfaceSchema>;

export const LayerBindingSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('FINISH') }),
  z.object({
    kind: z.literal('ACCESSORY'),
    coefficientKey: z.string().min(1),
  }),
  z.object({ kind: z.literal('PREP'), ruleId: z.string().min(1).optional() }),
  z.object({ kind: z.literal('BASE'), ruleId: z.string().min(1) }),
  z.object({ kind: z.literal('OPTION'), optionId: z.string().min(1) }),
  z.object({ kind: z.literal('NONE') }),
]);
export type LayerBinding = z.infer<typeof LayerBindingSchema>;

export const LayerRoleSchema = z.enum(['LAYER', 'INSERT']);
export type LayerRole = z.infer<typeof LayerRoleSchema>;

export const TemplateLayerSchema = z
  .object({
    key: z.string().regex(/^[a-z][a-z0-9_]{1,40}$/),
    name: LocalizedTextSchema,
    hatch: HatchMaterialSchema,
    thicknessMm: z.number().min(0.1).max(200).optional(),
    binding: LayerBindingSchema,
    existingFrom: z.array(FinishLevelSchema),
    when: z
      .object({
        heatedFloor: z.boolean().optional(),
        optionId: z.string().min(1).optional(),
      })
      .optional(),
    role: LayerRoleSchema,
  })
  .superRefine((layer, context) => {
    const addIssue = (path: string) =>
      context.addIssue({ code: 'custom', path: [path] });
    if (layer.binding.kind !== 'FINISH') {
      if (layer.thicknessMm === undefined) {
        addIssue('thicknessMm');
      }
      return;
    }
    if (layer.thicknessMm !== undefined) {
      addIssue('thicknessMm');
    }
    if (layer.existingFrom.length > 0) {
      addIssue('existingFrom');
    }
    if (layer.when !== undefined) {
      addIssue('when');
    }
  });
export type TemplateLayer = z.infer<typeof TemplateLayerSchema>;

export const LayerTemplateSchema = z
  .object({
    id: z.string(),
    surface: CutSurfaceSchema,
    categoryId: z.string().nullable(),
    materialTypeId: z.string().nullable(),
    name: LocalizedTextSchema,
    layers: z.array(TemplateLayerSchema).min(1).max(12),
  })
  .superRefine((template, context) => {
    const seen = new Set<string>();
    template.layers.forEach((layer, index) => {
      if (seen.has(layer.key)) {
        context.addIssue({
          code: 'custom',
          path: ['layers', index, 'key'],
          message: 'Duplicate',
        });
      }
      seen.add(layer.key);
    });
    if (template.categoryId !== null && template.materialTypeId !== null) {
      context.addIssue({ code: 'custom', path: ['materialTypeId'] });
    }
  });
export type LayerTemplate = z.infer<typeof LayerTemplateSchema>;
