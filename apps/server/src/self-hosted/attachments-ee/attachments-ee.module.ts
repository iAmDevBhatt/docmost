import { Module } from '@nestjs/common';
import { AttachmentEeService } from './attachment-ee.service';
import { AttachmentSearchService } from './attachment-search.service';
import { AttachmentSearchController } from './attachment-search.controller';
import { StorageModule } from '../../integrations/storage/storage.module';

@Module({
  imports: [StorageModule],
  controllers: [AttachmentSearchController],
  providers: [AttachmentEeService, AttachmentSearchService],
  exports: [AttachmentEeService, AttachmentSearchService],
})
export class AttachmentsEeModule {}
