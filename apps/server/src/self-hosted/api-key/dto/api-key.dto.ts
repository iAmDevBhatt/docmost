import {
  IsArray,
  IsDateString,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';
import { PaginationOptions } from '@docmost/db/pagination/pagination-options';

export class ListApiKeyDto extends PaginationOptions {}

export class CreateApiKeyDto {
  @IsString()
  @MaxLength(100)
  name: string;

  @IsDateString()
  expiresAt: string;

  @IsOptional()
  @IsArray()
  @IsIn(['read', 'write'], { each: true })
  scopes?: ('read' | 'write')[];
}

export class UpdateApiKeyDto {
  @IsUUID()
  apiKeyId: string;

  @IsString()
  @MaxLength(100)
  name: string;
}

export class RevokeApiKeyDto {
  @IsUUID()
  apiKeyId: string;
}
