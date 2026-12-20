import { ElementDefaultSetSchema } from '@roomwise/calc-engine';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { localizedNameDraftSchema } from '../../../../common/i18n/localized-text.schema';

export const defaultSetItemsSchema = ElementDefaultSetSchema.shape.items;

export const defaultSetAdminSchema = z.object({
  roomTypeId: z.uuid(),
  roomTypeCode: z.string(),
  roomTypeName: localizedNameDraftSchema,
  items: defaultSetItemsSchema,
  revision: z.uuid().nullable(),
});

export const defaultSetAdminListResponseSchema = z.object({
  items: z.array(defaultSetAdminSchema),
});

export type DefaultSetAdmin = z.infer<typeof defaultSetAdminSchema>;
export type DefaultSetAdminListResponse = z.infer<
  typeof defaultSetAdminListResponseSchema
>;

export class DefaultSetAdminDto extends createZodDto(defaultSetAdminSchema) {}

export class DefaultSetAdminListResponseDto extends createZodDto(
  defaultSetAdminListResponseSchema,
) {}
