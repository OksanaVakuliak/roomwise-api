import { Controller, Get, HttpStatus, Res } from '@nestjs/common';
import { ApiHeader, ApiResponse } from '@nestjs/swagger';
import type { ElementCatalog } from '@roomwise/calc-engine';
import type { Response } from 'express';
import { ZodResponseWithHeaders } from '../../../common/openapi/api-response-headers.decorator';
import { Public } from '../../auth/public.decorator';
import { CATALOG_CACHE_CONTROL_HEADER } from '../../catalog/public/catalog-cache';
import { ElementCatalogResponseDto } from './dto/element-catalog.schema';
import { PublicElementsService } from './public-elements.service';

const ELEMENTS_HEADERS = {
  ETag: {
    description: 'Elements catalog version in quotes.',
    schema: { type: 'string', example: '"3f9a1c0b7d2e4a68"' },
  },
  'Cache-Control': {
    description: 'Shared caching policy for the elements catalog.',
    schema: { type: 'string', example: CATALOG_CACHE_CONTROL_HEADER },
  },
};

@Controller('public')
export class PublicElementsController {
  constructor(private readonly elements: PublicElementsService) {}

  @Public()
  @Get('elements')
  @ApiHeader({
    name: 'If-None-Match',
    required: false,
    description: 'ETag value from a previous response, quotes included.',
  })
  @ZodResponseWithHeaders({
    status: HttpStatus.OK,
    type: ElementCatalogResponseDto,
    headers: ELEMENTS_HEADERS,
  })
  @ApiResponse({
    status: HttpStatus.NOT_MODIFIED,
    description: 'If-None-Match matches the current ETag.',
    headers: ELEMENTS_HEADERS,
  })
  async getElements(
    @Res({ passthrough: true }) response: Response,
  ): Promise<ElementCatalog> {
    const catalog = await this.elements.get();
    response.setHeader('ETag', `"${catalog.version}"`);
    response.setHeader('Cache-Control', CATALOG_CACHE_CONTROL_HEADER);
    return catalog;
  }
}
