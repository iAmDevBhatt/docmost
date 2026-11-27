import {
  Body,
  Controller,
  ForbiddenException,
  Logger,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import { FastifyReply } from 'fastify';
import { AiService } from './ai.service';
import { AiGenerateDto } from './dto/ai-generate.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { AuthWorkspace } from '../../common/decorators/auth-workspace.decorator';
import { Workspace } from '@docmost/db/types/entity.types';
import { LicenseCheckService } from '../../integrations/environment/license-check.service';
import { Feature } from '../../common/features';

@UseGuards(JwtAuthGuard)
@Controller('ai')
export class AiController {
  private readonly logger = new Logger(AiController.name);

  constructor(
    private readonly aiService: AiService,
    private readonly licenseCheckService: LicenseCheckService,
  ) {}

  private assertFeatureEnabled(workspace: Workspace) {
    if (
      !this.licenseCheckService.hasFeature(
        workspace.licenseKey,
        Feature.AI,
        workspace.plan,
      )
    ) {
      throw new ForbiddenException('This feature requires a valid license');
    }
  }

  @Post('generate')
  async generate(
    @Body() dto: AiGenerateDto,
    @AuthWorkspace() workspace: Workspace,
  ) {
    this.assertFeatureEnabled(workspace);
    return this.aiService.generate(dto, workspace);
  }

  @Post('generate/stream')
  async generateStream(
    @Body() dto: AiGenerateDto,
    @AuthWorkspace() workspace: Workspace,
    @Res() res: FastifyReply,
  ) {
    this.assertFeatureEnabled(workspace);

    res.raw.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });

    try {
      for await (const chunk of this.aiService.streamGenerate(dto, workspace)) {
        res.raw.write(`data: ${JSON.stringify({ content: chunk })}\n`);
      }
      res.raw.write('data: [DONE]\n');
    } catch (err: any) {
      this.logger.error(`AI stream failed: ${err}`);
      res.raw.write(
        `data: ${JSON.stringify({ error: err?.message || 'AI generation failed' })}\n`,
      );
      res.raw.write('data: [DONE]\n');
    } finally {
      res.raw.end();
    }
  }
}
