import {
  Body,
  Controller,
  Get,
  HttpStatus,
  Param,
  Patch,
  UseInterceptors,
} from '@nestjs/common';
import { ApiCookieAuth, ApiParam, ApiResponse } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import { ErrorResponseDto } from '../../../common/http/error-response.dto';
import {
  type AuthenticatedAdmin,
  CurrentAdmin,
} from '../../auth/current-admin.decorator';
import { DenyDemo } from '../../auth/deny-demo.decorator';
import { SESSION_COOKIE_NAME } from '../../auth/session-cookie';
import { CatalogChangeInterceptor } from '../../catalog/common/catalog-change.interceptor';
import type {
  ElementTypeAdmin,
  ElementTypeAdminListResponse,
} from './dto/element-type-admin.schema';
import {
  ElementTypeAdminDto,
  ElementTypeAdminListResponseDto,
} from './dto/element-type-admin.schema';
import { ElementTypeIdParamDto } from './dto/element-type-params.schema';
import { PatchElementTypeDto } from './dto/patch-element-type.schema';
import { ElementTypesService } from './element-types.service';

@Controller('admin/elements/types')
@ApiCookieAuth(SESSION_COOKIE_NAME)
@ApiResponse({
  status: HttpStatus.UNAUTHORIZED,
  description: 'UNAUTHENTICATED',
  type: ErrorResponseDto,
})
@UseInterceptors(CatalogChangeInterceptor)
export class ElementTypesController {
  constructor(private readonly types: ElementTypesService) {}

  @Get()
  @ZodResponse({
    status: HttpStatus.OK,
    type: ElementTypeAdminListResponseDto,
  })
  async list(): Promise<ElementTypeAdminListResponse> {
    return this.types.list();
  }

  @Get(':id')
  @ApiParam({ name: 'id', type: String, format: 'uuid' })
  @ZodResponse({ status: HttpStatus.OK, type: ElementTypeAdminDto })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'NOT_FOUND',
    type: ErrorResponseDto,
  })
  async get(@Param() params: ElementTypeIdParamDto): Promise<ElementTypeAdmin> {
    return this.types.get(params.id);
  }

  @Patch(':id')
  @DenyDemo('element-type-update')
  @ApiParam({ name: 'id', type: String, format: 'uuid' })
  @ZodResponse({ status: HttpStatus.OK, type: ElementTypeAdminDto })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description: 'VALIDATION_FAILED',
    type: ErrorResponseDto,
  })
  @ApiResponse({
    status: HttpStatus.FORBIDDEN,
    description: 'DEMO_FORBIDDEN',
    type: ErrorResponseDto,
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'NOT_FOUND',
    type: ErrorResponseDto,
  })
  @ApiResponse({
    status: HttpStatus.CONFLICT,
    description: 'STALE_REVISION',
    type: ErrorResponseDto,
  })
  async update(
    @Param() params: ElementTypeIdParamDto,
    @Body() body: PatchElementTypeDto,
    @CurrentAdmin() admin: AuthenticatedAdmin,
  ): Promise<ElementTypeAdmin> {
    return this.types.update(params.id, body, admin.id);
  }
}
