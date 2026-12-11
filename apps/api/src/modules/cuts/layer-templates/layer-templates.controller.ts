import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  UseInterceptors,
} from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiNoContentResponse,
  ApiParam,
  ApiResponse,
} from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import { ErrorResponseDto } from '../../../common/http/error-response.dto';
import {
  type AuthenticatedAdmin,
  CurrentAdmin,
} from '../../auth/current-admin.decorator';
import { SESSION_COOKIE_NAME } from '../../auth/session-cookie';
import { CatalogChangeInterceptor } from '../../catalog/common/catalog-change.interceptor';
import { CreateLayerTemplateDto } from './dto/create-layer-template.schema';
import type {
  LayerTemplateAdmin,
  LayerTemplateAdminListResponse,
} from './dto/layer-template-admin.schema';
import {
  LayerTemplateAdminDto,
  LayerTemplateAdminListResponseDto,
} from './dto/layer-template-admin.schema';
import {
  LayerTemplateIdParamDto,
  ListLayerTemplatesQueryDto,
} from './dto/layer-template-query.schema';
import { UpdateLayerTemplateStatusDto } from './dto/layer-template-status.schema';
import { PatchLayerTemplateDto } from './dto/patch-layer-template.schema';
import { LayerTemplatesService } from './layer-templates.service';

@Controller('admin/cuts/layer-templates')
@ApiCookieAuth(SESSION_COOKIE_NAME)
@ApiResponse({
  status: HttpStatus.UNAUTHORIZED,
  description: 'UNAUTHENTICATED',
  type: ErrorResponseDto,
})
@UseInterceptors(CatalogChangeInterceptor)
export class LayerTemplatesController {
  constructor(private readonly templates: LayerTemplatesService) {}

  @Get()
  @ZodResponse({
    status: HttpStatus.OK,
    type: LayerTemplateAdminListResponseDto,
  })
  async list(
    @Query() query: ListLayerTemplatesQueryDto,
  ): Promise<LayerTemplateAdminListResponse> {
    return this.templates.list(query);
  }

  @Get(':id')
  @ApiParam({ name: 'id', type: String, format: 'uuid' })
  @ZodResponse({ status: HttpStatus.OK, type: LayerTemplateAdminDto })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'NOT_FOUND',
    type: ErrorResponseDto,
  })
  async get(
    @Param() params: LayerTemplateIdParamDto,
  ): Promise<LayerTemplateAdmin> {
    return this.templates.get(params.id);
  }

  @Post()
  @ZodResponse({ status: HttpStatus.CREATED, type: LayerTemplateAdminDto })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description: 'VALIDATION_FAILED',
    type: ErrorResponseDto,
  })
  @ApiResponse({
    status: HttpStatus.UNPROCESSABLE_ENTITY,
    description:
      'CATEGORY_NOT_FOUND | MATERIAL_TYPE_NOT_FOUND | UNKNOWN_REFERENCE',
    type: ErrorResponseDto,
  })
  async create(
    @Body() body: CreateLayerTemplateDto,
    @CurrentAdmin() admin: AuthenticatedAdmin,
  ): Promise<LayerTemplateAdmin> {
    return this.templates.create(body, admin.id);
  }

  @Patch(':id')
  @ApiParam({ name: 'id', type: String, format: 'uuid' })
  @ZodResponse({ status: HttpStatus.OK, type: LayerTemplateAdminDto })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description: 'VALIDATION_FAILED',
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
  @ApiResponse({
    status: HttpStatus.UNPROCESSABLE_ENTITY,
    description: 'TRANSLATION_MISSING | UNKNOWN_REFERENCE',
    type: ErrorResponseDto,
  })
  async update(
    @Param() params: LayerTemplateIdParamDto,
    @Body() body: PatchLayerTemplateDto,
    @CurrentAdmin() admin: AuthenticatedAdmin,
  ): Promise<LayerTemplateAdmin> {
    return this.templates.update(params.id, body, admin.id);
  }

  @Post(':id/status')
  @HttpCode(HttpStatus.OK)
  @ApiParam({ name: 'id', type: String, format: 'uuid' })
  @ZodResponse({ status: HttpStatus.OK, type: LayerTemplateAdminDto })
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
  @ApiResponse({
    status: HttpStatus.UNPROCESSABLE_ENTITY,
    description: 'TRANSLATION_MISSING | TEMPLATE_TARGET_TAKEN',
    type: ErrorResponseDto,
  })
  async updateStatus(
    @Param() params: LayerTemplateIdParamDto,
    @Body() body: UpdateLayerTemplateStatusDto,
    @CurrentAdmin() admin: AuthenticatedAdmin,
  ): Promise<LayerTemplateAdmin> {
    return this.templates.updateStatus(params.id, body, admin.id);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiParam({ name: 'id', type: String, format: 'uuid' })
  @ApiNoContentResponse({ description: 'Deleted.' })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'NOT_FOUND',
    type: ErrorResponseDto,
  })
  @ApiResponse({
    status: HttpStatus.CONFLICT,
    description: 'TEMPLATE_PUBLISHED',
    type: ErrorResponseDto,
  })
  async remove(@Param() params: LayerTemplateIdParamDto): Promise<void> {
    await this.templates.remove(params.id);
  }
}
