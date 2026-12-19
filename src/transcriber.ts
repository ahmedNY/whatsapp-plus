import crypto from 'node:crypto';
import { createAnthropic } from '@ai-sdk/anthropic';
import { createDeepSeek } from '@ai-sdk/deepseek';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { createGroq } from '@ai-sdk/groq';
import { createMistral } from '@ai-sdk/mistral';
import { createOpenAI } from '@ai-sdk/openai';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import { createXai } from '@ai-sdk/xai';
import { generateText, transcribe as aiTranscribe } from 'ai';
import {
  getProviderApiKey,
  type AdvancedApiSettings,
  type AppSettings,
} from './config.js';
import {
  getProviderDefinition,
  type AiProviderId,
  type AudioTransportMode,
} from './providers.js';

export interface TranscribeRequest {
  messageId: string;
  audioBuffer: Buffer;
  mimeType?: string;
  provider?: AiProviderId;
  model: string;
  summarize?: boolean;
  summaryProvider?: AiProviderId | 'same';
  summaryModel?: string;
  advancedApi?: AdvancedApiSettings;
}

export interface TranscribeResult {
  transcript: string;
  summary?: string;
  audioSha256: string;
}

export interface SummarizeOptions {
  provider?: AiProviderId;
  model?: string;
  advancedApi?: AdvancedApiSettings;
}

export type GenerateTextLike = typeof generateText;
export type TranscribeAudioLike = typeof aiTranscribe;

const TRANSCRIPTION_PROMPT =
  'Transcribe this voice note verbatim in the exact spoken language(s) (including Arabic, English, or code-switching). ' +
  'Output only the transcription text with natural punctuation. Do not add timestamps, labels, translations, or commentary. ' +
  'If the audio contains no intelligible speech, output "[inaudible]".';

const TRANSCRIBE_AND_SUMMARIZE_PROMPT =
  'Listen to this voice note. Return ONLY valid JSON (no markdown fences) with exactly two string keys: ' +
  '"transcript" (verbatim transcription in the exact spoken language(s) with natural punctuation, or "[inaudible]") ' +
  'and "summary" (one concise sentence summarizing the key point in the same spoken language).';

const SUMMARIZE_TEXT_PROMPT =
  'Summarize the following voice-note transcript in one concise sentence in the exact same language(s) as the transcript. ' +
  'Output only the summary sentence with no extra labels or commentary:\n\n';

export function parseCustomHeaders(headersJson?: string): Record<string, string> | undefined {
  const raw = headersJson?.trim();
  if (!raw) return undefined;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return undefined;
    }
    const result: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (k.trim() && v !== undefined && v !== null) {
        result[k.trim()] = String(v);
      }
    }
    return Object.keys(result).length > 0 ? result : undefined;
  } catch {
    throw new Error('Advanced API Custom Headers must be valid JSON (e.g. {"X-Title":"WhatsApp Plus"})');
  }
}

export function isLocalBaseUrl(baseUrl?: string): boolean {
  const url = (baseUrl || '').trim().toLowerCase();
  return (
    url.startsWith('http://localhost') ||
    url.startsWith('http://127.0.0.1') ||
    url.startsWith('http://[::1]') ||
    url.startsWith('http://0.0.0.0')
  );
}

export function resolveEffectiveAudioMode(
  provider: AiProviderId,
  modelId: string,
  advancedApi?: AdvancedApiSettings
): 'whisper' | 'multimodal' {
  const configured: AudioTransportMode = advancedApi?.audioMode || 'auto';
  if (configured === 'whisper' || configured === 'multimodal') {
    return configured;
  }
  const def = getProviderDefinition(provider);
  if (def.audioMode === 'whisper') {
    if (/audio-preview/i.test(modelId)) return 'multimodal';
    return 'whisper';
  }
  if (def.audioMode === 'multimodal') {
    return 'multimodal';
  }
  // 'auto' for openai-compatible: use Whisper endpoint if model looks like STT/Whisper
  if (/whisper|transcribe|stt/i.test(modelId)) {
    return 'whisper';
  }
  return 'multimodal';
}

export class VoiceTranscriber {
  private readonly keyOverrides = new Map<AiProviderId, string>();
  private readonly generateTextImpl: GenerateTextLike;
  private readonly transcribeAudioImpl: TranscribeAudioLike;
  private readonly inFlight = new Map<string, Promise<TranscribeResult>>();
  private activeCount = 0;
  private readonly maxConcurrency = 2;
  private readonly queue: Array<() => void> = [];

