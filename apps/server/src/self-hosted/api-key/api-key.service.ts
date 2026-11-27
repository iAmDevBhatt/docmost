import {
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ApiKeyRepo } from './api-key.repo';
import { TokenService } from '../../core/auth/services/token.service';
import { UserRepo } from '@docmost/db/repos/user/user.repo';
import { WorkspaceRepo } from '@docmost/db/repos/workspace/workspace.repo';
import { JwtApiKeyPayload } from '../../core/auth/dto/jwt-payload';
import { User, Workspace } from '@docmost/db/types/entity.types';
import { PaginationOptions } from '@docmost/db/pagination/pagination-options';
import { isUserDisabled } from '../../common/helpers';

export type ApiKeyScope = 'read' | 'write';

@Injectable()
export class ApiKeyService {
  constructor(
    private readonly apiKeyRepo: ApiKeyRepo,
    private readonly tokenService: TokenService,
    private readonly userRepo: UserRepo,
    private readonly workspaceRepo: WorkspaceRepo,
  ) {}

  /**
   * Called by JwtStrategy.validateApiKey() for every request bearing an
   * `type: 'api_key'` JWT. Must return `{ user, workspace, apiKey }` —
   * JwtAuthGuard reads `apiKey.scopes` afterward to enforce read/write access.
   */
  async validateApiKey(payload: JwtApiKeyPayload) {
    const apiKey = await this.apiKeyRepo.findById(
      payload.apiKeyId,
      payload.workspaceId,
    );

    if (!apiKey) {
      throw new UnauthorizedException('API key not found or revoked');
    }

    if (apiKey.expiresAt && apiKey.expiresAt.getTime() < Date.now()) {
      throw new UnauthorizedException('API key has expired');
    }

    const [user, workspace] = await Promise.all([
      this.userRepo.findById(payload.sub, payload.workspaceId),
      this.workspaceRepo.findById(payload.workspaceId),
    ]);

    if (!user || isUserDisabled(user) || !workspace) {
      throw new UnauthorizedException();
    }

    // fire-and-forget; auth should not fail if this write hiccups
    this.apiKeyRepo.updateLastUsedAt(apiKey.id).catch(() => undefined);

    return {
      user,
      workspace,
      apiKey: { id: apiKey.id, scopes: (apiKey.scopes as ApiKeyScope[]) ?? [] },
    };
  }

  async listApiKeys(
    workspaceId: string,
    pagination: PaginationOptions,
    opts: { adminView?: boolean; creatorId?: string },
  ) {
    return this.apiKeyRepo.findMany(workspaceId, pagination, opts);
  }

  async createApiKey(
    user: User,
    workspace: Workspace,
    dto: { name: string; expiresAt: string; scopes?: ApiKeyScope[] },
  ) {
    const expiresAt = new Date(dto.expiresAt);
    const expiresInSeconds = Math.max(
      1,
      Math.floor((expiresAt.getTime() - Date.now()) / 1000),
    );

    const apiKey = await this.apiKeyRepo.insert({
      name: dto.name,
      creatorId: user.id,
      workspaceId: workspace.id,
      expiresAt,
      scopes: dto.scopes?.length ? dto.scopes : ['read', 'write'],
    });

    const token = await this.tokenService.generateApiToken({
      apiKeyId: apiKey.id,
      user,
      workspaceId: workspace.id,
      expiresIn: expiresInSeconds,
    });

    return { ...apiKey, token, creator: { id: user.id, name: user.name, avatarUrl: user.avatarUrl } };
  }

  async updateApiKey(
    apiKeyId: string,
    workspaceId: string,
    name: string,
  ) {
    const existing = await this.apiKeyRepo.findById(apiKeyId, workspaceId);
    if (!existing) {
      throw new NotFoundException('API key not found');
    }
    return this.apiKeyRepo.updateName(apiKeyId, name);
  }

  async revokeApiKey(apiKeyId: string, workspaceId: string) {
    const existing = await this.apiKeyRepo.findById(apiKeyId, workspaceId);
    if (!existing) {
      throw new NotFoundException('API key not found');
    }
    await this.apiKeyRepo.revoke(apiKeyId);
  }
}
