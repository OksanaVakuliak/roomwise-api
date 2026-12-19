import { ElementCatalogSchema } from '@roomwise/calc-engine';
import { createZodDto } from 'nestjs-zod';

export class ElementCatalogResponseDto extends createZodDto(
  ElementCatalogSchema,
) {}
