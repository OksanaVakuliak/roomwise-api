import {
  Body,
  Controller,
  Get,
  HttpStatus,
  Patch,
  UseInterceptors,
} from '@nestjs/common';
import { ApiCookieAuth, ApiResponse } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import { ErrorResponseDto } from '../../../common/http/error-response.dto';
import {
  type AuthenticatedAdmin,
  CurrentAdmin,
} from '../../auth/current-admin.decorator';
import { DenyDemo } from '../../auth/deny-demo.decorator';
import { SESSION_COOKIE_NAME } from '../../auth/session-cookie';
import { CatalogChangeInterceptor } from '../../catalog/common/catalog-change.interceptor';
import {
  type ElementSettingsAdmin,
  ElementSettingsAdminDto,
  PatchElementSettingsDto,
} from './dto/element-settings.schema';
import { ElementSettingsService } from './element-settings.service';

@Controller('admin/elements/settings')
@ApiCookieAuth(SESSION_COOKIE_NAME)
@ApiResponse({
  status: HttpStatus.UNAUTHORIZED,
  description: 'UNAUTHENTICATED',
  type: ErrorResponseDto,
})
@UseInterceptors(CatalogChangeInterceptor)
export class ElementSettingsController {
  constructor(private readonly settings: ElementSettingsService) {}

  @Get()
  @ZodResponse({ status: HttpStatus.OK, type: ElementSettingsAdminDto })
  async get(): Promise<ElementSettingsAdmin> {
    return this.settings.get();
  }

  @Patch()
  @DenyDemo('element-settings-update')
  @ZodResponse({ status: HttpStatus.OK, type: ElementSettingsAdminDto })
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
    status: HttpStatus.CONFLICT,
    description: 'STALE_REVISION',
    type: ErrorResponseDto,
  })
  async update(
    @Body() body: PatchElementSettingsDto,
    @CurrentAdmin() admin: AuthenticatedAdmin,
  ): Promise<ElementSettingsAdmin> {
    return this.settings.update(body, admin.id);
  }
}
