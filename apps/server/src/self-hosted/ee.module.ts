import { Global, Module } from '@nestjs/common';
import { LicenseService } from './licence/license.service';
import { AUDIT_SERVICE, NoopAuditService } from '../integrations/audit/audit.service';
import { ApiKeyModule } from './api-key/api-key.module';
import { DocumentImportModule } from './document-import/document-import.module';
import { AttachmentsEeModule } from './attachments-ee/attachments-ee.module';
import { AiModule } from './ai/ai.module';
import { McpModule } from './mcp/mcp.module';

/**
 * Self-hosted replacement for Docmost's real EE module.
 *
 * `app.module.ts` conditionally imports whatever this file exports as
 * `EeModule` (wrapped in a try/catch `require`, since the real EE module
 * doesn't exist in an open-source checkout). As soon as this module exists,
 * `app.module.ts` stops importing `NoopAuditModule` (its import list is
 * `enterpriseModules.length > 0 ? [] : [NoopAuditModule]`), so this module
 * must keep providing the `AUDIT_SERVICE` token itself or the app fails to
 * boot. We re-provide the same no-op implementation to preserve existing
 * behavior — building a real audit backend is out of scope here.
 *
 * See AGENTS.md for the full list of self-built EE features this module
 * will grow to register as they're added (ApiKeyModule, DocumentImportModule,
 * AttachmentEeModule, AiModule, McpModule).
 */
@Global()
@Module({
  imports: [
    ApiKeyModule,
    DocumentImportModule,
    AttachmentsEeModule,
    AiModule,
    McpModule,
  ],
  providers: [
    LicenseService,
    {
      provide: AUDIT_SERVICE,
      useClass: NoopAuditService,
    },
  ],
  exports: [
    LicenseService,
    AUDIT_SERVICE,
    ApiKeyModule,
    DocumentImportModule,
    AttachmentsEeModule,
    AiModule,
    McpModule,
  ],
})
export class EeModule {}
