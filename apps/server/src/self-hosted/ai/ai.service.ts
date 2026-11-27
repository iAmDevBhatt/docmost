import { BadRequestException, Injectable } from '@nestjs/common';
import { Workspace } from '@docmost/db/types/entity.types';
import { AiAction, AiGenerateDto } from './dto/ai-generate.dto';

interface ChatMessage {
  role: 'system' | 'user';
  content: string;
}

interface ProviderConfig {
  baseUrl: string;
  model: string;
}

/**
 * Fills the `/ai/generate` + `/ai/generate/stream` backend the client's AI
 * editor menu already fully expects (apps/client/src/ee/ai/**) — upstream has
 * zero server implementation for this at all. Talks to a self-hosted
 * Ollama/llama.cpp endpoint via the OpenAI-compatible chat-completions format,
 * configured per-workspace (see AGENTS.md, section 4, for why: Docmost and the
 * LLM server don't run on the same box here, so this is never hardcoded to
 * localhost).
 */
@Injectable()
export class AiService {
  getProviderConfig(workspace: Workspace): ProviderConfig {
    const settings = (workspace.settings as any)?.ai ?? {};
    const baseUrl = settings.providerBaseUrl as string | undefined;
    const model = settings.providerModel as string | undefined;

    if (!baseUrl || !model) {
      throw new BadRequestException(
        'AI provider is not configured. Set a base URL and model in AI settings.',
      );
    }

    return { baseUrl: baseUrl.replace(/\/+$/, ''), model };
  }

  buildMessages(dto: AiGenerateDto): ChatMessage[] {
    const system =
      'You are a writing assistant embedded in a document editor. ' +
      'Respond only with the requested Markdown content — no preamble, no ' +
      'explanations, no code fences around the whole response.';

    const instruction = this.buildInstruction(dto);

    return [
      { role: 'system', content: system },
      {
        role: 'user',
        content: `${instruction}\n\n---\n${dto.content}`,
      },
    ];
  }

  private buildInstruction(dto: AiGenerateDto): string {
    switch (dto.action) {
      case AiAction.IMPROVE_WRITING:
        return 'Improve the writing quality of the following text, keeping its meaning and length similar.';
      case AiAction.FIX_SPELLING_GRAMMAR:
        return 'Fix any spelling and grammar mistakes in the following text, changing nothing else.';
      case AiAction.MAKE_SHORTER:
        return 'Make the following text more concise, preserving its key meaning.';
      case AiAction.MAKE_LONGER:
        return 'Expand the following text with more detail, preserving its meaning and tone.';
      case AiAction.SIMPLIFY:
        return 'Simplify the following text so it is easier to understand.';
      case AiAction.CHANGE_TONE:
        return `Rewrite the following text in a ${dto.prompt || 'neutral'} tone.`;
      case AiAction.SUMMARIZE:
        return 'Summarize the following text concisely.';
      case AiAction.EXPLAIN:
        return 'Explain the following text in clear, simple terms.';
      case AiAction.CONTINUE_WRITING:
        return 'Continue writing from where the following text leaves off, matching its tone and style.';
      case AiAction.TRANSLATE:
        return `Translate the following text to ${dto.prompt || 'English'}.`;
      case AiAction.CUSTOM:
        return dto.prompt || 'Respond to the following text.';
      default:
        return dto.prompt || 'Respond to the following text.';
    }
  }

  async generate(
    dto: AiGenerateDto,
    workspace: Workspace,
  ): Promise<{ content: string }> {
    const provider = this.getProviderConfig(workspace);
    const res = await fetch(`${provider.baseUrl}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: provider.model,
        messages: this.buildMessages(dto),
        stream: false,
      }),
    });

    if (!res.ok) {
      throw new BadRequestException(
        `AI provider request failed: ${res.status} ${res.statusText}`,
      );
    }

    const data = await res.json();
    const content = data?.choices?.[0]?.message?.content ?? '';
    return { content };
  }

  async *streamGenerate(
    dto: AiGenerateDto,
    workspace: Workspace,
  ): AsyncGenerator<string> {
    const provider = this.getProviderConfig(workspace);
    const res = await fetch(`${provider.baseUrl}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: provider.model,
        messages: this.buildMessages(dto),
        stream: true,
      }),
    });

    if (!res.ok || !res.body) {
      throw new BadRequestException(
        `AI provider request failed: ${res.status} ${res.statusText}`,
      );
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const line of lines) {
        if (!line.startsWith('data: ')) continue;
        const payload = line.slice(6).trim();
        if (payload === '[DONE]') return;

        try {
          const parsed = JSON.parse(payload);
          const delta = parsed?.choices?.[0]?.delta?.content;
          if (delta) yield delta;
        } catch {
          // skip malformed SSE lines from the upstream provider
        }
      }
    }
  }
}
