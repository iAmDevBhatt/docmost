import { Injectable } from '@nestjs/common';
import { InjectKysely } from 'nestjs-kysely';
import { ExpressionBuilder } from 'kysely';
import { jsonObjectFrom } from 'kysely/helpers/postgres';
import { KyselyDB, KyselyTransaction } from '@docmost/db/types/kysely.types';
import { DB } from '@docmost/db/types/db';
import { ApiKey, InsertableApiKey } from '@docmost/db/types/entity.types';
import { dbOrTx } from '@docmost/db/utils';
import { PaginationOptions } from '@docmost/db/pagination/pagination-options';
import { executeWithCursorPagination } from '@docmost/db/pagination/cursor-pagination';

export type ApiKeyScope = 'read' | 'write';

@Injectable()
export class ApiKeyRepo {
  constructor(@InjectKysely() private readonly db: KyselyDB) {}

  async findById(
    apiKeyId: string,
    workspaceId?: string,
    trx?: KyselyTransaction,
  ): Promise<ApiKey | undefined> {
    const db = dbOrTx(this.db, trx);

    let query = db
      .selectFrom('apiKeys')
      .selectAll()
      .where('apiKeys.id', '=', apiKeyId)
      .where('apiKeys.deletedAt', 'is', null);

    if (workspaceId) {
      query = query.where('apiKeys.workspaceId', '=', workspaceId);
    }

    return query.executeTakeFirst();
  }

  async findMany(
    workspaceId: string,
    pagination: PaginationOptions,
    opts: { adminView?: boolean; creatorId?: string } = {},
  ) {
    let query = this.db
      .selectFrom('apiKeys')
      .selectAll('apiKeys')
      .select((eb) => this.withCreator(eb))
      .where('apiKeys.workspaceId', '=', workspaceId)
      .where('apiKeys.deletedAt', 'is', null);

    if (!opts.adminView && opts.creatorId) {
      query = query.where('apiKeys.creatorId', '=', opts.creatorId);
    }

    return executeWithCursorPagination(query, {
      perPage: pagination.limit,
      cursor: pagination.cursor,
      beforeCursor: pagination.beforeCursor,
      fields: [{ expression: 'apiKeys.id', direction: 'desc' }],
      parseCursor: (cursor) => ({ id: cursor.id }),
    });
  }

  async insert(
    apiKey: InsertableApiKey,
    trx?: KyselyTransaction,
  ): Promise<ApiKey> {
    const db = dbOrTx(this.db, trx);
    return db
      .insertInto('apiKeys')
      .values(apiKey)
      .returningAll()
      .executeTakeFirst();
  }

  async updateName(
    apiKeyId: string,
    name: string,
    trx?: KyselyTransaction,
  ): Promise<ApiKey | undefined> {
    const db = dbOrTx(this.db, trx);
    return db
      .updateTable('apiKeys')
      .set({ name, updatedAt: new Date() })
      .where('id', '=', apiKeyId)
      .returningAll()
      .executeTakeFirst();
  }

  async updateLastUsedAt(apiKeyId: string): Promise<void> {
    await this.db
      .updateTable('apiKeys')
      .set({ lastUsedAt: new Date() })
      .where('id', '=', apiKeyId)
      .execute();
  }

  async revoke(apiKeyId: string, trx?: KyselyTransaction): Promise<void> {
    const db = dbOrTx(this.db, trx);
    await db
      .updateTable('apiKeys')
      .set({ deletedAt: new Date() })
      .where('id', '=', apiKeyId)
      .execute();
  }

  private withCreator(eb: ExpressionBuilder<DB, 'apiKeys'>) {
    return jsonObjectFrom(
      eb
        .selectFrom('users')
        .select(['users.id', 'users.name', 'users.avatarUrl'])
        .whereRef('users.id', '=', 'apiKeys.creatorId'),
    ).as('creator');
  }
}
