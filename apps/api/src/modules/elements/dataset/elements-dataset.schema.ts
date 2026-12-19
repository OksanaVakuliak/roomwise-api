import { ElementTypeSchema, RoomTypeCodeSchema } from '@roomwise/calc-engine';
import { z } from 'zod';

const MIN_WALL_THICKNESS_MM = 50;
const MAX_WALL_THICKNESS_MM = 400;
const MAX_ITEM_QUANTITY = 6;

export const seedElementTypeSchema = ElementTypeSchema.and(
  z.object({
    enabled: z.boolean(),
    sortOrder: z.int().min(0),
  }),
);
export type SeedElementType = z.infer<typeof seedElementTypeSchema>;

export const seedElementDefaultSetSchema = z.object({
  roomTypeCode: RoomTypeCodeSchema,
  items: z.array(
    z.object({
      elementTypeId: z.uuid(),
      quantity: z.int().min(1).max(MAX_ITEM_QUANTITY),
    }),
  ),
});
export type SeedElementDefaultSet = z.infer<typeof seedElementDefaultSetSchema>;

export const elementsDatasetSchema = z
  .object({
    elementTypes: z.array(seedElementTypeSchema),
    defaultSets: z.array(seedElementDefaultSetSchema),
    settings: z.object({
      wallThicknessMm: z
        .int()
        .min(MIN_WALL_THICKNESS_MM)
        .max(MAX_WALL_THICKNESS_MM),
    }),
  })
  .superRefine((dataset, ctx) => {
    const typeIds = new Set<string>();
    const kinds = new Set<string>();
    dataset.elementTypes.forEach((type, index) => {
      if (typeIds.has(type.id)) {
        ctx.addIssue({
          code: 'custom',
          message: `Duplicate element type id ${type.id}`,
          path: ['elementTypes', index, 'id'],
        });
      }
      if (kinds.has(type.kind)) {
        ctx.addIssue({
          code: 'custom',
          message: `Duplicate element kind ${type.kind}`,
          path: ['elementTypes', index, 'kind'],
        });
      }
      typeIds.add(type.id);
      kinds.add(type.kind);
    });

    const roomTypeCodes = new Set<string>();
    dataset.defaultSets.forEach((set, setIndex) => {
      if (roomTypeCodes.has(set.roomTypeCode)) {
        ctx.addIssue({
          code: 'custom',
          message: `Duplicate default set for ${set.roomTypeCode}`,
          path: ['defaultSets', setIndex, 'roomTypeCode'],
        });
      }
      roomTypeCodes.add(set.roomTypeCode);

      const itemTypeIds = new Set<string>();
      set.items.forEach((item, itemIndex) => {
        if (
          !typeIds.has(item.elementTypeId) ||
          itemTypeIds.has(item.elementTypeId)
        ) {
          ctx.addIssue({
            code: 'custom',
            message: `Unknown or repeated element type ${item.elementTypeId}`,
            path: [
              'defaultSets',
              setIndex,
              'items',
              itemIndex,
              'elementTypeId',
            ],
          });
        }
        itemTypeIds.add(item.elementTypeId);
      });
    });
  });
export type ElementsDataset = z.infer<typeof elementsDatasetSchema>;
