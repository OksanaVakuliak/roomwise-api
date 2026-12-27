import { z } from 'zod';
import { RoomTypeCodeSchema } from './common';

export const OPENING_KIND_VALUES = [
  'DOOR_INTERIOR',
  'DOOR_ENTRANCE',
  'DOOR_SLIDING',
  'WINDOW',
  'BALCONY_BLOCK',
  'ARCH',
] as const;
export const FINISH_KIND_VALUES = [
  'SKIRTING_FLOOR',
  'SKIRTING_CEILING',
  'CASING',
  'WINDOW_SILL',
] as const;

export const OpeningKindSchema = z.enum(OPENING_KIND_VALUES);
export type OpeningKind = z.infer<typeof OpeningKindSchema>;

export const ElementKindSchema = z.enum([
  ...OPENING_KIND_VALUES,
  ...FINISH_KIND_VALUES,
]);
export type ElementKind = z.infer<typeof ElementKindSchema>;

export const WallSchema = z.enum(['A', 'B', 'C', 'D']);
export type Wall = z.infer<typeof WallSchema>;

const sizeBound = z.int().positive();

export const SizeRangeSchema = z
  .object({ min: sizeBound, default: sizeBound, max: sizeBound })
  .refine((range) => range.min <= range.default && range.default <= range.max, {
    message: 'Expected min <= default <= max',
  });
export type SizeRange = z.infer<typeof SizeRangeSchema>;

export const ElementConstraintsSchema = z.object({
  minCornerOffsetMm: z.int().min(0),
  minGapMm: z.int().min(0),
  minTopGapMm: z.int().min(0),
});
export type ElementConstraints = z.infer<typeof ElementConstraintsSchema>;

const ElementNameSchema = z.object({
  uk: z.string().trim().min(1).max(60),
  en: z.string().trim().min(1).max(60),
});

const MAX_BOTTOM_PLUS_MIN_HEIGHT_MM = 4000;

export const ElementTypeSchema = z
  .object({
    id: z.uuid(),
    kind: ElementKindSchema,
    name: ElementNameSchema,
    widthMm: SizeRangeSchema,
    heightMm: SizeRangeSchema,
    depthMm: z.int().min(0).max(600),
    bottomMm: z.int().min(0),
    constraints: ElementConstraintsSchema.nullable(),
  })
  .superRefine((type, ctx) => {
    if (type.bottomMm + type.heightMm.min > MAX_BOTTOM_PLUS_MIN_HEIGHT_MM) {
      ctx.addIssue({
        code: 'custom',
        path: ['bottomMm'],
        message: 'Element does not fit under 4000 mm',
      });
    }
    if (
      type.constraints === null &&
      OpeningKindSchema.safeParse(type.kind).success
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['constraints'],
        message: 'Required for openings',
      });
    }
  });
export type ElementType = z.infer<typeof ElementTypeSchema>;

export const ElementPlacementSchema = z.object({
  wall: WallSchema,
  offsetMm: z.int().min(0),
  bottomMm: z.int().min(0),
});
export type ElementPlacement = z.infer<typeof ElementPlacementSchema>;

export const ElementSizeSchema = z.object({
  widthMm: sizeBound,
  heightMm: sizeBound,
});
export type ElementSize = z.infer<typeof ElementSizeSchema>;

export const ElementSwingSchema = z.object({
  side: z.enum(['LEFT', 'RIGHT']),
  opens: z.enum(['IN', 'OUT']),
});
export type ElementSwing = z.infer<typeof ElementSwingSchema>;

export const DEFAULT_SWING: ElementSwing = { side: 'LEFT', opens: 'IN' };

export const RoomElementSchema = z.object({
  clientId: z.string().min(1).max(64),
  typeId: z.uuid(),
  origin: z.enum(['DEFAULT', 'ADDED']),
  placement: ElementPlacementSchema.optional(),
  size: ElementSizeSchema.optional(),
  swing: ElementSwingSchema.optional(),
});
export type RoomElement = z.infer<typeof RoomElementSchema>;

export const MAX_ROOM_ELEMENTS = 40;

