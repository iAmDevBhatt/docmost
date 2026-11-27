import { Module } from '@nestjs/common';
import { McpService } from './mcp.service';
import { McpController } from './mcp.controller';
import { PageModule } from '../../core/page/page.module';
import { SpaceModule } from '../../core/space/space.module';
import { SearchModule } from '../../core/search/search.module';
import { CaslModule } from '../../core/casl/casl.module';
import { WorkspaceModule } from '../../core/workspace/workspace.module';

@Module({
  imports: [PageModule, SpaceModule, SearchModule, CaslModule, WorkspaceModule],
  controllers: [McpController],
  providers: [McpService],
})
export class McpModule {}
