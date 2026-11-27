import { Injectable } from '@nestjs/common';
import { Feature } from '../../common/features';

/**
 * Self-hosted stand-in for Docmost's real EE license service.
 * Grants a fixed set of features unconditionally (no license key is
 * actually checked) so the self-built modules under `apps/server/src/self-hosted/**`
 * light up through the same entitlement pipeline the OSS code already has.
 * See AGENTS.md for the full list of what this unlocks and why.
 */
const SELF_HOSTED_FEATURES: string[] = [
  Feature.API_KEYS,
  Feature.DOCX_IMPORT,
  Feature.PDF_IMPORT,
  Feature.ATTACHMENT_INDEXING,
  Feature.AI,
  Feature.MCP,
];

@Injectable()
export class LicenseService {
  isValidEELicense(_licenseKey: string): boolean {
    return true;
  }

  hasFeature(_licenseKey: string, feature: string): boolean {
    return SELF_HOSTED_FEATURES.includes(feature);
  }

  getFeatures(_licenseKey: string): string[] {
    return [...SELF_HOSTED_FEATURES];
  }

  getLicenseType(_licenseKey: string): string {
    return 'self-hosted';
  }
}
