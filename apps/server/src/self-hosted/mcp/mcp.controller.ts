import { All, Controller, Req, Res, UseGuards } from '@nestjs/common';
import { FastifyReply, FastifyRequest } from 'fastify';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { toNodeHandler } from '@modelcontextprotocol/node';
import { McpService } from './mcp.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { AuthUser } from '../../common/decorators/auth-user.decorator';
import { AuthWorkspace } from '../../common/decorators/auth-workspace.decorator';
import { User, Workspace } from '@docmost/db/types/entity.types';

/**
 * Serves MCP over Streamable HTTP at the root `/mcp` path (already excluded
 * from the global `/api` prefix in `apps/server/src/main.ts`). Authenticates
 * with a normal Docmost API key — `JwtAuthGuard` + the default (no
 * `@ApiKeyScope` override) write-scope requirement, reusing section 1's API
 * keys rather than building the real EE's OAuth 2.1 authorization server.
 * See AGENTS.md, section 5, for why and for the known limitation this implies
 * (one scope gate for every tool, no per-tool read/write split).
 *
 * `createMcpHandler` builds a fresh, stateless `McpHttpHandler` per call —
 * matches the "modern" per-request serving model the package already expects,
 * and lets each one close over the Nest-authenticated `user`/`workspace`
 * rather than needing the SDK's own `AuthInfo`/OAuth verifier plumbing.
 * `toNodeHandler` (from `@modelcontextprotocol/node`) adapts the resulting
 * Web-standard fetch handler to Fastify's underlying Node
 * `req.raw`/`res.raw` — this is the officially supported adapter for
 * Express/Fastify/plain `node:http`, not a hand-rolled bridge.
 */
@UseGuards(JwtAuthGuard)
@Controller()
export class McpController {
  constructor(private readonly mcpService: McpService) {}

  @All('mcp')
  async handleMcp(
    @Req() req: FastifyRequest,
    @Res() res: FastifyReply,
    @AuthUser() user: User,
    @AuthWorkspace() workspace: Workspace,
  ) {
    const handler = createMcpHandler(() =>
      this.mcpService.buildServer(user, workspace),
    );

    try {
      await toNodeHandler(handler)(req.raw, res.raw);
    } finally {
      await handler.close();
    }
  }
}
