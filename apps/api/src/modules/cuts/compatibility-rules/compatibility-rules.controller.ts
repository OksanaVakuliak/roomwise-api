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
  Put,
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
import { CompatibilityRulesService } from './compatibility-rules.service';
import type {
  CompatibilityRuleAdmin,
  CompatibilityRuleAdminListResponse,
} from './dto/compatibility-rule-admin.schema';
import {
  CompatibilityRuleAdminDto,
  CompatibilityRuleAdminListResponseDto,
} from './dto/compatibility-rule-admin.schema';
import {
  CompatibilityRuleIdParamDto,
  CompatibilityRuleOrderDto,
} from './dto/compatibility-rule-params.schema';
import { CreateCompatibilityRuleDto } from './dto/create-compatibility-rule.schema';
import { PatchCompatibilityRuleDto } from './dto/patch-compatibility-rule.schema';

@Controller('admin/cuts/compatibility-rules')
@ApiCookieAuth(SESSION_COOKIE_NAME)
@ApiResponse({
  status: HttpStatus.UNAUTHORIZED,
  description: 'UNAUTHENTICATED',
  type: ErrorResponseDto,
})
@UseInterceptors(CatalogChangeInterceptor)
export class CompatibilityRulesController {
  constructor(private readonly rules: CompatibilityRulesService) {}

  @Get()
  @ZodResponse({
    status: HttpStatus.OK,
    type: CompatibilityRuleAdminListResponseDto,
  })
  async list(): Promise<CompatibilityRuleAdminListResponse> {
    return this.rules.list();
  }

  @Get(':id')
  @ApiParam({ name: 'id', type: String, format: 'uuid' })
  @ZodResponse({ status: HttpStatus.OK, type: CompatibilityRuleAdminDto })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'NOT_FOUND',
    type: ErrorResponseDto,
  })
  async get(
    @Param() params: CompatibilityRuleIdParamDto,
  ): Promise<CompatibilityRuleAdmin> {
    return this.rules.get(params.id);
  }

  @Post()
  @ZodResponse({ status: HttpStatus.CREATED, type: CompatibilityRuleAdminDto })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description: 'VALIDATION_FAILED',
    type: ErrorResponseDto,
  })
  @ApiResponse({
    status: HttpStatus.CONFLICT,
    description: 'KEY_TAKEN',
    type: ErrorResponseDto,
  })
  async create(
    @Body() body: CreateCompatibilityRuleDto,
    @CurrentAdmin() admin: AuthenticatedAdmin,
  ): Promise<CompatibilityRuleAdmin> {
    return this.rules.create(body, admin.id);
  }

  @Patch(':id')
  @ApiParam({ name: 'id', type: String, format: 'uuid' })
  @ZodResponse({ status: HttpStatus.OK, type: CompatibilityRuleAdminDto })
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
    description: 'STALE_REVISION | KEY_TAKEN',
    type: ErrorResponseDto,
  })
  async update(
    @Param() params: CompatibilityRuleIdParamDto,
    @Body() body: PatchCompatibilityRuleDto,
    @CurrentAdmin() admin: AuthenticatedAdmin,
  ): Promise<CompatibilityRuleAdmin> {
    return this.rules.update(params.id, body, admin.id);
  }

  @Put('order')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse({ description: 'Reordered.' })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description: 'VALIDATION_FAILED',
    type: ErrorResponseDto,
  })
  @ApiResponse({
    status: HttpStatus.CONFLICT,
    description: 'CONFLICT',
    type: ErrorResponseDto,
  })
  async reorder(
    @Body() body: CompatibilityRuleOrderDto,
    @CurrentAdmin() admin: AuthenticatedAdmin,
  ): Promise<void> {
    await this.rules.reorder(body, admin.id);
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
  async remove(@Param() params: CompatibilityRuleIdParamDto): Promise<void> {
    await this.rules.remove(params.id);
  }
}
