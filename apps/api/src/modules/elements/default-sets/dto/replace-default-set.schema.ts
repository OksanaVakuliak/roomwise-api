import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { defaultSetItemsSchema } from './default-set-admin.schema';

export const roomTypeIdParamSchema = z.object({ roomTypeId: z.uuid() });

export const replaceDefaultSetSchema = z
  .object({
    revision: z.uuid().nullable(),
    items: defaultSetItemsSchema,
  })
  .strict();

export type ReplaceDefaultSetInput = z.infer<typeof replaceDefaultSetSchema>;

export class RoomTypeIdParamDto extends createZodDto(roomTypeIdParamSchema) {}

export class ReplaceDefaultSetDto extends createZodDto(
  replaceDefaultSetSchema,
) {}
