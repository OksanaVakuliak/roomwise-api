import { ElementCatalogSchema } from '@roomwise/calc-engine';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { auditSchema } from '../../../../common/concurrency/audit.schema';

export const wallThicknessSchema =
  ElementCatalogSchema.shape.settings.shape.wallThicknessMm;

export const elementSettingsAdminSchema = z
  .object({
    wallThicknessMm: wallThicknessSchema,
    revision: z.uuid(),
  })
  .extend(auditSchema.shape);

export const patchElementSettingsSchema = z
  .object({
    revision: z.uuid(),
    wallThicknessMm: wallThicknessSchema,
  })
  .strict();

export type ElementSettingsAdmin = z.infer<typeof elementSettingsAdminSchema>;
export type PatchElementSettingsInput = z.infer<
  typeof patchElementSettingsSchema
>;

export class ElementSettingsAdminDto extends createZodDto(
  elementSettingsAdminSchema,
) {}

export class PatchElementSettingsDto extends createZodDto(
  patchElementSettingsSchema,
) {}
