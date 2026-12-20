import {
  Body,
  Controller,
  Get,
  HttpStatus,
  Param,
  Put,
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
import { DefaultSetsService } from './default-sets.service';
import type {
  DefaultSetAdmin,
  DefaultSetAdminListResponse,
} from './dto/default-set-admin.schema';
import {
  DefaultSetAdminDto,
  DefaultSetAdminListResponseDto,
} from './dto/default-set-admin.schema';
import {
  ReplaceDefaultSetDto,
  RoomTypeIdParamDto,
} from './dto/replace-default-set.schema';

@Controller('admin/elements/default-sets')
@ApiCookieAuth(SESSION_COOKIE_NAME)
@ApiResponse({
  status: HttpStatus.UNAUTHORIZED,
  description: 'UNAUTHENTICATED',
  type: ErrorResponseDto,
})
@UseInterceptors(CatalogChangeInterceptor)
export class DefaultSetsController {
  constructor(private readonly sets: DefaultSetsService) {}

  @Get()
  @ZodResponse({
    status: HttpStatus.OK,
    type: DefaultSetAdminListResponseDto,
  })
  async list(): Promise<DefaultSetAdminListResponse> {
    return this.sets.list();
  }

  @Put(':roomTypeId')
  @DenyDemo('element-default-set-replace')
  @ApiParam({ name: 'roomTypeId', type: String, format: 'uuid' })
  @ZodResponse({ status: HttpStatus.OK, type: DefaultSetAdminDto })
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
  async replace(
    @Param() params: RoomTypeIdParamDto,
    @Body() body: ReplaceDefaultSetDto,
    @CurrentAdmin() admin: AuthenticatedAdmin,
  ): Promise<DefaultSetAdmin> {
    return this.sets.replace(params.roomTypeId, body, admin.id);
  }
}
