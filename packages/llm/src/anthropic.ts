import Anthropic from '@anthropic-ai/sdk';
import type { z } from 'zod';
import { zodToJsonSchema } from 'zod-to-json-schema';
import type { LlmResult, ModelId } from './types.ts';

// Thin wrapper on @anthropic-ai/sdk. Adds:
//   * prompt-cache helper for the system prompt (tech-stack §8 #1)
//   * Zod-typed structured outputs via tool_choice forcing a single tool
//   * normalized TokenUsage with cache_creation/cache_read split
//
// LiteLLM proxy support (cloud) lands in Phase 1 — see PHASE_1_PLAN.md.

export interface AnthropicClientOptions {
  apiKey?: string;
  baseURL?: string; // set to LiteLLM proxy URL in cloud edition
}

export function createAnthropic(opts: AnthropicClientOptions = {}): Anthropic {
  const apiKey = opts.apiKey ?? process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new Error('ANTHROPIC_API_KEY (or per-tenant key) is required');
  return new Anthropic({ apiKey, baseURL: opts.baseURL });
}

export interface CachedSystemBlock {
  type: 'text';
  text: string;
  cache_control: { type: 'ephemeral' };
}

// Build a single system block marked for prompt caching. Pass an array of these
// when you want multiple cache breakpoints — Anthropic supports up to 4.
export function cachedSystem(text: string): CachedSystemBlock {
  return { type: 'text', text, cache_control: { type: 'ephemeral' } };
}

export interface StructuredCallArgs<T> {
  client: Anthropic;
  model: ModelId;
  system: string | CachedSystemBlock | CachedSystemBlock[];
  messages: Anthropic.MessageParam[];
  schema: z.ZodType<T>;
  toolName: string;
  toolDescription?: string;
  maxTokens?: number;
  temperature?: number;
}

// Forces a tool call whose input_schema = your Zod schema. Returns the parsed
// tool input. Use this for filter/analyzer agents.
export async function structuredCall<T>(args: StructuredCallArgs<T>): Promise<LlmResult<T>> {
  const {
    client,
    model,
    system,
    messages,
    schema,
    toolName,
    toolDescription = 'Return the structured result.',
    maxTokens = 2048,
    temperature = 0,
  } = args;

  const inputSchema = zodToJsonSchema(schema, { target: 'openApi3' }) as Record<string, unknown>;
  // Anthropic tool input_schema must be a JSON Schema *object* type.
  if (inputSchema.type !== 'object') {
    throw new Error('structuredCall schema must be a Zod object at the top level');
  }

  const resp = await client.messages.create({
    model,
    max_tokens: maxTokens,
    temperature,
    system: normalizeSystem(system),
    messages,
    tools: [
      {
        name: toolName,
        description: toolDescription,
        input_schema: inputSchema as Anthropic.Tool.InputSchema,
      },
    ],
    tool_choice: { type: 'tool', name: toolName },
  });

  const toolUse = resp.content.find((b) => b.type === 'tool_use');
  if (!toolUse || toolUse.type !== 'tool_use') {
    throw new Error(`expected tool_use response, got stop_reason=${resp.stop_reason}`);
  }
  const parsed = schema.parse(toolUse.input);

  return {
    value: parsed,
    model: resp.model,
    stopReason: resp.stop_reason,
    usage: {
      inputTokens: resp.usage.input_tokens,
      outputTokens: resp.usage.output_tokens,
      cacheCreationInputTokens: resp.usage.cache_creation_input_tokens ?? 0,
      cacheReadInputTokens: resp.usage.cache_read_input_tokens ?? 0,
    },
  };
}

function normalizeSystem(
  s: string | CachedSystemBlock | CachedSystemBlock[],
): string | CachedSystemBlock[] {
  if (typeof s === 'string') return s;
  return Array.isArray(s) ? s : [s];
}
