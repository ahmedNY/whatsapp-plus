import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { DEFAULT_PREFERRED_LANGUAGE } from './languages.js';
import {
  AI_PROVIDERS,
  getProviderDefinition,
  isValidProviderId,
  type AiProviderId,
  type AudioTransportMode,
} from './providers.js';

export type GeminiModelId =
  | 'gemini-3.5-transcribe'
  | 'gemini-3.5-flash-lite'
  | 'gemini-3.5-flash';

export interface AdvancedApiSettings {
  baseUrl: string;
  customModel: string;
  summaryModel: string;
  audioMode: AudioTransportMode;
  headersJson: string;
  organization: string;
}

export interface AppSettings {
  autoTranscribe: boolean;
  summarize: boolean;
  suppressVoiceNotifications: boolean;
  preferredLanguage: string;
  provider: AiProviderId;
  model: string;
  summaryProvider: AiProviderId | 'same';
  summaryModel: string;
  advancedApi: AdvancedApiSettings;
  cdpPort: number;
  autoStart: boolean;
  serviceEnabled: boolean;
}

export interface ProviderKeyStatus {
  hasKey: boolean;
  masked: string;
  envKey: string;
}

function resolveProjectRoot(): string {
  if (process.env.WHATSAPP_PLUS_ROOT) {
    return path.resolve(process.env.WHATSAPP_PLUS_ROOT);
  }
  const moduleDir = path.dirname(fileURLToPath(import.meta.url));
  return path.resolve(moduleDir, '..');
}

export const PROJECT_ROOT = resolveProjectRoot();

export function getDefaultDataDir(): string {
  const localAppData =
    process.env.LOCALAPPDATA ||
    path.join(process.env.USERPROFILE || process.cwd(), 'AppData', 'Local');
  return path.join(localAppData, 'WhatsAppPlus');
}

export function getUserEnvPath(dataDir = getDefaultDataDir()): string {
  return path.join(dataDir, '.env');
}

export function ensureUserEnvTemplate(dataDir = getDefaultDataDir()): string {
  const userEnv = getUserEnvPath(dataDir);
  if (!fs.existsSync(userEnv)) {
    fs.mkdirSync(dataDir, { recursive: true });
    const template = [
      '# WhatsApp Plus AI Provider API Keys',
      ...AI_PROVIDERS.map((p) => `${p.envKey}=`),
      '',
    ].join('\n');
    fs.writeFileSync(userEnv, template, 'utf8');
  }
  return userEnv;
}

export function loadEnv(
  envPath = path.join(PROJECT_ROOT, '.env'),
  dataDir = getDefaultDataDir()
): void {
  const userEnv = getUserEnvPath(dataDir);
  if (fs.existsSync(userEnv)) {
    dotenv.config({ path: userEnv, override: true });
  }
  for (const p of AI_PROVIDERS) {
    if (!process.env[p.envKey]?.trim()) {
      delete process.env[p.envKey];
    }
  }
  if (fs.existsSync(envPath)) {
    dotenv.config({ path: envPath, override: false });
  }
}

export function getDefaultAdvancedApiSettings(): AdvancedApiSettings {
  return {
    baseUrl: process.env.OPENAI_COMPATIBLE_BASE_URL?.trim() || '',
    customModel: '',
    summaryModel: '',
    audioMode: 'auto',
    headersJson: '',
    organization: '',
  };
}

export function getDefaultSettings(): AppSettings {
  const envProvider = process.env.WHATSAPP_PLUS_PROVIDER;
  const provider: AiProviderId = isValidProviderId(envProvider) ? envProvider : 'google';
  const def = getProviderDefinition(provider);
  const envModel = process.env.GEMINI_MODEL?.trim();
  const model = provider === 'google' && envModel ? envModel : def.defaultModel;

  return {
    autoTranscribe: true,
    summarize: false,
    suppressVoiceNotifications: false,
    preferredLanguage:
      process.env.WHATSAPP_PLUS_LANGUAGE?.trim() || DEFAULT_PREFERRED_LANGUAGE,
    provider,
    model,
    summaryProvider: 'same',
    summaryModel: '',
    advancedApi: getDefaultAdvancedApiSettings(),
    cdpPort: Number(process.env.WHATSAPP_PLUS_CDP_PORT) || 19222,
    autoStart: true,
    serviceEnabled: true,
  };
}

