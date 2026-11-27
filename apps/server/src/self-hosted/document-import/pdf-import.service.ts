import { Injectable } from '@nestjs/common';
import { extractPdfText } from './text-extraction.util';

/**
 * Fills the `PdfImportService` contract `ImportService.processPdf()`
 * (apps/server/src/integrations/import/services/import.service.ts) already
 * expects via `require('./../../../self-hosted/document-import/pdf-import.service')`.
 * Text-only for v1 (no image extraction) — see AGENTS.md, section 2.
 */
@Injectable()
export class PdfImportService {
  async convertPdfToHtml(
    fileBuffer: Buffer,
    _workspaceId: string,
    _spaceId: string,
    _pageId: string,
    _userId: string,
  ): Promise<string> {
    const text = await extractPdfText(fileBuffer);

    const paragraphs = text
      .split(/\n\s*\n/)
      .map((p) => p.trim())
      .filter(Boolean);

    return paragraphs
      .map((p) => `<p>${escapeHtml(p).replace(/\n/g, '<br>')}</p>`)
      .join('\n');
  }
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}
