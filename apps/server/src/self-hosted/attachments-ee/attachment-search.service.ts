import { Injectable } from '@nestjs/common';
import { InjectKysely } from 'nestjs-kysely';
import { KyselyDB } from '@docmost/db/types/kysely.types';
import { DB } from '@docmost/db/types/db';
import { ExpressionBuilder, sql } from 'kysely';
import { jsonObjectFrom } from 'kysely/helpers/postgres';
import { SpaceMemberRepo } from '@docmost/db/repos/space/space-member.repo';
import { PagePermissionRepo } from '@docmost/db/repos/page/page-permission.repo';
import { SearchDTO } from '../../core/search/dto/search.dto';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const tsquery = require('pg-tsquery')();

/**
 * Backs `POST /search-attachments`, which `apps/client/src/features/search/services/search-service.ts`
 * already calls — nothing in OSS core ever queried `attachments.tsv` before
 * this. Mirrors `SearchService.searchPage()`'s tsquery/ts_rank/ts_headline
 * pattern. See AGENTS.md, section 3.
 */
@Injectable()
export class AttachmentSearchService {
  constructor(
    @InjectKysely() private readonly db: KyselyDB,
    private readonly spaceMemberRepo: SpaceMemberRepo,
    private readonly pagePermissionRepo: PagePermissionRepo,
  ) {}

  async searchAttachments(
    searchParams: SearchDTO,
    opts: { userId: string; workspaceId: string },
  ): Promise<{ items: any[] }> {
    const query = searchParams.query?.trim() ?? '';
    if (query.length < 1) {
      return { items: [] };
    }

    const searchQuery = tsquery(query + '*');

    let queryResults = this.db
      .selectFrom('attachments')
      .select([
        'attachments.id',
        'attachments.fileName',
        'attachments.pageId',
        'attachments.creatorId',
        'attachments.createdAt',
        'attachments.updatedAt',
        sql<number>`ts_rank(attachments.tsv, to_tsquery('english', f_unaccent(${searchQuery})))`.as(
          'rank',
        ),
      ])
      .select((eb) => this.withPage(eb))
      .select((eb) => this.withSpace(eb))
      .where(
        'attachments.tsv',
        '@@',
        sql<string>`to_tsquery('english', f_unaccent(${searchQuery}))`,
      )
      .where('attachments.workspaceId', '=', opts.workspaceId)
      .where('attachments.deletedAt', 'is', null)
      .$if(Boolean(searchParams.creatorId), (qb) =>
        qb.where('attachments.creatorId', '=', searchParams.creatorId),
      )
      .orderBy('rank', 'desc')
      .limit(searchParams.limit || 25)
      .offset(searchParams.offset || 0);

    if (searchParams.spaceId) {
      queryResults = queryResults.where(
        'attachments.spaceId',
        '=',
        searchParams.spaceId,
      );
    } else {
      queryResults = queryResults.where(
        'attachments.spaceId',
        'in',
        this.spaceMemberRepo.getUserSpaceIdsQuery(opts.userId, {
          excludeArchived: !searchParams.includeArchived,
        }),
      );
    }

    let results = await queryResults.execute();

    if (results.length > 0) {
      const pageIds = results.map((r) => r.pageId).filter(Boolean);
      const accessibleIds = await this.pagePermissionRepo.filterAccessiblePageIds({
        pageIds,
        userId: opts.userId,
        spaceId: searchParams.spaceId,
      });
      const accessibleSet = new Set(accessibleIds);
      results = results.filter((r) => r.pageId && accessibleSet.has(r.pageId));
    }

    if (results.length > 0) {
      const highlights = await this.db
        .selectFrom('attachments')
        .select([
          'id',
          sql<string>`ts_headline('english', substring(text_content, 1, 100000), to_tsquery('english', f_unaccent(${searchQuery})), 'MinWords=9, MaxWords=10, MaxFragments=3')`.as(
            'highlight',
          ),
        ])
        .where(
          'id',
          'in',
          results.map((r) => r.id),
        )
        .execute();
      const highlightById = new Map(highlights.map((h) => [h.id, h.highlight]));
      for (const result of results as any[]) {
        result.highlight = highlightById.get(result.id) ?? '';
      }
    }

    return { items: results };
  }

  private withPage(eb: ExpressionBuilder<DB, 'attachments'>) {
    return jsonObjectFrom(
      eb
        .selectFrom('pages')
        .select(['pages.id', 'pages.title', 'pages.slugId'])
        .whereRef('pages.id', '=', 'attachments.pageId'),
    ).as('page');
  }

  private withSpace(eb: ExpressionBuilder<DB, 'attachments'>) {
    return jsonObjectFrom(
      eb
        .selectFrom('spaces')
        .select([
          'spaces.id',
          'spaces.name',
          'spaces.slug',
          'spaces.logo as icon',
          'spaces.archivedAt',
        ])
        .whereRef('spaces.id', '=', 'attachments.spaceId'),
    ).as('space');
  }
}
