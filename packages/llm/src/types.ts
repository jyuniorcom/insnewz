export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
  cacheCreationInputTokens: number;
  cacheReadInputTokens: number;
}

export interface LlmResult<T> {
  value: T;
  model: string;
  usage: TokenUsage;
  stopReason: string | null;
}

export const MODELS = {
  filter: 'claude-haiku-4-5',
  analyzer: 'claude-sonnet-4-6',
  analyzerPro: 'claude-opus-4-7',
} as const;

export type ModelId = (typeof MODELS)[keyof typeof MODELS] | (string & {});
