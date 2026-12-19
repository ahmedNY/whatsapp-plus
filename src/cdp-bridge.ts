import CDP from 'chrome-remote-interface';
import fs from 'node:fs';
import path from 'node:path';
import { TranslationCache, type TranscriptCache } from './cache.js';
import {
  getAllProviderKeyStatus,
  getProviderApiKey,
  maskApiKey,
  PROJECT_ROOT,
  saveProviderApiKey,
  type AppSettings,
  type SettingsStore,
} from './config.js';
import { SUPPORTED_LANGUAGES } from './languages.js';
import { AI_PROVIDERS, getProviderDefinition, isValidProviderId, type AiProviderId } from './providers.js';
import { getWhatsAppCdpStatus, restartWhatsAppDesktop, setAutoStart } from './installer.js';
import type { Logger } from './logger.js';
import { showWindowsToast } from './notifier.js';
import {
  buildSummarizeOptionsFromSettings,
  buildTranscribeRequestFromSettings,
  type VoiceTranscriber,
} from './transcriber.js';

interface BridgePayload {
  type:
    | 'transcribe-request'
    | 'summarize-request'
    | 'translate-request'
    | 'update-settings'
    | 'save-api-key'
    | 'native-notify-fallback'
    | 'log'
    | 'ready';
  messageId?: string;
  chatId?: string;
  senderName?: string;
  audioBase64?: string;
  mimeType?: string;
  isNewIncoming?: boolean;
  transcript?: string;
  summary?: string;
  text?: string;
  targetLanguage?: string;
  settings?: Partial<AppSettings>;
  provider?: AiProviderId;
  apiKey?: string;
  level?: string;
  message?: string;
}

export class WhatsAppCdpBridge {
  private readonly store: SettingsStore;
  private readonly cache: TranscriptCache;
  private readonly translationCache: TranslationCache;
  private readonly transcriber: VoiceTranscriber;
  private readonly logger: Logger;
  private readonly onConnectionChange: (connected: boolean, detail?: string) => void;
  private readonly onSettingsSynced?: (next: AppSettings) => void;

  private client: CDP.Client | null = null;
  private running = false;
  private pollTimer: NodeJS.Timeout | null = null;
  private connecting = false;
  private relaunchedPids = new Set<number>();
  private readonly activeTranscriptions = new Map<string, Promise<void>>();
  private readonly activeTranslations = new Map<string, Promise<void>>();
  private readonly notifiedIds = new Set<string>();

  constructor(opts: {
    store: SettingsStore;
    cache: TranscriptCache;
    translationCache?: TranslationCache;
    transcriber: VoiceTranscriber;
    logger: Logger;
    onConnectionChange: (connected: boolean, detail?: string) => void;
    onSettingsSynced?: (next: AppSettings) => void;
  }) {
    this.store = opts.store;
    this.cache = opts.cache;
    this.translationCache =
      opts.translationCache || new TranslationCache(opts.store.translationsPath);
    this.transcriber = opts.transcriber;
    this.logger = opts.logger;
    this.onConnectionChange = opts.onConnectionChange;
    this.onSettingsSynced = opts.onSettingsSynced;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    void this.tick();
    this.pollTimer = setInterval(() => {
      void this.tick();
    }, 3000);
  }

  async stop(): Promise<void> {
    this.running = false;
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    await this.disconnect();
  }

  private async disconnect(): Promise<void> {
    if (this.client) {
      try {
        await this.client.close();
      } catch {
        // Ignore close errors
      }
      this.client = null;
    }
  }

  private loadInjectedScript(): string {
    const bundlePath = path.join(PROJECT_ROOT, 'dist', 'injected', 'whatsapp-mod.js');
    return fs.readFileSync(bundlePath, 'utf8');
  }