  constructor(
    defaultGoogleApiKey = '',
    generateTextImpl: GenerateTextLike = generateText,
    transcribeAudioImpl: TranscribeAudioLike = aiTranscribe
  ) {
    if (defaultGoogleApiKey.trim()) {
      this.keyOverrides.set('google', defaultGoogleApiKey.trim());
    }
    this.generateTextImpl = generateTextImpl;
    this.transcribeAudioImpl = transcribeAudioImpl;
  }

  setApiKey(apiKey: string, provider: AiProviderId = 'google'): void {
    const trimmed = apiKey.trim();
    if (trimmed) {
      this.keyOverrides.set(provider, trimmed);
    } else {
      this.keyOverrides.delete(provider);
    }
  }

  private resolveApiKey(provider: AiProviderId, baseUrl?: string): string {
    const override = this.keyOverrides.get(provider);
    const key = override || getProviderApiKey(provider);
    if (key) return key;
    if (provider === 'openai-compatible' && isLocalBaseUrl(baseUrl)) {
      return 'no-key';
    }
    const def = getProviderDefinition(provider);
    throw new Error(`${def.envKey} is missing. Set it in WhatsApp Settings -> Chats -> Transcribe.`);
  }

  private createLanguageModel(
    provider: AiProviderId,
    modelId: string,
    advancedApi?: AdvancedApiSettings
  ) {
    const def = getProviderDefinition(provider);
    const customBase = advancedApi?.baseUrl?.trim() || undefined;
    const effectiveBase = customBase || def.defaultBaseUrl;
    const headers = parseCustomHeaders(advancedApi?.headersJson);
    const apiKey = this.resolveApiKey(provider, effectiveBase);

    switch (provider) {
      case 'google': {
        const google = createGoogleGenerativeAI({
          apiKey,
          baseURL: customBase,
          headers,
        });
        return google(modelId);
      }
      case 'openai': {
        const openai = createOpenAI({
          apiKey,
          baseURL: customBase,
          organization: advancedApi?.organization?.trim() || undefined,
          headers,
        });
        return openai.chat(modelId);
      }
      case 'groq': {
        const groq = createGroq({
          apiKey,
          baseURL: customBase,
          headers,
        });
        return groq(modelId);
      }
      case 'deepseek': {
        const deepseek = createDeepSeek({
          apiKey,
          baseURL: customBase,
          headers,
        });
        return deepseek(modelId);
      }
      case 'anthropic': {
        const anthropic = createAnthropic({
          apiKey,
          baseURL: customBase,
          headers,
        });
        return anthropic(modelId);
      }
      case 'mistral': {
        const mistral = createMistral({
          apiKey,
          baseURL: customBase,
          headers,
        });
        return mistral(modelId);
      }
      case 'xai': {
        const xai = createXai({
          apiKey,
          baseURL: customBase,
          headers,
        });
        return xai(modelId);
      }
      case 'openrouter': {
        const openrouter = createOpenAICompatible({
          name: 'openrouter',
          apiKey,
          baseURL: effectiveBase || 'https://openrouter.ai/api/v1',
          headers: {
            'HTTP-Referer': 'https://github.com/whatsapp-plus',
            'X-Title': 'WhatsApp Plus',
            ...headers,
          },
        });
        return openrouter.chatModel(modelId);
      }
      case 'openai-compatible': {
        const compat = createOpenAICompatible({
          name: 'openai-compatible',
          apiKey,
          baseURL: effectiveBase || 'https://api.openai.com/v1',
          headers,
        });
        return compat.chatModel(modelId);
      }
    }
  }

  private createTranscriptionModel(
    provider: AiProviderId,
    modelId: string,
    advancedApi?: AdvancedApiSettings
  ) {
    const def = getProviderDefinition(provider);
    const customBase = advancedApi?.baseUrl?.trim() || undefined;
    const effectiveBase = customBase || def.defaultBaseUrl;
    const headers = parseCustomHeaders(advancedApi?.headersJson);
    const apiKey = this.resolveApiKey(provider, effectiveBase);

    if (provider === 'groq') {
      const groq = createGroq({
        apiKey,
        baseURL: customBase,
        headers,
      });
      return groq.transcription(modelId);
    }

    const openai = createOpenAI({
      apiKey,
      baseURL: effectiveBase,
      organization: advancedApi?.organization?.trim() || undefined,
      headers,
    });
    return openai.transcription(modelId);
  }

  private async acquireSlot(): Promise<void> {
    if (this.activeCount < this.maxConcurrency) {
      this.activeCount += 1;
      return;
    }
    await new Promise<void>((resolve) => this.queue.push(resolve));
    this.activeCount += 1;
  }

  private releaseSlot(): void {
    this.activeCount = Math.max(0, this.activeCount - 1);
    const next = this.queue.shift();
    if (next) next();
  }

