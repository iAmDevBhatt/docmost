import { Injectable, Logger } from '@nestjs/common';
import { InjectKysely } from 'nestjs-kysely';
import { KyselyDB } from '@docmost/db/types/kysely.types';
import { sql } from 'kysely';
import { StorageService } from '../../integrations/storage/storage.service';
import { extractDocxText, extractPdfText } from '../document-import/text-extraction.util';

const INDEXABLE_EXTENSIONS = new Set(['.pdf', '.docx', '.txt']);

/**
 * Fills the `AttachmentEeService` contract
 * `apps/server/src/core/attachment/processors/attachment.processor.ts`
 * already expects via `require('./../../../self-hosted/attachments-ee/attachment-ee.service')`.
 * See AGENTS.md, section 3. `attachments.tsv` has no DB trigger (unlike
 * pages/templates), so this writes `tsv` itself in the same statement as
 * `text_content`.
 */
@Injectable()
export class AttachmentEeService {
  private readonly logger = new Logger(AttachmentEeService.name);

  constructor(
    @InjectKysely() private readonly db: KyselyDB,
    private readonly storageService: StorageService,
  ) {}

  async indexAttachment(attachmentId: string): Promise<void> {
    const attachment = await this.db
      .selectFrom('attachments')
      .select(['id', 'filePath', 'fileExt'])
      .where('id', '=', attachmentId)
      .where('deletedAt', 'is', null)
      .executeTakeFirst();

    if (!attachment || !INDEXABLE_EXTENSIONS.has(attachment.fileExt)) {
      return;
    }

    try {
      const buffer = await this.storageService.read(attachment.filePath);
      const text = await this.extractText(buffer, attachment.fileExt);

      await this.db
        .updateTable('attachments')
        .set({
          textContent: text,
          tsv: sql`to_tsvector('english', f_unaccent(${text}))`,
          indexedAt: new Date(),
        })
        .where('id', '=', attachment.id)
        .execute();
    } catch (err) {
      this.logger.warn(
        `Failed to index attachment ${attachmentId} for full-text search: ${err}`,
      );
    }
  }

  async indexAttachments(workspaceId: string): Promise<void> {
    const attachments = await this.db
      .selectFrom('attachments')
      .select(['id'])
      .where('workspaceId', '=', workspaceId)
      .where('deletedAt', 'is', null)
      .where('indexedAt', 'is', null)
      .where('fileExt', 'in', [...INDEXABLE_EXTENSIONS])
      .execute();

    for (const attachment of attachments) {
      await this.indexAttachment(attachment.id);
    }
  }

  private async extractText(buffer: Buffer, fileExt: string): Promise<string> {
    switch (fileExt) {
      case '.docx':
        return extractDocxText(buffer);
      case '.pdf':
        return extractPdfText(buffer);
      case '.txt':
        return buffer.toString('utf-8');
      default:
        return '';
    }
  }
}