  private async tick(): Promise<void> {
    if (!this.running) return;
    if (this.client || this.connecting) return;

    this.connecting = true;
    try {
      const port = this.store.get().cdpPort;
      const targets = await CDP.List({ host: '127.0.0.1', port });
      const waTarget = targets.find(
        (t) =>
          t.type === 'page' &&
          typeof t.url === 'string' &&
          t.url.includes('web.whatsapp.com')
      );

      if (!waTarget) {
        this.onConnectionChange(false, 'Waiting for WhatsApp...');
        return;
      }

      const client = await CDP({ host: '127.0.0.1', port, target: waTarget });
      this.client = client;

      client.on('disconnect', () => {
        this.logger.warn('CDP disconnected from WhatsApp WebView2');
        this.client = null;
        this.onConnectionChange(false, 'Waiting for WhatsApp...');
      });

      const { Runtime, Page } = client;
      await Runtime.enable();
      await Page.enable();

      await Runtime.addBinding({ name: '__waPlusBridge' });
      Runtime.bindingCalled(({ name, payload }) => {
        if (name !== '__waPlusBridge') return;
        void this.handleBridgeMessage(payload);
      });

      const script = this.loadInjectedScript();
      await Page.addScriptToEvaluateOnNewDocument({ source: script });
      const { result: preCheck } = await Runtime.evaluate({
        returnByValue: true,
        expression: `Boolean(window.__waPlusInitialized && (!window.__waPlusCleanup || !window.__waPlusSupportsOff))`,
      });
      if (preCheck.value === true) {
        this.logger.info('Detected legacy un-cleanable script; reloading page cleanly...');
        await Page.reload({ ignoreCache: false });
      } else {
        await Runtime.evaluate({ expression: script });
        await this.pushStateToPage();
      }

      this.logger.info(`Attached to WhatsApp WebView2 target: ${waTarget.url}`);
      this.onConnectionChange(
        true,
        this.store.get().serviceEnabled ? 'Connected (WhatsApp Desktop)' : 'Service Paused'
      );
    } catch (err) {
      this.logger.warn(`CDP attach tick error: ${err instanceof Error ? err.message : String(err)}`);
      const port = this.store.get().cdpPort;
      try {
        const status = await getWhatsAppCdpStatus(port);
        if (
          status.runningPid &&
          !status.hasDebugFlag &&
          !this.relaunchedPids.has(status.runningPid)
        ) {
          this.relaunchedPids.add(status.runningPid);
          this.logger.info(
            `WhatsApp.Root.exe (PID ${status.runningPid}) launched without CDP port ${port}; relaunching with WebView2 mod hook...`
          );
          this.onConnectionChange(false, 'Attaching to WhatsApp...');
          await restartWhatsAppDesktop(port);
          return;
        }
      } catch {
        // Ignore process inspection error
      }
      this.onConnectionChange(false, 'Waiting for WhatsApp...');
      await this.disconnect();
    } finally {
      this.connecting = false;
    }
  }

  async pushStateToPage(): Promise<void> {
    if (!this.client) return;
    const settings: AppSettings = this.store.get();
    const transcripts = this.cache.getAllRenderMap(settings.summarize);
    const translations = this.translationCache.getAllForLanguage(settings.preferredLanguage);
    const providerKeys = getAllProviderKeyStatus();
    const activeKey = getProviderApiKey(settings.provider);
    const payload = JSON.stringify({
      settings,
      transcripts,
      translations,
      providers: AI_PROVIDERS,
      languages: SUPPORTED_LANGUAGES,
      providerKeys,
      hasApiKey: Boolean(activeKey),
      maskedApiKey: maskApiKey(activeKey),
    });
    try {
      await this.client.Runtime.evaluate({
        expression: `window.__waPlusSyncState && window.__waPlusSyncState(${payload});`,
      });
    } catch (err) {
      this.logger.warn(`Failed to push state to page: ${err}`);
    }
  }

  private async evaluateInPage(expression: string): Promise<void> {
    if (!this.client) return;
    try {
      await this.client.Runtime.evaluate({ expression });
    } catch (err) {
      this.logger.warn(`Failed to evaluate in page: ${err}`);
    }
  }

