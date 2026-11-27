import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';

// Mirrors apps/client/src/ee/ai/types/ai.types.ts exactly — values are the
// wire contract the client's AI menu already sends.
export enum AiAction {
  IMPROVE_WRITING = 'improve_writing',
  FIX_SPELLING_GRAMMAR = 'fix_spelling_grammar',
  MAKE_SHORTER = 'make_shorter',
  MAKE_LONGER = 'make_longer',
  SIMPLIFY = 'simplify',
  CHANGE_TONE = 'change_tone',
  SUMMARIZE = 'summarize',
  EXPLAIN = 'explain',
  CONTINUE_WRITING = 'continue_writing',
  TRANSLATE = 'translate',
  CUSTOM = 'custom',
}

export class AiGenerateDto {
  @IsOptional()
  @IsEnum(AiAction)
  action?: AiAction;

  @IsString()
  @MaxLength(50000)
  content: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  prompt?: string;
}
