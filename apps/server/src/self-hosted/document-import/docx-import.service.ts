import { Injectable, Logger } from '@nestjs/common';
import * as mammoth from 'mammoth';
import { extension as extFromMime } from 'mime-types';
import { v4 as uuid4 } from 'uuid';
import { AttachmentService } from '../../core/attachment/services/attachment.service';
import { StorageService } from '../../integrations/storage/storage.service';
import {
  AttachmentType,
} from '../../core/attachment/attachment.constants';
import { getAttachmentFolderPath } from '../../core/attachment/attachment.utils';

/**
 * Fills the `DocxImportService` contract `ImportService.processDocx()`
 * (apps/server/src/integrations/import/services/import.service.ts) already
 * expects via `require('./../../../self-hosted/document-import/docx-import.service')`.
 * See AGENTS.md, section 2.
 */
@Injectable()
export class DocxImportService {
  private readonly logger = new Logger(DocxImportService.name);

  constructor(
    private readonly storageService: StorageService,
    private readonly attachmentService: AttachmentService,
  ) {}

  async convertDocxToHtml(
    fileBuffer: Buffer,
    workspaceId: string,
    spaceId: string,
    pageId: string,
    userId: string,
  ): Promise<string> {
    const convertImage = mammoth.images.imgElement(async (image) => {
      try {
        const buffer = await image.read();
        const ext = extFromMime(image.contentType) || 'png';
        const attachmentId = uuid4();
        const fileName = `${uuid4()}.${ext}`;
        const filePath = `${getAttachmentFolderPath(AttachmentType.File, workspaceId)}/${attachmentId}/${fileName}`;

        await this.storageService.upload(filePath, buffer);

        await this.attachmentService.saveAttachment({
          attachmentId,
          preparedFile: {
            fileName,
            fileSize: buffer.length,
            fileExtension: `.${ext}`,
            mimeType: image.contentType,
          },
          filePath,
          type: AttachmentType.File,
          userId,
          workspaceId,
          pageId,
          spaceId,
        });

        return { src: `/api/files/${attachmentId}/${fileName}` };
      } catch (err) {
        this.logger.warn(
          `Failed to extract an embedded image during DOCX import: ${err}`,
        );
        return { src: '' };
      }
    });

    const result = await mammoth.convertToHtml(
      { buffer: fileBuffer },
      { convertImage },
    );

    return result.value;
  }
}
