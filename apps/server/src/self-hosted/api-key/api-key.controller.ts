import {
  Body,
  Controller,
  ForbiddenException,
  HttpCode,
  HttpStatus,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiKeyService } from './api-key.service';
import {
  CreateApiKeyDto,
  ListApiKeyDto,
  RevokeApiKeyDto,
  UpdateApiKeyDto,
} from './dto/api-key.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { ApiKeyScope } from '../../common/decorators/api-key-scope.decorator';
import { AuthUser } from '../../common/decorators/auth-user.decorator';
import { AuthWorkspace } from '../../common/decorators/auth-workspace.decorator';
import { User, Workspace } from '@docmost/db/types/entity.types';
import { LicenseCheckService } from '../../integrations/environment/license-check.service';
import { Feature } from '../../common/features';
import { UserRole } from '../../common/helpers/types/permission';

@UseGuards(JwtAuthGuard)
@Controller('api-keys')
export class ApiKeyController {
  constructor(
    private readonly apiKeyService: ApiKeyService,
    private readonly licenseCheckService: LicenseCheckService,
  ) {}

  private assertFeatureEnabled(workspace: Workspace) {
    if (
      !this.licenseCheckService.hasFeature(
        workspace.licenseKey,
        Feature.API_KEYS,
        workspace.plan,
      )
    ) {
      throw new ForbiddenException('This feature requires a valid license');
    }
  }

  @HttpCode(HttpStatus.OK)
  @Post()
  @ApiKeyScope('read')
  async list(
    @Body() dto: ListApiKeyDto,
    @AuthUser() user: User,
    @AuthWorkspace() workspace: Workspace,
  ) {
    this.assertFeatureEnabled(workspace);
    const isAdmin = user.role === UserRole.ADMIN || user.role === UserRole.OWNER;
    return this.apiKeyService.listApiKeys(workspace.id, dto, {
      adminView: dto.adminView && isAdmin,
      creatorId: user.id,
    });
  }

  @HttpCode(HttpStatus.OK)
  @Post('create')
  async create(
    @Body() dto: CreateApiKeyDto,
    @AuthUser() user: User,
    @AuthWorkspace() workspace: Workspace,
  ) {
    this.assertFeatureEnabled(workspace);
    return this.apiKeyService.createApiKey(user, workspace, dto);
  }

  @HttpCode(HttpStatus.OK)
  @Post('update')
  async update(
    @Body() dto: UpdateApiKeyDto,
    @AuthWorkspace() workspace: Workspace,
  ) {
    this.assertFeatureEnabled(workspace);
    return this.apiKeyService.updateApiKey(
      dto.apiKeyId,
      workspace.id,
      dto.name,
    );
  }

  @HttpCode(HttpStatus.OK)
  @Post('revoke')
  async revoke(
    @Body() dto: RevokeApiKeyDto,
    @AuthWorkspace() workspace: Workspace,
  ) {
    this.assertFeatureEnabled(workspace);
    await this.apiKeyService.revokeApiKey(dto.apiKeyId, workspace.id);
    return { success: true };
  }
}