  private async handleBridgeMessage(raw: string): Promise<void> {
    let msg: BridgePayload;
    try {
      msg = JSON.parse(raw) as BridgePayload;
    } catch {
      return;
    }

    if (msg.type === 'ready') {
      await this.pushStateToPage();
      return;
    }

    if (msg.type === 'log') {
      this.logger.info(`[WebView] ${msg.message || ''}`);
      return;
    }

    if (msg.type === 'update-settings' && msg.settings) {
      const prev = this.store.get();
      const patch = msg.settings;
      if (typeof patch.autoStart === 'boolean' && patch.autoStart !== prev.autoStart) {
        try {
          await setAutoStart(patch.autoStart);
        } catch (err) {
          this.logger.error('Failed to update startup setting from WhatsApp UI', err);
          delete patch.autoStart;
        }
      }
      const next = this.store.update(patch);
      this.onSettingsSynced?.(next);
      this.onConnectionChange(
        Boolean(this.client),
        next.serviceEnabled ? 'Connected (WhatsApp Desktop)' : 'Service Paused'
      );
      await this.pushStateToPage();
      return;
    }

    if (msg.type === 'save-api-key' && typeof msg.apiKey === 'string') {
      const targetProvider: AiProviderId = isValidProviderId(msg.provider)
        ? msg.provider
        : this.store.get().provider;
      const def = getProviderDefinition(targetProvider);
      try {
        saveProviderApiKey(targetProvider, msg.apiKey, this.store.dataDir);
        const updatedKey = getProviderApiKey(targetProvider);
        this.transcriber.setApiKey(updatedKey, targetProvider);
        this.logger.info(
          updatedKey
            ? `Updated ${def.envKey} (${def.label}) from WhatsApp Settings UI`
            : `Cleared ${def.envKey} (${def.label}) from WhatsApp Settings UI`
        );
        if (updatedKey && this.store.get().serviceEnabled) {
          this.onConnectionChange(Boolean(this.client), 'Connected (WhatsApp Desktop)');
        }
        await this.pushStateToPage();
      } catch (err) {
        this.logger.error(`Failed to save ${def.envKey}`, err);
      }
      return;
    }

    if (msg.type === 'native-notify-fallback' && msg.messageId && msg.transcript) {
      const settings = this.store.get();
      const title = `${msg.senderName || 'WhatsApp'} (Voice Note)`;
      const toastBody =
        settings.summarize && msg.summary
          ? `Summary: ${msg.summary}\n"${msg.transcript}"`
          : msg.transcript;
      await showWindowsToast(title, toastBody, msg.messageId).catch((err) => {
        this.logger.error('Failed fallback Windows toast notification', err);
      });
      return;
    }

    if (msg.type === 'summarize-request' && msg.messageId) {
      const settings = this.store.get();
      if (!settings.serviceEnabled || !settings.summarize) return;
      const cached = this.cache.get(msg.messageId);
      if (!cached) return;

      if (cached.summary) {
        await this.sendTranscriptToPage(msg.messageId, cached.transcript, cached.summary, false);
        return;
      }

      try {
        const summary = await this.transcriber.summarizeText(
          cached.transcript,
          buildSummarizeOptionsFromSettings(settings)
        );
        this.cache.set({ ...cached, summary });
        await this.sendTranscriptToPage(msg.messageId, cached.transcript, summary, false);
      } catch (err) {
        this.logger.error(`Summarization failed for ${msg.messageId}`, err);
      }
      return;
    }

    if (msg.type === 'translate-request' && msg.messageId) {
      const settings = this.store.get();
      if (!settings.serviceEnabled) return;

      const messageId = msg.messageId;
      const targetLanguage = msg.targetLanguage?.trim() || settings.preferredLanguage;
      const dedupKey = `${messageId}:${targetLanguage}`;
      const inflight = this.activeTranslations.get(dedupKey);
      if (inflight) {
        await inflight;
        return;
      }

      const task = this.processTranslateRequest(msg, settings, targetLanguage).finally(() => {
        this.activeTranslations.delete(dedupKey);
      });
      this.activeTranslations.set(dedupKey, task);
      await task;
      return;
    }

    if (msg.type === 'transcribe-request' && msg.messageId && msg.audioBase64) {
      const settings = this.store.get();
      if (!settings.serviceEnabled) return;

      const messageId = msg.messageId;
      const inflight = this.activeTranscriptions.get(messageId);
      if (inflight) {
        await inflight;
        return;
      }

      const task = this.processTranscribeRequest(msg, settings).finally(() => {
        this.activeTranscriptions.delete(messageId);
      });
      this.activeTranscriptions.set(messageId, task);
      await task;
    }
  }