function normalizeAudioMode(raw: unknown): AudioTransportMode {
  return raw === 'whisper' || raw === 'multimodal' || raw === 'auto' ? raw : 'auto';
}

export class SettingsStore {
  public readonly dataDir: string;
  public readonly settingsPath: string;
  public readonly transcriptsPath: string;
  public readonly translationsPath: string;
  public readonly logPath: string;
  private settings: AppSettings;

  constructor(dataDir = getDefaultDataDir()) {
    this.dataDir = dataDir;
    this.settingsPath = path.join(dataDir, 'settings.json');
    this.transcriptsPath = path.join(dataDir, 'transcripts.json');
    this.translationsPath = path.join(dataDir, 'translations.json');
    this.logPath = path.join(dataDir, 'whatsapp-plus.log');
    fs.mkdirSync(this.dataDir, { recursive: true });
    this.settings = this.load();
  }

  private load(): AppSettings {
    const defaults = getDefaultSettings();
    try {
      if (!fs.existsSync(this.settingsPath)) {
        this.persist(defaults);
        return defaults;
      }
      const text = fs.readFileSync(this.settingsPath, 'utf8').replace(/^\uFEFF/, '');
      const raw = JSON.parse(text) as Partial<AppSettings>;
      const provider: AiProviderId = isValidProviderId(raw.provider)
        ? raw.provider
        : defaults.provider;
      const providerDef = getProviderDefinition(provider);
      const summaryProvider: AiProviderId | 'same' =
        raw.summaryProvider === 'same' || isValidProviderId(raw.summaryProvider)
          ? raw.summaryProvider
          : defaults.summaryProvider;

      const rawAdv = raw.advancedApi || ({} as Partial<AdvancedApiSettings>);
      const advancedApi: AdvancedApiSettings = {
        baseUrl: typeof rawAdv.baseUrl === 'string' ? rawAdv.baseUrl : defaults.advancedApi.baseUrl,
        customModel:
          typeof rawAdv.customModel === 'string'
            ? rawAdv.customModel
            : defaults.advancedApi.customModel,
        summaryModel:
          typeof rawAdv.summaryModel === 'string'
            ? rawAdv.summaryModel
            : defaults.advancedApi.summaryModel,
        audioMode: normalizeAudioMode(rawAdv.audioMode),
        headersJson:
          typeof rawAdv.headersJson === 'string'
            ? rawAdv.headersJson
            : defaults.advancedApi.headersJson,
        organization:
          typeof rawAdv.organization === 'string'
            ? rawAdv.organization
            : defaults.advancedApi.organization,
      };

      return {
        autoTranscribe: raw.autoTranscribe ?? defaults.autoTranscribe,
        summarize: raw.summarize ?? defaults.summarize,
        suppressVoiceNotifications:
          raw.suppressVoiceNotifications ?? defaults.suppressVoiceNotifications,
        preferredLanguage:
          typeof raw.preferredLanguage === 'string' && raw.preferredLanguage.trim()
            ? raw.preferredLanguage.trim()
            : defaults.preferredLanguage,
        provider,
        model:
          typeof raw.model === 'string' && raw.model.trim()
            ? raw.model.trim()
            : providerDef.defaultModel,
        summaryProvider,
        summaryModel: typeof raw.summaryModel === 'string' ? raw.summaryModel.trim() : '',
        advancedApi,
        cdpPort:
          typeof raw.cdpPort === 'number' && raw.cdpPort > 0 ? raw.cdpPort : defaults.cdpPort,
        autoStart: raw.autoStart ?? defaults.autoStart,
        serviceEnabled: raw.serviceEnabled ?? defaults.serviceEnabled,
      };
    } catch {
      return defaults;
    }
  }

