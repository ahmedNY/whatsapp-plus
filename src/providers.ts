export type AiProviderId =
  | 'google'
  | 'openai'
  | 'groq'
  | 'deepseek'
  | 'anthropic'
  | 'mistral'
  | 'xai'
  | 'openrouter'
  | 'openai-compatible';

export type AudioTransportMode = 'auto' | 'whisper' | 'multimodal';

export interface ProviderModelOption {
  id: string;
  label: string;
}

export interface ProviderDefinition {
  id: AiProviderId;
  label: string;
  envKey: string;
  envAliases?: string[];
  supportsAudio: boolean;
  audioMode: AudioTransportMode;
  defaultBaseUrl?: string;
  defaultModel: string;
  defaultSummaryModel: string;
  audioModels: ProviderModelOption[];
  summaryModels: ProviderModelOption[];
  note?: string;
}

export const AI_PROVIDERS: ProviderDefinition[] = [
  {
    id: 'google',
    label: 'Google Gemini',
    envKey: 'GEMINI_API_KEY',
    envAliases: ['GOOGLE_GENERATIVE_AI_API_KEY'],
    supportsAudio: true,
    audioMode: 'multimodal',
    defaultModel: 'gemini-3.5-transcribe',
    defaultSummaryModel: 'gemini-3.5-flash-lite',
    audioModels: [
      { id: 'gemini-3.5-transcribe', label: 'gemini-3.5-transcribe (Fast & Accurate)' },
      { id: 'gemini-3.5-flash-lite', label: 'gemini-3.5-flash-lite (Cheapest)' },
      { id: 'gemini-3.5-flash', label: 'gemini-3.5-flash (General)' },
    ],
    summaryModels: [
      { id: 'gemini-3.5-flash-lite', label: 'gemini-3.5-flash-lite (Cheapest)' },
      { id: 'gemini-3.5-flash', label: 'gemini-3.5-flash (General)' },
    ],
  },
  {
    id: 'openai',
    label: 'OpenAI',
    envKey: 'OPENAI_API_KEY',
    supportsAudio: true,
    audioMode: 'whisper',
    defaultBaseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini-transcribe',
    defaultSummaryModel: 'gpt-4.1-mini',
    audioModels: [
      { id: 'gpt-4o-mini-transcribe', label: 'gpt-4o-mini-transcribe (Fast & Cheap)' },
      { id: 'gpt-4o-transcribe', label: 'gpt-4o-transcribe (Highest Accuracy)' },
      { id: 'whisper-1', label: 'whisper-1 (Classic Whisper)' },
    ],
    summaryModels: [
      { id: 'gpt-4.1-mini', label: 'gpt-4.1-mini' },
      { id: 'gpt-4.1-nano', label: 'gpt-4.1-nano (Cheapest)' },
      { id: 'gpt-4o-mini', label: 'gpt-4o-mini' },
    ],
  },
  {
    id: 'groq',
    label: 'Groq',
    envKey: 'GROQ_API_KEY',
    supportsAudio: true,
    audioMode: 'whisper',
    defaultBaseUrl: 'https://api.groq.com/openai/v1',
    defaultModel: 'whisper-large-v3-turbo',
    defaultSummaryModel: 'llama-3.3-70b-versatile',
    audioModels: [
      { id: 'whisper-large-v3-turbo', label: 'whisper-large-v3-turbo (Ultra-Fast & Cheap)' },
      { id: 'whisper-large-v3', label: 'whisper-large-v3 (High Accuracy)' },
    ],
    summaryModels: [
      { id: 'llama-3.3-70b-versatile', label: 'llama-3.3-70b-versatile' },
      { id: 'llama-3.1-8b-instant', label: 'llama-3.1-8b-instant (Fastest)' },
    ],
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    envKey: 'DEEPSEEK_API_KEY',
    supportsAudio: false,
    audioMode: 'multimodal',
    defaultBaseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-chat',
    defaultSummaryModel: 'deepseek-chat',
    audioModels: [
      { id: 'deepseek-chat', label: 'deepseek-chat (V3 — Summary / Gateway)' },
      { id: 'deepseek-reasoner', label: 'deepseek-reasoner (R1 — Summary / Gateway)' },
    ],
    summaryModels: [
      { id: 'deepseek-chat', label: 'deepseek-chat (V3)' },
      { id: 'deepseek-reasoner', label: 'deepseek-reasoner (R1)' },
    ],
    note: 'DeepSeek API is text-only: select it as Summary Provider (with Gemini/OpenAI/Groq for audio), or pair with an OpenAI-compatible audio gateway in Advanced settings.',
  },
  {
    id: 'anthropic',
    label: 'Anthropic Claude',
    envKey: 'ANTHROPIC_API_KEY',
    supportsAudio: false,
    audioMode: 'multimodal',
    defaultModel: 'claude-haiku-4-5',
    defaultSummaryModel: 'claude-haiku-4-5',
    audioModels: [
      { id: 'claude-haiku-4-5', label: 'claude-haiku-4-5 (Summary)' },
      { id: 'claude-sonnet-4-5', label: 'claude-sonnet-4-5 (Summary)' },
    ],
    summaryModels: [
      { id: 'claude-haiku-4-5', label: 'claude-haiku-4-5 (Fast & Cheap)' },
      { id: 'claude-sonnet-4-5', label: 'claude-sonnet-4-5 (Best Quality)' },
    ],
    note: 'Claude API is text-only: best used as Summary Provider alongside an audio-capable transcription provider.',
  },
  {
    id: 'mistral',
    label: 'Mistral',
    envKey: 'MISTRAL_API_KEY',
    supportsAudio: true,
    audioMode: 'multimodal',
    defaultBaseUrl: 'https://api.mistral.ai/v1',
    defaultModel: 'voxtral-mini-latest',
    defaultSummaryModel: 'mistral-small-latest',
    audioModels: [
      { id: 'voxtral-mini-latest', label: 'voxtral-mini-latest (Audio STT)' },
      { id: 'voxtral-small-latest', label: 'voxtral-small-latest (Audio STT)' },
    ],
    summaryModels: [
      { id: 'mistral-small-latest', label: 'mistral-small-latest' },
      { id: 'mistral-medium-latest', label: 'mistral-medium-latest' },
    ],
  },
  {
    id: 'xai',
    label: 'xAI Grok',
    envKey: 'XAI_API_KEY',
    supportsAudio: false,
    audioMode: 'multimodal',
    defaultBaseUrl: 'https://api.x.ai/v1',
    defaultModel: 'grok-3-mini',
    defaultSummaryModel: 'grok-3-mini',
    audioModels: [
      { id: 'grok-3-mini', label: 'grok-3-mini (Summary)' },
      { id: 'grok-3', label: 'grok-3 (Summary)' },
    ],
    summaryModels: [
      { id: 'grok-3-mini', label: 'grok-3-mini (Fast)' },
      { id: 'grok-3', label: 'grok-3' },
    ],
    note: 'xAI Grok API is text-only: best used as Summary Provider alongside an audio-capable transcription provider.',
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    envKey: 'OPENROUTER_API_KEY',
    supportsAudio: true,
    audioMode: 'multimodal',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'google/gemini-2.5-flash',
    defaultSummaryModel: 'deepseek/deepseek-chat-v3-0324',
    audioModels: [
      { id: 'google/gemini-2.5-flash', label: 'google/gemini-2.5-flash (Audio + Text)' },
      { id: 'openai/gpt-4o-audio-preview', label: 'openai/gpt-4o-audio-preview' },
    ],
    summaryModels: [
      { id: 'deepseek/deepseek-chat-v3-0324', label: 'deepseek/deepseek-chat-v3-0324' },
      { id: 'google/gemini-2.5-flash', label: 'google/gemini-2.5-flash' },
      { id: 'anthropic/claude-haiku-4.5', label: 'anthropic/claude-haiku-4.5' },
    ],
  },
  {
    id: 'openai-compatible',
    label: 'OpenAI-Compatible (Custom)',
    envKey: 'OPENAI_COMPATIBLE_API_KEY',
    supportsAudio: true,
    audioMode: 'auto',
    defaultBaseUrl: 'https://api.openai.com/v1',
    defaultModel: 'whisper-1',
    defaultSummaryModel: 'gpt-4o-mini',
    audioModels: [
      { id: 'whisper-1', label: 'whisper-1 (Whisper /audio/transcriptions)' },
      { id: 'gpt-4o-mini-transcribe', label: 'gpt-4o-mini-transcribe' },
      { id: 'whisper-large-v3-turbo', label: 'whisper-large-v3-turbo' },
    ],
    summaryModels: [
      { id: 'gpt-4o-mini', label: 'gpt-4o-mini' },
      { id: 'deepseek-chat', label: 'deepseek-chat' },
    ],
    note: 'Configure Base URL, Custom Model ID, Audio Mode, and Custom Headers in Advanced API Settings below (works with LiteLLM, Ollama, Faster-Whisper, LocalAI, Azure, etc.).',
  },
];

export const PROVIDER_MAP: Record<AiProviderId, ProviderDefinition> = Object.fromEntries(
  AI_PROVIDERS.map((p) => [p.id, p])
) as Record<AiProviderId, ProviderDefinition>;

export function isValidProviderId(val: unknown): val is AiProviderId {
  return typeof val === 'string' && val in PROVIDER_MAP;
}

export function getProviderDefinition(id: AiProviderId): ProviderDefinition {
  return PROVIDER_MAP[id] || PROVIDER_MAP.google;
}