  private async processTranscribeRequest(
    msg: BridgePayload,
    settings: AppSettings
  ): Promise<void> {
    const messageId = msg.messageId!;
    const cached = this.cache.get(messageId);
    if (cached) {
      let summary = cached.summary;
      if (settings.summarize && !summary) {
        try {
          summary = await this.transcriber.summarizeText(
            cached.transcript,
            buildSummarizeOptionsFromSettings(settings)
          );
          this.cache.set({ ...cached, summary });
        } catch (err) {
          this.logger.error(`Summarization failed for cached ${messageId}`, err);
        }
      }
      await this.sendTranscriptToPage(
        messageId,
        cached.transcript,
        settings.summarize ? summary : undefined,
        false
      );
      return;
    }

    try {
      const audioBuffer = Buffer.from(msg.audioBase64!, 'base64');
      const { transcript, summary, audioSha256 } = await this.transcriber.transcribe(
        buildTranscribeRequestFromSettings(settings, {
          messageId,
          audioBuffer,
          mimeType: msg.mimeType,
        })
      );

      const effectiveModel = settings.advancedApi.customModel.trim() || settings.model;
      this.cache.set({
        messageId,
        chatId: msg.chatId || '',
        senderName: msg.senderName || 'WhatsApp',
        transcript,
        summary,
        model: `${settings.provider}:${effectiveModel}`,
        createdAt: new Date().toISOString(),
        audioSha256,
      });

      const shouldNotify = Boolean(msg.isNewIncoming && !this.notifiedIds.has(messageId));
      if (shouldNotify) {
        this.notifiedIds.add(messageId);
        this.logger.info(
          `Transcribed incoming ${messageId} (${msg.senderName || 'WhatsApp'}); triggering native WhatsApp notification`
        );
      }

      await this.sendTranscriptToPage(
        messageId,
        transcript,
        settings.summarize ? summary : undefined,
        shouldNotify
      );
    } catch (err) {
      this.logger.error(`Transcription failed for ${messageId}`, err);
      await this.evaluateInPage(
        `window.__waPlusOnTranscriptError && window.__waPlusOnTranscriptError(${JSON.stringify(messageId)}, ${JSON.stringify(err instanceof Error ? err.message : String(err))});`
      );
    }
  }

  private async processTranslateRequest(
    msg: BridgePayload,
    settings: AppSettings,
    targetLanguage: string
  ): Promise<void> {
    const messageId = msg.messageId!;
    const cachedTranslation = this.translationCache.get(messageId, targetLanguage);
    if (cachedTranslation) {
      await this.sendTranslationToPage(
        messageId,
        cachedTranslation.translatedText,
        cachedTranslation.targetLanguage
      );
      return;
    }

    try {
      let sourceText = (msg.text || '').trim();
      if (!sourceText) {
        const cachedTranscript = this.cache.get(messageId);
        if (cachedTranscript?.transcript) {
          sourceText = cachedTranscript.transcript;
        } else if (msg.audioBase64) {
          const audioBuffer = Buffer.from(msg.audioBase64, 'base64');
          const { transcript, summary, audioSha256 } = await this.transcriber.transcribe(
            buildTranscribeRequestFromSettings(settings, {
              messageId,
              audioBuffer,
              mimeType: msg.mimeType,
            })
          );
          const effectiveModel = settings.advancedApi.customModel.trim() || settings.model;
          this.cache.set({
            messageId,
            chatId: msg.chatId || '',
            senderName: msg.senderName || 'WhatsApp',
            transcript,
            summary,
            model: `${settings.provider}:${effectiveModel}`,
            createdAt: new Date().toISOString(),
            audioSha256,
          });
          await this.sendTranscriptToPage(
            messageId,
            transcript,
            settings.summarize ? summary : undefined,
            false
          );
          sourceText = transcript;
        }
      }

      if (!sourceText || sourceText === '[inaudible]') {
        throw new Error('No translatable text found in this message');
      }

      const translatedText = await this.transcriber.translateText(
        sourceText,
        targetLanguage,
        buildSummarizeOptionsFromSettings(settings)
      );

      this.translationCache.set({
        messageId,
        targetLanguage,
        translatedText,
        createdAt: new Date().toISOString(),
      });

      await this.sendTranslationToPage(messageId, translatedText, targetLanguage);
    } catch (err) {
      this.logger.error(`Translation failed for ${messageId}`, err);
      await this.evaluateInPage(
        `window.__waPlusOnTranslationError && window.__waPlusOnTranslationError(${JSON.stringify(messageId)}, ${JSON.stringify(err instanceof Error ? err.message : String(err))});`
      );
    }
  }

  private async sendTranslationToPage(
    messageId: string,
    translatedText: string,
    targetLanguage: string
  ): Promise<void> {
    const payload = JSON.stringify({ translatedText, targetLanguage });
    await this.evaluateInPage(
      `window.__waPlusOnTranslation && window.__waPlusOnTranslation(${JSON.stringify(messageId)}, ${payload});`
    );
  }

  private async sendTranscriptToPage(
    messageId: string,
    transcript: string,
    summary?: string,
    isNewIncoming = false
  ): Promise<void> {
    const payload = JSON.stringify({ transcript, summary, isNewIncoming });
    await this.evaluateInPage(
      `window.__waPlusOnTranscript && window.__waPlusOnTranscript(${JSON.stringify(messageId)}, ${payload});`
    );
  }
}
