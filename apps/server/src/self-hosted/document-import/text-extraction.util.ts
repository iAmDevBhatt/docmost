import * as mammoth from 'mammoth';

/**
 * Plain-text extraction, shared between DOCX/PDF import (section 2) and
 * attachment full-text indexing (section 3) so extraction logic lives in one
 * place. See AGENTS.md for the features that depend on this.
 */

export async function extractDocxText(buffer: Buffer): Promise<string> {
  const result = await mammoth.extractRawText({ buffer });
  return result.value;
}

export async function extractPdfText(buffer: Buffer): Promise<string> {
  // pdf-parse has no types; require keeps this file simple.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const pdfParse = require('pdf-parse');
  const result = await pdfParse(buffer);
  return result.text as string;
}
