import {
  Body,
  Controller,
  ForbiddenException,
  HttpCode,
  HttpStatus,
  Post,
  UseGuards,
} from '@nestjs/common';
import { AttachmentSearchService } from './attachment-search.service';
import { AttachmentEeService } from './attachment-ee.service';
import { SearchDTO } from '../../core/search/dto/search.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { AuthUser } from '../../common/decorators/auth-user.decorator';
import { AuthWorkspace } from '../../common/decorators/auth-workspace.decorator';
import { User, Workspace } from '@docmost/db/types/entity.types';
import { LicenseCheckService } from '../../integrations/environment/license-check.service';
import { Feature } from '../../common/features';
import { UserRole } from '../../common/helpers/types/permission';

@UseGuards(JwtAuthGuard)
@Controller()
export class AttachmentSearchController {
  constructor(
    private readonly attachmentSearchService: AttachmentSearchService,
    private readonly attachmentEeService: AttachmentEeService,
    private readonly licenseCheckService: LicenseCheckService,
  ) {}

  @HttpCode(HttpStatus.OK)
  @Post('search-attachments')
  async searchAttachments(
    @Body() dto: SearchDTO,
    @AuthUser() user: User,
    @AuthWorkspace() workspace: Workspace,
  ) {
    if (
      !this.licenseCheckService.hasFeature(
        workspace.licenseKey,
        Feature.ATTACHMENT_INDEXING,
        workspace.plan,
      )
    ) {
      throw new ForbiddenException('This feature requires a valid license');
    }

    return this.attachmentSearchService.searchAttachments(dto, {
      userId: user.id,
      workspaceId: workspace.id,
    });
  }

  // Manual backfill for attachments uploaded before this feature existed —
  // OSS never enqueues the bulk ATTACHMENT_INDEXING job on its own.
  @HttpCode(HttpStatus.OK)
  @Post('attachments/reindex')
  async reindex(@AuthUser() user: User, @AuthWorkspace() workspace: Workspace) {
    if (user.role !== UserRole.ADMIN && user.role !== UserRole.OWNER) {
      throw new ForbiddenException('Admin access required');
    }

    // fire-and-forget; this walks every unindexed attachment in the workspace
    this.attachmentEeService.indexAttachments(workspace.id).catch(() => undefined);
    return { success: true };
  }
}
