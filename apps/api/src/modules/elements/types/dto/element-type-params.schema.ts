import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export const elementTypeIdParamSchema = z.object({ id: z.uuid() });

export class ElementTypeIdParamDto extends createZodDto(
  elementTypeIdParamSchema,
) {}
