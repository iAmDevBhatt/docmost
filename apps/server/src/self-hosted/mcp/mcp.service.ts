import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/server';
import { User, Workspace } from '@docmost/db/types/entity.types';
import { PageService } from '../../core/page/services/page.service';
import { PageRepo } from '@docmost/db/repos/page/page.repo';
import { PageAccessService } from '../../core/page/page-access/page-access.service';
import { SpaceService } from '../../core/space/services/space.service';
import SpaceAbilityFactory from '../../core/casl/abilities/space-ability.factory';
import {
  SpaceCaslAction,
  SpaceCaslSubject,
} from '../../core/casl/interfaces/space-ability.type';
import { SpaceMemberRepo } from '@docmost/db/repos/space/space-member.repo';
import { SearchService } from '../../core/search/search.service';
import { WorkspaceService } from '../../core/workspace/services/workspace.service';
import { PaginationOptions } from '@docmost/db/pagination/pagination-options';

/**
 * Builds the MCP tool surface served by `apps/server/src/self-hosted/mcp/mcp.controller.ts`.
 * A fresh `McpServer` is built per HTTP request (stateless, matching
 * `createMcpHandler`'s "modern" per-request model) scoped to the
 * already-authenticated `user`/`workspace` from the Nest request — every
 * tool is a thin wrapper around an existing OSS service, reusing the same
 * permission checks the REST API already enforces. See AGENTS.md, section 5.
 * v1 subset only — see AGENTS.md for the rest of the EE tool list to add
 * incrementally.
 */
@Injectable()
export class McpService {
  constructor(
    private readonly pageService: PageService,
    private readonly pageRepo: PageRepo,
    private readonly pageAccessService: PageAccessService,
    private readonly spaceService: SpaceService,
    private readonly spaceAbility: SpaceAbilityFactory,
    private readonly spaceMemberRepo: SpaceMemberRepo,
    private readonly searchService: SearchService,
    private readonly workspaceService: WorkspaceService,
  ) {}

