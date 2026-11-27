import { Module } from '@nestjs/common';
import { DocxImportService } from './docx-import.service';
import { PdfImportService } from './pdf-import.service';
import { StorageModule } from '../../integrations/storage/storage.module';
import { AttachmentModule } from '../../core/attachment/attachment.module';

@Module({
  imports: [StorageModule, AttachmentModule],
  providers: [DocxImportService, PdfImportService],
  exports: [DocxImportService, PdfImportService],
})
export class DocumentImportModule {}