export const RoomElementsSchema = RoomElementSchema.array()
  .max(MAX_ROOM_ELEMENTS)
  .superRefine((elements, ctx) => {
    const seen = new Set<string>();
    elements.forEach((element, index) => {
      if (seen.has(element.clientId)) {
        ctx.addIssue({
          code: 'custom',
          path: [index, 'clientId'],
          message: 'Duplicate',
        });
      }
      seen.add(element.clientId);
    });
  });

export const ElementDefaultSetSchema = z.object({
  roomTypeCode: RoomTypeCodeSchema,
  items: z
    .array(
      z.object({
        elementTypeId: z.uuid(),
        quantity: z.int().min(1).max(6),
      }),
    )
    .superRefine((items, ctx) => {
      const seen = new Set<string>();
      items.forEach((item, index) => {
        if (seen.has(item.elementTypeId)) {
          ctx.addIssue({
            code: 'custom',
            path: [index, 'elementTypeId'],
            message: 'Duplicate',
          });
        }
        seen.add(item.elementTypeId);
      });
    }),
});
export type ElementDefaultSet = z.infer<typeof ElementDefaultSetSchema>;

export const ElementCatalogSchema = z.object({
  version: z.string(),
  settings: z.object({ wallThicknessMm: z.int().min(50).max(400) }),
  types: z.array(ElementTypeSchema),
  defaultSets: z.array(ElementDefaultSetSchema),
});
export type ElementCatalog = z.infer<typeof ElementCatalogSchema>;

const PlacedOpeningSchema = z.object({
  clientId: z.string(),
  typeId: z.uuid(),
  kind: OpeningKindSchema,
  wall: WallSchema,
  offsetMm: z.int().min(0),
  bottomMm: z.int().min(0),
  widthMm: z.int().positive(),
  heightMm: z.int().positive(),
  depthMm: z.int().min(0),
  reduced: z.boolean(),
  casing: z
    .object({ widthMm: z.int().positive(), depthMm: z.int().min(0) })
    .nullable(),
  sill: z
    .object({ depthMm: z.int().min(0), thicknessMm: z.int().positive() })
    .nullable(),
  swing: ElementSwingSchema.nullable().optional(),
});
export type PlacedOpening = z.infer<typeof PlacedOpeningSchema>;

const SkirtingRunSchema = z.object({
  wall: WallSchema,
  fromMm: z.int().min(0),
  toMm: z.int().min(0),
});
export type SkirtingRun = z.infer<typeof SkirtingRunSchema>;

const SkirtingSchema = z
  .object({
    typeId: z.uuid(),
    heightMm: z.int().positive(),
    depthMm: z.int().min(0),
    runs: z.array(SkirtingRunSchema),
  })
  .nullable();
export type Skirting = z.infer<typeof SkirtingSchema>;

export const SkippedReasonSchema = z.enum(['NO_SPACE', 'TOO_LOW']);
export type SkippedReason = z.infer<typeof SkippedReasonSchema>;

export const RoomLayoutSchema = z.object({
  wallThicknessMm: z.int().positive(),
  walls: z.object({
    A: z.object({ lengthMm: z.int().positive() }),
    B: z.object({ lengthMm: z.int().positive() }),
    C: z.object({ lengthMm: z.int().positive() }),
    D: z.object({ lengthMm: z.int().positive() }),
  }),
  openings: z.array(PlacedOpeningSchema),
  skirting: z.object({ floor: SkirtingSchema, ceiling: SkirtingSchema }),
  skipped: z.array(
    z.object({
      clientId: z.string(),
      typeId: z.uuid(),
      kind: ElementKindSchema,
      reason: SkippedReasonSchema,
    }),
  ),
});
export type RoomLayout = z.infer<typeof RoomLayoutSchema>;

export const SnapshotElementsSchema = z.object({
  wallThicknessMm: z.int().positive(),
  types: z.array(
    z.object({
      id: z.uuid(),
      kind: ElementKindSchema,
      name: ElementNameSchema,
    }),
  ),
  rooms: z.array(
    z.object({ roomClientId: z.string(), layout: RoomLayoutSchema }),
  ),
});
export type SnapshotElements = z.infer<typeof SnapshotElementsSchema>;