  buildServer(user: User, workspace: Workspace): McpServer {
    const server = new McpServer({ name: 'docmost', version: '1.0.0' });

    server.registerTool(
      'search_pages',
      {
        title: 'Search pages',
        description: 'Full-text search over pages in the workspace.',
        inputSchema: z.object({
          query: z.string(),
          spaceId: z.string().uuid().optional(),
        }),
      },
      async ({ query, spaceId }) => {
        const result = await this.searchService.searchPage(
          { query, spaceId },
          { userId: user.id, workspaceId: workspace.id },
        );
        return this.textResult(result.items);
      },
    );

    server.registerTool(
      'get_page',
      {
        title: 'Get page',
        description: 'Fetch a page by id, including its content.',
        inputSchema: z.object({ pageId: z.string() }),
      },
      async ({ pageId }) => {
        const page = await this.pageService.findById(pageId, true);
        if (!page || page.workspaceId !== workspace.id) {
          throw new NotFoundException('Page not found');
        }
        await this.pageAccessService.validateCanView(page, user);
        return this.textResult(page);
      },
    );

    server.registerTool(
      'list_pages',
      {
        title: 'List pages in a space',
        description: 'List top-level pages in a space.',
        inputSchema: z.object({ spaceId: z.string().uuid() }),
      },
      async ({ spaceId }) => {
        const ability = await this.spaceAbility.createForUser(user, spaceId);
        if (ability.cannot(SpaceCaslAction.Read, SpaceCaslSubject.Page)) {
          throw new ForbiddenException();
        }
        const spaceCanEdit = ability.can(SpaceCaslAction.Edit, SpaceCaslSubject.Page);

        const pages = await this.pageService.getSidebarPages(
          spaceId,
          new PaginationOptions(),
          undefined,
          user.id,
          spaceCanEdit,
        );
        return this.textResult(pages);
      },
    );

    server.registerTool(
      'create_page',
      {
        title: 'Create page',
        description: 'Create a new page in a space, with Markdown content.',
        inputSchema: z.object({
          spaceId: z.string().uuid(),
          title: z.string().optional(),
          content: z.string().optional(),
          parentPageId: z.string().optional(),
        }),
      },
      async ({ spaceId, title, content, parentPageId }) => {
        if (parentPageId) {
          const parentPage = await this.pageRepo.findById(parentPageId);
          if (!parentPage || parentPage.spaceId !== spaceId) {
            throw new NotFoundException('Parent page not found');
          }
          await this.pageAccessService.validateCanEdit(parentPage, user);
        } else {
          await this.assertSpaceAccess(user, spaceId, SpaceCaslAction.Create);
        }

        const page = await this.pageService.create(user.id, workspace.id, {
          spaceId,
          title,
          parentPageId,
          content,
          format: content ? 'markdown' : undefined,
        });
        return this.textResult(page);
      },
    );

    server.registerTool(
      'update_page',
      {
        title: 'Update page',
        description:
          'Update a page\'s title and/or content (Markdown). operation controls how content is applied.',
        inputSchema: z.object({
          pageId: z.string(),
          title: z.string().optional(),
          content: z.string().optional(),
          operation: z.enum(['append', 'prepend', 'replace']).default('replace'),
        }),
      },
      async ({ pageId, title, content, operation }) => {
        const page = await this.pageRepo.findById(pageId);
        if (!page || page.workspaceId !== workspace.id) {
          throw new NotFoundException('Page not found');
        }
        await this.pageAccessService.validateCanEdit(page, user);

        const updated = await this.pageService.update(
          page,
          {
            pageId,
            title,
            content,
            operation: content ? operation : undefined,
            format: content ? 'markdown' : undefined,
          },
          user,
        );
        return this.textResult(updated);
      },
    );

    server.registerTool(
      'list_spaces',
      {
        title: 'List spaces',
        description: 'List spaces the current user is a member of.',
        inputSchema: z.object({}),
      },
      async () => {
        const result = await this.spaceMemberRepo.getUserSpaces(
          user.id,
          new PaginationOptions(),
        );
        return this.textResult(result.items);
      },
    );

    server.registerTool(
      'get_space',
      {
        title: 'Get space',
        description: 'Fetch a space by id.',
        inputSchema: z.object({ spaceId: z.string().uuid() }),
      },
      async ({ spaceId }) => {
        await this.assertSpaceAccess(user, spaceId, SpaceCaslAction.Read);
        const space = await this.spaceService.getSpaceInfo(
          spaceId,
          workspace.id,
        );
        return this.textResult(space);
      },
    );

    server.registerTool(
      'list_workspace_members',
      {
        title: 'List workspace members',
        description: 'List members of the current workspace.',
        inputSchema: z.object({}),
      },
      async () => {
        const result = await this.workspaceService.getWorkspaceUsers(
          workspace.id,
          new PaginationOptions(),
        );
        const members = result.items.map((member) => ({
          id: member.id,
          name: member.name,
          email: member.email,
          role: member.role,
          avatarUrl: member.avatarUrl,
        }));
        return this.textResult(members);
      },
    );

    server.registerTool(
      'get_current_user',
      {
        title: 'Get current user',
        description: 'Return the identity of the authenticated caller.',
        inputSchema: z.object({}),
      },
      async () => {
        return this.textResult({
          id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
          workspaceId: workspace.id,
        });
      },
    );

    return server;
  }

  private async assertSpaceAccess(
    user: User,
    spaceId: string,
    action: SpaceCaslAction,
  ) {
    const ability = await this.spaceAbility.createForUser(user, spaceId);
    if (ability.cannot(action, SpaceCaslSubject.Page)) {
      throw new ForbiddenException();
    }
  }

  private textResult(data: unknown) {
    return {
      content: [{ type: 'text' as const, text: JSON.stringify(data) }],
    };
  }
}