  async transcribe(req: TranscribeRequest): Promise<TranscribeResult> {
    const provider: AiProviderId = req.provider || 'google';
    const key = `${req.messageId}:${provider}:${req.summarize ? 'sum' : 'raw'}`;
    const existing = this.inFlight.get(key);
    if (existing) return existing;

    const promise = this.runWithSlot(req).finally(() => {
      this.inFlight.delete(key);
    });
    this.inFlight.set(key, promise);
    return promise;
  }

  async summarizeText(
    transcript: string,
    modelOrOpts?: string | SummarizeOptions
  ): Promise<string> {
    const opts: SummarizeOptions =
      typeof modelOrOpts === 'string'
        ? { provider: 'google', model: modelOrOpts }
        : modelOrOpts || {};

    const provider: AiProviderId = opts.provider || 'google';
    const def = getProviderDefinition(provider);
    const clean = transcript.trim();
    if (!clean || clean === '[inaudible]') return clean || '[inaudible]';

    let summaryModel =
      opts.advancedApi?.summaryModel?.trim() || opts.model?.trim() || def.defaultSummaryModel;
    if (provider === 'google' && summaryModel === 'gemini-3.5-transcribe') {
      summaryModel = 'gemini-3.5-flash-lite';
    }
    if (
      (provider === 'openai' || provider === 'groq') &&
      /whisper|transcribe/i.test(summaryModel)
    ) {
      summaryModel = def.defaultSummaryModel;
    }

    await this.acquireSlot();
    try {
      const model = this.createLanguageModel(provider, summaryModel, opts.advancedApi);
      const result = await this.callWithRetry(() =>
        this.generateTextImpl({
          model,
          messages: [{ role: 'user', content: `${SUMMARIZE_TEXT_PROMPT}${clean}` }],
        })
      );
      return result.text.trim();
    } finally {
      this.releaseSlot();
    }
  }

  async translateText(
    text: string,
    targetLanguage: string,
    modelOrOpts?: string | SummarizeOptions
  ): Promise<string> {
    const opts: SummarizeOptions =
      typeof modelOrOpts === 'string'
        ? { provider: 'google', model: modelOrOpts }
        : modelOrOpts || {};

    const provider: AiProviderId = opts.provider || 'google';
    const def = getProviderDefinition(provider);
    const clean = text.trim();
    if (!clean) return '';

    let textModel =
      opts.advancedApi?.summaryModel?.trim() || opts.model?.trim() || def.defaultSummaryModel;
    if (provider === 'google' && textModel === 'gemini-3.5-transcribe') {
      textModel = 'gemini-3.5-flash-lite';
    }
    if (
      (provider === 'openai' || provider === 'groq') &&
      /whisper|transcribe/i.test(textModel)
    ) {
      textModel = def.defaultSummaryModel;
    }

    const prompt =
      `Translate the following WhatsApp message accurately and naturally into ${targetLanguage}. ` +
      `Preserve tone, meaning, emojis, and line breaks. ` +
      `Output ONLY the translated text with no extra labels, quotes, or commentary:\n\n${clean}`;

    await this.acquireSlot();
    try {
      const model = this.createLanguageModel(provider, textModel, opts.advancedApi);
      const result = await this.callWithRetry(() =>
        this.generateTextImpl({
          model,
          messages: [{ role: 'user', content: prompt }],
        })
      );
      return result.text.trim();
    } finally {
      this.releaseSlot();
    }
  }