  private persist(next: AppSettings): void {
    fs.mkdirSync(this.dataDir, { recursive: true });
    const tmp = `${this.settingsPath}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 6)}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(next, null, 2), 'utf8');
    fs.renameSync(tmp, this.settingsPath);
  }

  get(): AppSettings {
    return {
      ...this.settings,
      advancedApi: { ...this.settings.advancedApi },
    };
  }

  update(patch: Partial<AppSettings>): AppSettings {
    const nextAdvanced: AdvancedApiSettings = patch.advancedApi
      ? {
          ...this.settings.advancedApi,
          ...patch.advancedApi,
          audioMode: normalizeAudioMode(
            patch.advancedApi.audioMode ?? this.settings.advancedApi.audioMode
          ),
        }
      : { ...this.settings.advancedApi };

    const nextProvider: AiProviderId = isValidProviderId(patch.provider)
      ? patch.provider
      : this.settings.provider;

    const nextSummaryProvider: AiProviderId | 'same' =
      patch.summaryProvider === 'same' || isValidProviderId(patch.summaryProvider)
        ? patch.summaryProvider
        : this.settings.summaryProvider;

    this.settings = {
      ...this.settings,
      ...patch,
      provider: nextProvider,
      summaryProvider: nextSummaryProvider,
      advancedApi: nextAdvanced,
    };
    this.persist(this.settings);
    return this.get();
  }
}

export function getProviderApiKey(provider: AiProviderId): string {
  const def = getProviderDefinition(provider);
  const primary = process.env[def.envKey]?.trim();
  if (primary) return primary;
  if (def.envAliases) {
    for (const alias of def.envAliases) {
      const val = process.env[alias]?.trim();
      if (val) return val;
    }
  }
  return '';
}

export function getGeminiApiKey(): string {
  return getProviderApiKey('google');
}

export function maskApiKey(key: string): string {
  const k = key.trim();
  if (!k) return '';
  if (k.length <= 8) return '••••';
  return `${k.slice(0, 4)}••••${k.slice(-4)}`;
}

export function getAllProviderKeyStatus(): Record<AiProviderId, ProviderKeyStatus> {
  const out = {} as Record<AiProviderId, ProviderKeyStatus>;
  for (const p of AI_PROVIDERS) {
    const key = getProviderApiKey(p.id);
    out[p.id] = {
      hasKey: Boolean(key),
      masked: maskApiKey(key),
      envKey: p.envKey,
    };
  }
  return out;
}

export function saveProviderApiKey(
  provider: AiProviderId,
  apiKey: string,
  dataDir = getDefaultDataDir()
): string {
  const def = getProviderDefinition(provider);
  const envKey = def.envKey;
  const trimmed = apiKey.trim();
  const userEnv = getUserEnvPath(dataDir);
  fs.mkdirSync(dataDir, { recursive: true });

  let lines: string[] = [];
  if (fs.existsSync(userEnv)) {
    lines = fs.readFileSync(userEnv, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/);
  }
  const keyRegex = new RegExp(`^\\s*${envKey}\\s*=`);
  let replaced = false;
  const nextLines = lines
    .filter((line, idx) => idx < lines.length - 1 || line !== '')
    .map((line) => {
      if (keyRegex.test(line)) {
        replaced = true;
        return `${envKey}=${trimmed}`;
      }
      return line;
    });
  if (!replaced) {
    nextLines.push(`${envKey}=${trimmed}`);
  }
  fs.writeFileSync(userEnv, `${nextLines.join('\n')}\n`, 'utf8');

  if (trimmed) {
    process.env[envKey] = trimmed;
  } else {
    delete process.env[envKey];
  }
  return userEnv;
}

export function saveUserApiKey(apiKey: string, dataDir = getDefaultDataDir()): string {
  return saveProviderApiKey('google', apiKey, dataDir);
}