  private async callWithRetry<T>(fn: () => Promise<T>): Promise<T> {
    let lastErr: unknown;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        return await fn();
      } catch (err) {
        lastErr = err;
        const msg = err instanceof Error ? err.message : String(err);
        // Do not retry configuration/auth/unsupported errors
        if (/is missing|valid JSON|text-only/i.test(msg)) {
          throw err instanceof Error ? err : new Error(msg);
        }
        if (attempt < 2) {
          await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
        }
      }
    }
    throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
  }

  private async runWithSlot(req: TranscribeRequest): Promise<TranscribeResult> {
    const provider: AiProviderId = req.provider || 'google';
    const def = getProviderDefinition(provider);
    const modelId = req.advancedApi?.customModel?.trim() || req.model || def.defaultModel;
    const hasCustomBase = Boolean(req.advancedApi?.baseUrl?.trim());

    if (!def.supportsAudio && !hasCustomBase) {
      throw new Error(
        `${def.label} is text-only and does not transcribe raw audio directly. ` +
          `Choose Google Gemini, OpenAI, Groq, Mistral, OpenRouter, or OpenAI-Compatible for Transcription, ` +
          `and select ${def.label} as your Summary Provider.`
      );
    }

    const audioSha256 = crypto.createHash('sha256').update(req.audioBuffer).digest('hex');
    const mediaType = normalizeAudioMimeType(req.mimeType);
    const audioMode = resolveEffectiveAudioMode(provider, modelId, req.advancedApi);

    const summaryProvider: AiProviderId =
      req.summaryProvider && req.summaryProvider !== 'same' ? req.summaryProvider : provider;
    const useSeparateSummary = summaryProvider !== provider;

    // 1-shot JSON transcribe+summarize is supported on multimodal providers when using the same provider
    const canOneShotSummarize = Boolean(
      req.summarize &&
        !useSeparateSummary &&
        audioMode === 'multimodal' &&
        !(provider === 'google' && modelId === 'gemini-3.5-transcribe')
    );

    let transcript = '[inaudible]';
    let summary: string | undefined;

    await this.acquireSlot();
    try {
      if (audioMode === 'whisper') {
        const transcriptionModel = this.createTranscriptionModel(provider, modelId, req.advancedApi);
        const result = await this.callWithRetry(() =>
          this.transcribeAudioImpl({
            model: transcriptionModel,
            audio: req.audioBuffer,
          })
        );
        transcript = result.text.trim() || '[inaudible]';
      } else {
        const prompt = canOneShotSummarize ? TRANSCRIBE_AND_SUMMARIZE_PROMPT : TRANSCRIPTION_PROMPT;
        const languageModel = this.createLanguageModel(provider, modelId, req.advancedApi);
        const result = await this.callWithRetry(() =>
          this.generateTextImpl({
            model: languageModel,
            messages: [
              {
                role: 'user',
                content: [
                  { type: 'text', text: prompt },
                  {
                    type: 'file',
                    data: req.audioBuffer,
                    mediaType,
                  },
                ],
              },
            ],
          })
        );

        const rawText = result.text.trim();
        if (canOneShotSummarize) {
          const parsed = tryParseTranscriptJson(rawText);
          if (parsed) {
            transcript = parsed.transcript || '[inaudible]';
            summary = parsed.summary || undefined;
          } else {
            transcript = rawText || '[inaudible]';
          }
        } else {
          transcript = rawText || '[inaudible]';
        }
      }
    } finally {
      this.releaseSlot();
    }

    if (req.summarize && !summary && transcript !== '[inaudible]') {
      const summaryDef = getProviderDefinition(summaryProvider);
      const chosenSummaryModel =
        (useSeparateSummary ? req.summaryModel?.trim() : req.summaryModel?.trim() || modelId) ||
        summaryDef.defaultSummaryModel;

      summary = await this.summarizeText(transcript, {
        provider: summaryProvider,
        model: chosenSummaryModel,
        advancedApi: useSeparateSummary ? undefined : req.advancedApi,
      });
    }

    return { transcript, summary, audioSha256 };
  }
}

export function buildTranscribeRequestFromSettings(
  settings: AppSettings,
  base: { messageId: string; audioBuffer: Buffer; mimeType?: string }
): TranscribeRequest {
  return {
    messageId: base.messageId,
    audioBuffer: base.audioBuffer,
    mimeType: base.mimeType,
    provider: settings.provider,
    model: settings.model,
    summarize: settings.summarize,
    summaryProvider: settings.summaryProvider,
    summaryModel: settings.summaryModel,
    advancedApi: settings.advancedApi,
  };
}

export function buildSummarizeOptionsFromSettings(settings: AppSettings): SummarizeOptions {
  const provider: AiProviderId =
    settings.summaryProvider !== 'same' ? settings.summaryProvider : settings.provider;
  const def = getProviderDefinition(provider);
  const useSame = settings.summaryProvider === 'same';
  const model =
    settings.summaryModel.trim() ||
    (useSame ? settings.advancedApi.summaryModel.trim() || settings.model : def.defaultSummaryModel);

  return {
    provider,
    model,
    advancedApi: useSame ? settings.advancedApi : undefined,
  };
}

export function tryParseTranscriptJson(
  raw: string
): { transcript: string; summary?: string } | null {
  const stripped = raw
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  try {
    const obj = JSON.parse(stripped) as { transcript?: unknown; summary?: unknown };
    if (obj && typeof obj.transcript === 'string') {
      return {
        transcript: obj.transcript.trim(),
        summary: typeof obj.summary === 'string' ? obj.summary.trim() : undefined,
      };
    }
  } catch {
    // Fall back to plain text
  }
  return null;
}

export function normalizeAudioMimeType(raw?: string): string {
  if (!raw) return 'audio/ogg';
  const clean = raw.split(';')[0].trim().toLowerCase();
  if (clean.startsWith('audio/')) return clean;
  if (clean === 'application/ogg') return 'audio/ogg';
  return 'audio/ogg';
}
