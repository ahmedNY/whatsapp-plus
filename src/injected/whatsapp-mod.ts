/* eslint-disable @typescript-eslint/no-explicit-any */
// Injected into https://web.whatsapp.com inside WhatsApp Desktop WebView2 via CDP.
// - Reads voice notes passively from WhatsApp Web's local cache/media downloader without
//   opening chats or sending "read" / "played" receipts.
// - Fires real WhatsApp Desktop Windows Toast notifications (with inline Reply) via
//   WAWebNotificationBackend / WAMsgNotification.
// - Adds Settings -> Chats -> Transcribe UI inside WhatsApp Desktop.

type AiProviderId =
  | 'google'
  | 'openai'
  | 'groq'
  | 'deepseek'
  | 'anthropic'
  | 'mistral'
  | 'xai'
  | 'openrouter'
  | 'openai-compatible';

type AudioTransportMode = 'auto' | 'whisper' | 'multimodal';

interface ProviderModelOption {
  id: string;
  label: string;
}

interface ProviderDefinition {
  id: AiProviderId;
  label: string;
  envKey: string;
  supportsAudio: boolean;
  audioMode: AudioTransportMode;
  defaultBaseUrl?: string;
  defaultModel: string;
  defaultSummaryModel: string;
  audioModels: ProviderModelOption[];
  summaryModels: ProviderModelOption[];
  note?: string;
}

interface ProviderKeyStatus {
  hasKey: boolean;
  masked: string;
  envKey: string;
}

interface AdvancedApiSettings {
  baseUrl: string;
  customModel: string;
  summaryModel: string;
  audioMode: AudioTransportMode;
  headersJson: string;
  organization: string;
}

interface LanguageOption {
  code: string;
  name: string;
  label: string;
}

interface TranslationPayload {
  translatedText: string;
  targetLanguage: string;
}

interface InjectedSettings {
  autoTranscribe: boolean;
  summarize: boolean;
  suppressVoiceNotifications: boolean;
  preferredLanguage: string;
  provider: AiProviderId;
  model: string;
  summaryProvider: AiProviderId | 'same';
  summaryModel: string;
  advancedApi: AdvancedApiSettings;
  autoStart: boolean;
  serviceEnabled: boolean;
}

interface TranscriptPayload {
  transcript: string;
  summary?: string;
  isNewIncoming?: boolean;
}

type TranscriptInput = string | TranscriptPayload;

declare global {
  interface Window {
    __waPlusInitialized?: boolean;
    __waPlusSupportsOff?: boolean;
    __waPlusCleanup?: () => void;
    __waPlusMsgAddHandler?: (msg: any) => void;
    __waPlusOrigGetBannerOptions?: (...args: any[]) => any;
    __waPlusOrigShowMsgNotification?: (...args: any[]) => any;
    __waPlusBridge?: (payload: string) => void;
    __waPlusSyncState?: (state: {
      settings: InjectedSettings;
      transcripts: Record<string, TranscriptInput>;
      translations?: Record<string, TranslationPayload>;
      providers?: ProviderDefinition[];
      languages?: LanguageOption[];
      providerKeys?: Record<string, ProviderKeyStatus>;
      hasApiKey?: boolean;
      maskedApiKey?: string;
    }) => void;
    __waPlusOnTranscript?: (messageId: string, data: TranscriptInput) => void;
    __waPlusOnTranscriptError?: (messageId: string, errorMessage: string) => void;
    __waPlusOnTranslation?: (messageId: string, data: TranslationPayload) => void;
    __waPlusOnTranslationError?: (messageId: string, errorMessage: string) => void;
    require?: (moduleName: string) => any;
    chrome?: {
      webview?: {
        postMessage: (msg: unknown) => void;
      };
    };
  }
}

(() => {
  if (window.top !== window) return;
  if (window.__waPlusCleanup) {
    try {
      window.__waPlusCleanup();
    } catch {
      // Ignore cleanup errors from prior injection
    }
  }
  window.__waPlusInitialized = true;
  window.__waPlusSupportsOff = true;

  let settings: InjectedSettings = {
    autoTranscribe: true,
    summarize: false,
    suppressVoiceNotifications: false,
    preferredLanguage: 'English',
    provider: 'google',
    model: 'gemini-3.5-transcribe',
    summaryProvider: 'same',
    summaryModel: '',
    advancedApi: {
      baseUrl: '',
      customModel: '',
      summaryModel: '',
      audioMode: 'auto',
      headersJson: '',
      organization: '',
    },
    autoStart: true,
    serviceEnabled: true,
  };
  let languagesCatalog: LanguageOption[] = [
    { code: 'en', name: 'English', label: 'English' },
    { code: 'ar', name: 'Arabic', label: 'Arabic (العربية)' },
  ];
  let providersCatalog: ProviderDefinition[] = [
    {
      id: 'google',
      label: 'Google Gemini',
      envKey: 'GEMINI_API_KEY',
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
  ];
  let providerKeys: Record<string, ProviderKeyStatus> = {};
  let hasApiKey = true;
  let maskedApiKey = '';

  const transcripts = new Map<string, TranscriptPayload>();
  const transcriptsByStanza = new Map<string, TranscriptPayload>();
  const translations = new Map<string, TranslationPayload>();
  const translationsByStanza = new Map<string, TranslationPayload>();
  const pendingIds = new Set<string>();
  const pendingStanzas = new Set<string>();
  const pendingSummaryIds = new Set<string>();
  const pendingTranslateStanzas = new Set<string>();
  const hiddenTranslationStanzas = new Set<string>();
  const seenMessageIds = new Set<string>();
  const blobUrlToBuffer = new Map<string, { buffer: ArrayBuffer; type: string }>();
  const startTimeSec = Math.floor(Date.now() / 1000);
  let msgListenerAttached = false;
  let notifHooksAttached = false;
  let transcribePanelOpen = false;
  let apiKeyFeedback = '';
  let summaryKeyFeedback = '';
  let advancedFeedback = '';

  function getProviderDef(id: AiProviderId): ProviderDefinition {
    return providersCatalog.find((p) => p.id === id) || providersCatalog[0];
  }

  function getKeyStatus(id: AiProviderId): ProviderKeyStatus {
    return (
      providerKeys[id] || {
        hasKey: id === settings.provider ? hasApiKey : false,
        masked: id === settings.provider ? maskedApiKey : '',
        envKey: getProviderDef(id).envKey,
      }
    );
  }

  function log(message: string): void {
    window.__waPlusBridge?.(JSON.stringify({ type: 'log', message }));
  }

  function safeRequire(name: string): any {
    try {
      return typeof window.require === 'function' ? window.require(name) : null;
    } catch {
      return null;
    }
  }

  function getStanzaId(id: string): string {
    if (!id) return '';
    const parts = id.split('_');
    if (parts.length >= 3) {
      return parts[2] || parts[parts.length - 1];
    }
    return id;
  }

  function normalizePayload(data: TranscriptInput): TranscriptPayload {
    return typeof data === 'string' ? { transcript: data } : data;
  }

  function storeTranscript(fullId: string, data: TranscriptInput): void {
    const val = normalizePayload(data);
    transcripts.set(fullId, val);
    const stanza = getStanzaId(fullId);
    if (stanza) transcriptsByStanza.set(stanza, val);
  }

  function lookupTranscript(domOrFullId: string, fullId?: string): TranscriptPayload | undefined {
    if (fullId && transcripts.has(fullId)) return transcripts.get(fullId);
    if (transcripts.has(domOrFullId)) return transcripts.get(domOrFullId);
    const stanza = getStanzaId(fullId || domOrFullId);
    if (stanza && transcriptsByStanza.has(stanza)) return transcriptsByStanza.get(stanza);
    return undefined;
  }

  function isPending(domOrFullId: string, fullId?: string): boolean {
    if (fullId && pendingIds.has(fullId)) return true;
    if (pendingIds.has(domOrFullId)) return true;
    const stanza = getStanzaId(fullId || domOrFullId);
    return !!stanza && pendingStanzas.has(stanza);
  }

  function markPending(id: string): void {
    pendingIds.add(id);
    const stanza = getStanzaId(id);
    if (stanza) pendingStanzas.add(stanza);
  }

  function clearPending(id: string): void {
    pendingIds.delete(id);
    const stanza = getStanzaId(id);
    if (stanza) pendingStanzas.delete(stanza);
  }

  function buildStanzaModelMap(): Map<string, any> {
    const map = new Map<string, any>();
    const msgMod = safeRequire('WAWebMsgCollection');
    const models: any[] = msgMod?.MsgCollection?.getModelsArray?.() || [];
    for (const m of models) {
      if (!m || (m.type !== 'ptt' && m.type !== 'audio')) continue;
      const serialized = String(m.id?._serialized || m.id || '');
      const stanza = m.id?.id || getStanzaId(serialized);
      if (stanza) map.set(stanza, m);
      if (serialized) map.set(serialized, m);
    }
    return map;
  }

  function resolveMessageModel(domOrFullId: string): any {
    const msgMod = safeRequire('WAWebMsgCollection');
    const col = msgMod?.MsgCollection;
    if (!col) return null;

    const direct = col.get(domOrFullId);
    if (direct) return direct;

    const stanza = getStanzaId(domOrFullId);
    const models: any[] = col.getModelsArray?.() || [];
    return (
      models.find(
        (m) =>
          m?.id?.id === domOrFullId ||
          m?.id?.id === stanza ||
          String(m?.id || '') === domOrFullId ||
          String(m?.id || '').includes(`_${stanza}`)
      ) || null
    );
  }

  function arrayBufferToBase64(buffer: ArrayBuffer): string {
    const bytes = new Uint8Array(buffer);
    const chunkSize = 0x8000;
    let binary = '';
    for (let i = 0; i < bytes.length; i += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
    }
    return btoa(binary);
  }

  // 1. Intercept URL.createObjectURL so any audio blob created by WhatsApp Web is captured passively
  const origCreateObjectURL = URL.createObjectURL.bind(URL);
  URL.createObjectURL = function (obj: Blob | MediaSource): string {
    const url = origCreateObjectURL(obj);
    if (obj instanceof Blob && (obj.type.includes('audio') || obj.type.includes('ogg') || obj.size > 512)) {
      obj.arrayBuffer().then((buf) => {
        blobUrlToBuffer.set(url, { buffer: buf, type: obj.type || 'audio/ogg' });
        if (blobUrlToBuffer.size > 120) {
          const firstKey = blobUrlToBuffer.keys().next().value;
          if (firstKey) blobUrlToBuffer.delete(firstKey);
        }
      }).catch(() => undefined);
    }
    return url;
  };

  // 2. Hook WhatsApp Desktop's native notification pipeline (with inline Reply!)
  function formatNotificationText(payload: TranscriptPayload): string {
    if (settings.summarize && payload.summary) {
      return `Summary: ${payload.summary}\n"${payload.transcript}"`;
    }
    return `"${payload.transcript}"`;
  }

  function attachNativeNotificationHooks(): void {
    if (notifHooksAttached) return;
    const msgNotifMod = safeRequire('WAWebMsgNotification');
    const backendMod = safeRequire('WAWebNotificationBackend');
    if (!msgNotifMod?.WAMsgNotification?.prototype || !backendMod?.showMsgNotification) return;

    const proto = msgNotifMod.WAMsgNotification.prototype;
    if (!window.__waPlusOrigGetBannerOptions) {
      window.__waPlusOrigGetBannerOptions = proto.getBannerOptions;
    }
    const origGetBannerOptions = window.__waPlusOrigGetBannerOptions!;

    proto.getBannerOptions = function (...args: any[]) {
      const opts = origGetBannerOptions.apply(this, args);
      const m = this.msg;
      if (m && (m.type === 'ptt' || m.type === 'audio')) {
        const msgId = String(m.id?._serialized || m.id || opts?.msgId || '');
        const cached = lookupTranscript(msgId);
        if (cached) {
          opts.body = formatNotificationText(cached);
          opts.renotify = true;
        }
      }
      return opts;
    };

    if (!window.__waPlusOrigShowMsgNotification) {
      window.__waPlusOrigShowMsgNotification = backendMod.showMsgNotification;
    }
    const origShowMsgNotification = window.__waPlusOrigShowMsgNotification!;

    backendMod.showMsgNotification = function (msg: any, ...rest: any[]) {
      if (
        msg &&
        (msg.type === 'ptt' || msg.type === 'audio') &&
        !msg.fromMe &&
        settings.serviceEnabled &&
        settings.autoTranscribe &&
        settings.suppressVoiceNotifications
      ) {
        const msgId = String(msg.id?._serialized || msg.id || '');
        if (!lookupTranscript(msgId)) {
          log(`Deferring native voice-note banner until transcribed: ${msgId}`);
          return Promise.resolve(null);
        }
      }
      return origShowMsgNotification.apply(this, [msg, ...rest]);
    };

    notifHooksAttached = true;
    log('Attached native WhatsApp notification hooks');
  }

  async function triggerNativeWhatsAppNotification(
    messageId: string,
    payload: TranscriptPayload
  ): Promise<boolean> {
    attachNativeNotificationHooks();
    const msg = resolveMessageModel(messageId);
    const msgNotifMod = safeRequire('WAWebMsgNotification');
    const ncMod = safeRequire('WAWebNotificationController');
    const backendMod = safeRequire('WAWebNotificationBackend');
    const showFn = window.__waPlusOrigShowMsgNotification || backendMod?.showMsgNotification;

    if (!msg || !msgNotifMod?.WAMsgNotification || !showFn) {
      window.__waPlusBridge?.(
        JSON.stringify({
          type: 'native-notify-fallback',
          messageId,
          senderName: msg ? resolveChatDisplayName(msg) : 'WhatsApp Contact',
          transcript: payload.transcript,
          summary: payload.summary,
        })
      );
      return false;
    }

    try {
      const notif = new msgNotifMod.WAMsgNotification({ msg });
      if (ncMod?.WANotificationController?.closeOrCancelNotification) {
        try {
          await ncMod.WANotificationController.closeOrCancelNotification(notif.buildKey());
        } catch {
          // Ignore if no existing notification for that key
        }
      }
      await showFn(msg);
      return true;
    } catch (err) {
      log(`Native WhatsApp notification trigger failed for ${messageId}: ${String(err)}`);
      window.__waPlusBridge?.(
        JSON.stringify({
          type: 'native-notify-fallback',
          messageId,
          senderName: resolveChatDisplayName(msg),
          transcript: payload.transcript,
          summary: payload.summary,
        })
      );
      return false;
    }
  }

  // 3. Styles for transcript box, Transcribe button, and Settings -> Chats -> Transcribe UI
  function ensureStyles(): void {
    const existing = document.getElementById('wa-plus-styles');
    if (existing) return;
    const style = document.createElement('style');
    style.id = 'wa-plus-styles';
    style.textContent = `
      .wa-plus-container {
        box-sizing: border-box;
        width: 0;
        min-width: 100%;
        padding: 2px 10px 22px 10px;
        font-size: 14px;
        line-height: 1.4;
        color: #e9edef;
        white-space: pre-wrap;
        word-break: break-word;
        user-select: text;
      }
      body:not(.dark) .wa-plus-container {
        color: #111b21;
      }
      .wa-plus-text {
        unicode-bidi: plaintext;
      }
      .wa-plus-summary {
        margin-top: 6px;
        padding-top: 5px;
        border-top: 1px solid rgba(128, 128, 128, 0.22);
        font-size: 13px;
        line-height: 1.38;
      }
      .wa-plus-summary-label {
        display: block;
        font-size: 11px;
        font-weight: 600;
        color: #25d366;
        margin-bottom: 2px;
      }
      .wa-plus-summary-text {
        unicode-bidi: plaintext;
      }
      body:not(.dark) .wa-plus-summary-label {
        color: #008069;
      }
      .wa-plus-footer {
        box-sizing: border-box;
        width: 100%;
        padding: 0 10px 6px 10px;
        margin-top: -2px;
        display: flex;
        align-items: center;
        gap: 14px;
        justify-content: flex-start;
      }
      .wa-plus-btn {
        background: none;
        border: none;
        padding: 2px 0;
        margin: 0;
        color: #25d366;
        font-family: inherit;
        font-size: 13px;
        font-weight: 500;
        cursor: pointer;
        user-select: none;
      }
      body:not(.dark) .wa-plus-btn {
        color: #008069;
      }
      .wa-plus-btn:hover:not([disabled]) {
        text-decoration: underline;
      }
      .wa-plus-btn[disabled] {
        opacity: 0.65;
        cursor: wait;
      }
      .wa-plus-translate-bar {
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 2px 8px 4px 8px;
        margin-top: 2px;
      }
      .wa-plus-container .wa-plus-translate-bar {
        padding: 4px 0 0 0;
      }
      .wa-plus-translate-btn {
        background: none;
        border: none;
        padding: 1px 0;
        margin: 0;
        color: rgba(255, 255, 255, 0.58);
        font-family: inherit;
        font-size: 12px;
        font-weight: 500;
        cursor: pointer;
        user-select: none;
      }
      body:not(.dark) .wa-plus-translate-btn {
        color: rgba(17, 27, 33, 0.58);
      }
      .wa-plus-translate-btn:hover:not([disabled]) {
        color: #21c063;
        text-decoration: underline;
      }
      body:not(.dark) .wa-plus-translate-btn:hover:not([disabled]) {
        color: #008069;
      }
      .wa-plus-translate-btn[disabled] {
        opacity: 0.65;
        cursor: wait;
      }
      .wa-plus-translation {
        margin: 4px 8px 6px 8px;
        padding-top: 5px;
        border-top: 1px solid rgba(128, 128, 128, 0.22);
        font-size: 13.5px;
        line-height: 1.4;
        color: #e9edef;
        white-space: pre-wrap;
        word-break: break-word;
        user-select: text;
      }
      body:not(.dark) .wa-plus-translation {
        color: #111b21;
      }
      .wa-plus-container .wa-plus-translation {
        margin: 6px 0 0 0;
      }
      .wa-plus-translation-label {
        display: block;
        font-size: 11px;
        font-weight: 600;
        color: #21c063;
        margin-bottom: 2px;
      }
      body:not(.dark) .wa-plus-translation-label {
        color: #008069;
      }
      .wa-plus-translation-text {
        unicode-bidi: plaintext;
      }

      /* Native-styled Settings -> Chats -> Transcribe row & subpanel (WDS tokens) */
      .wa-plus-settings-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        width: 100%;
        padding: 13px 20px 13px 16px;
        border-radius: 10px;
        box-sizing: border-box;
        background: transparent;
        border: none;
        cursor: pointer;
        text-align: left;
        color: var(--WDS-content-default, #fafafa);
        font-family: inherit;
      }
      .wa-plus-settings-row:hover {
        background: var(--WDS-surface-highlight, rgba(255, 255, 255, 0.08));
      }
      .wa-plus-settings-row-text {
        display: flex;
        flex-direction: column;
        gap: 2px;
      }
      .wa-plus-settings-row-title {
        font-size: 16px;
        line-height: 21px;
        font-weight: 400;
      }
      .wa-plus-settings-row-sub {
        font-size: 13px;
        line-height: 18px;
        color: var(--WDS-content-deemphasized, rgba(255, 255, 255, 0.6));
      }
      .wa-plus-transcribe-panel {
        position: absolute;
        inset: 0;
        z-index: 250;
        display: block;
        background: var(--WDS-surface-default, #161717);
        color: var(--WDS-content-default, #fafafa);
        font-family: inherit;
        overflow-y: auto;
        padding-bottom: 32px;
        box-sizing: border-box;
        transform: translate3d(100%, 0, 0);
        opacity: 0.5;
        will-change: transform, opacity;
        transition: transform 220ms cubic-bezier(0.2, 0.9, 0.3, 1), opacity 180ms ease;
      }
      .wa-plus-transcribe-panel.wa-plus-open {
        transform: translate3d(0, 0, 0);
        opacity: 1;
      }
      .wa-plus-transcribe-panel.wa-plus-closing {
        transform: translate3d(100%, 0, 0);
        opacity: 0.4;
        pointer-events: none;
        transition: transform 180ms cubic-bezier(0.4, 0, 0.2, 1), opacity 150ms ease;
      }
      @media (prefers-reduced-motion: reduce) {
        .wa-plus-transcribe-panel,
        .wa-plus-transcribe-panel.wa-plus-closing {
          transition: none;
        }
      }
      .wa-plus-panel-header {
        display: flex;
        align-items: center;
        gap: 20px;
        height: 59px;
        min-height: 59px;
        padding: 0 20px;
        font-size: 18px;
        font-weight: 600;
      }
      .wa-plus-back-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 34px;
        height: 34px;
        border-radius: 50%;
        border: none;
        background: transparent;
        color: inherit;
        cursor: pointer;
      }
      .wa-plus-back-btn:hover {
        background: var(--WDS-surface-highlight, rgba(255, 255, 255, 0.1));
      }
      .wa-plus-panel-section {
        padding: 16px 24px 8px 24px;
        font-size: 13.5px;
        color: var(--WDS-content-deemphasized, rgba(255, 255, 255, 0.6));
        font-weight: 500;
      }
      .wa-plus-toggle-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 16px;
        margin: 0 8px;
        padding: 12px 16px;
        border-radius: 10px;
        cursor: pointer;
      }
      .wa-plus-toggle-row:hover {
        background: var(--WDS-surface-highlight, rgba(255, 255, 255, 0.08));
      }
      .wa-plus-toggle-info {
        display: flex;
        flex-direction: column;
        gap: 2px;
      }
      .wa-plus-toggle-title {
        font-size: 15.5px;
        line-height: 20px;
        color: var(--WDS-content-default, #fafafa);
      }
      .wa-plus-toggle-desc {
        font-size: 12.5px;
        line-height: 17px;
        color: var(--WDS-content-deemphasized, rgba(255, 255, 255, 0.6));
      }
      .wa-plus-switch {
        position: relative;
        flex-shrink: 0;
        width: 40px;
        height: 22px;
        border-radius: 999px;
        border: 2px solid var(--WDS-lines-outline-default, #757778);
        background: transparent;
        transition: all 0.15s ease;
        box-sizing: border-box;
      }
      .wa-plus-switch::after {
        content: '';
        position: absolute;
        top: 2px;
        left: 2px;
        width: 14px;
        height: 14px;
        border-radius: 50%;
        background: var(--WDS-lines-outline-default, #757778);
        transition: all 0.15s ease;
      }
      .wa-plus-switch.checked {
        border-color: #21c063;
        background: #21c063;
      }
      .wa-plus-switch.checked::after {
        left: 20px;
        background: var(--WDS-surface-default, #161717);
      }
      .wa-plus-field {
        padding: 12px 24px;
        display: flex;
        flex-direction: column;
        gap: 8px;
      }
      .wa-plus-select, .wa-plus-input {
        width: 100%;
        box-sizing: border-box;
        padding: 9px 12px;
        border-radius: 8px;
        border: 1px solid var(--WDS-lines-divider, rgba(255, 255, 255, 0.14));
        background: var(--WDS-surface-elevated-default, #1d1f1f);
        color: var(--WDS-content-default, #fafafa);
        font-family: inherit;
        font-size: 14px;
        outline: none;
      }
      .wa-plus-select:focus, .wa-plus-input:focus {
        border-color: #21c063;
      }
      .wa-plus-key-actions {
        display: flex;
        align-items: center;
        gap: 8px;
      }
      .wa-plus-action-btn {
        padding: 7px 14px;
        border-radius: 999px;
        border: none;
        background: #21c063;
        color: #161717;
        font-family: inherit;
        font-size: 13px;
        font-weight: 600;
        cursor: pointer;
      }
      body:not(.dark) .wa-plus-action-btn {
        color: #ffffff;
      }
      .wa-plus-action-btn:hover {
        filter: brightness(1.08);
      }
      .wa-plus-secondary-btn {
        padding: 7px 12px;
        border-radius: 999px;
        border: 1px solid var(--WDS-lines-divider, rgba(255, 255, 255, 0.18));
        background: transparent;
        color: var(--WDS-content-default, #fafafa);
        font-family: inherit;
        font-size: 13px;
        cursor: pointer;
      }
      .wa-plus-secondary-btn:hover {
        background: var(--WDS-surface-highlight, rgba(255, 255, 255, 0.08));
      }
      .wa-plus-key-status {
        font-size: 12px;
        color: var(--WDS-content-deemphasized, rgba(255, 255, 255, 0.6));
      }
      .wa-plus-key-status.ok {
        color: #21c063;
      }
      .wa-plus-key-status.warn {
        color: #f59e0b;
      }
      .wa-plus-provider-note {
        font-size: 12px;
        line-height: 17px;
        color: #f59e0b;
        background: rgba(245, 158, 11, 0.1);
        border: 1px solid rgba(245, 158, 11, 0.25);
        border-radius: 8px;
        padding: 8px 10px;
      }
      .wa-plus-advanced {
        margin: 8px 24px 20px 24px;
        border: 1px solid var(--WDS-lines-divider, rgba(255, 255, 255, 0.12));
        background: var(--WDS-surface-elevated-default, #1d1f1f);
        border-radius: 10px;
        overflow: hidden;
      }
      .wa-plus-advanced summary {
        padding: 12px 14px;
        font-size: 14px;
        font-weight: 500;
        color: var(--WDS-content-default, #fafafa);
        cursor: pointer;
        user-select: none;
        list-style: none;
        display: flex;
        align-items: center;
        justify-content: space-between;
      }
      .wa-plus-advanced summary:hover {
        background: var(--WDS-surface-highlight, rgba(255, 255, 255, 0.06));
      }
      .wa-plus-advanced summary::-webkit-details-marker {
        display: none;
      }
      .wa-plus-advanced summary::after {
        content: '▸';
        font-size: 13px;
        color: var(--WDS-content-deemphasized, rgba(255, 255, 255, 0.6));
        transition: transform 0.15s ease;
      }
      .wa-plus-advanced[open] summary::after {
        transform: rotate(90deg);
      }
      .wa-plus-advanced-body {
        padding: 4px 14px 14px 14px;
        display: flex;
        flex-direction: column;
        gap: 12px;
      }
      .wa-plus-sub-field {
        display: flex;
        flex-direction: column;
        gap: 5px;
      }
      .wa-plus-sub-label {
        font-size: 13px;
        font-weight: 500;
        color: var(--WDS-content-default, #fafafa);
      }
      .wa-plus-textarea {
        width: 100%;
        min-height: 58px;
        resize: vertical;
        box-sizing: border-box;
        padding: 8px 10px;
        border-radius: 8px;
        border: 1px solid var(--WDS-lines-divider, rgba(255, 255, 255, 0.14));
        background: var(--WDS-surface-default, #161717);
        color: var(--WDS-content-default, #fafafa);
        font-family: Consolas, monospace;
        font-size: 12.5px;
        outline: none;
      }
      .wa-plus-textarea:focus {
        border-color: #21c063;
      }
    `;
    (document.head || document.documentElement)?.appendChild(style);
  }

  // 4. Settings -> Chats -> Transcribe UI
  function updateSettingsPatch(patch: Partial<InjectedSettings>): void {
    settings = {
      ...settings,
      ...patch,
      advancedApi: patch.advancedApi
        ? { ...settings.advancedApi, ...patch.advancedApi }
        : settings.advancedApi,
    };
    window.__waPlusBridge?.(JSON.stringify({ type: 'update-settings', settings: patch }));
    refreshTranscribeUiState();
  }

  function populateSelectOptions(
    select: HTMLSelectElement,
    options: Array<{ id: string; label: string }>,
    currentVal: string
  ): void {
    const signature = options.map((o) => `${o.id}:${o.label}`).join('|');
    if (select.dataset.waOpts !== signature) {
      select.innerHTML = '';
      for (const opt of options) {
        const el = document.createElement('option');
        el.value = opt.id;
        el.textContent = opt.label;
        select.appendChild(el);
      }
      select.dataset.waOpts = signature;
    }
    if (currentVal && Array.from(select.options).some((o) => o.value === currentVal)) {
      select.value = currentVal;
    } else if (select.options.length > 0) {
      select.value = select.options[0].value;
    }
  }

  function refreshTranscribeUiState(): void {
    const activeDef = getProviderDef(settings.provider);
    const activeKey = getKeyStatus(settings.provider);
    const effectiveModel = settings.advancedApi?.customModel?.trim() || settings.model;

    const rowSub = document.querySelector('.wa-plus-settings-row-sub');
    if (rowSub) {
      rowSub.textContent =
        !activeKey.hasKey && settings.provider !== 'openai-compatible'
          ? `${activeDef.label} · API key required`
          : settings.serviceEnabled
            ? settings.autoTranscribe
              ? `Auto-transcribe · ${activeDef.label} (${effectiveModel})`
              : `Manual · ${activeDef.label} (${effectiveModel})`
            : 'Paused';
    }

    const panel = document.getElementById('wa-plus-transcribe-panel');
    if (!panel) return;

    const toggleMap: Array<[string, boolean]> = [
      ['serviceEnabled', settings.serviceEnabled],
      ['autoTranscribe', settings.autoTranscribe],
      ['summarize', settings.summarize],
      ['suppressVoiceNotifications', settings.suppressVoiceNotifications],
      ['autoStart', settings.autoStart],
    ];
    for (const [key, val] of toggleMap) {
      const sw = panel.querySelector(`[data-wa-switch="${key}"]`);
      if (sw) sw.classList.toggle('checked', Boolean(val));
    }

    const langSelect = panel.querySelector('#wa-plus-lang-select') as HTMLSelectElement | null;
    if (langSelect) {
      populateSelectOptions(
        langSelect,
        languagesCatalog.map((l) => ({ id: l.name, label: l.label })),
        settings.preferredLanguage || 'English'
      );
    }

    const providerSelect = panel.querySelector('#wa-plus-provider-select') as HTMLSelectElement | null;
    if (providerSelect) {
      populateSelectOptions(
        providerSelect,
        providersCatalog.map((p) => ({
          id: p.id,
          label: p.supportsAudio ? p.label : `${p.label} (Text / Summary)`,
        })),
        settings.provider
      );
    }

    const noteEl = panel.querySelector('#wa-plus-provider-note') as HTMLElement | null;
    if (noteEl) {
      if (activeDef.note) {
        noteEl.textContent = activeDef.note;
        noteEl.style.display = 'block';
      } else {
        noteEl.style.display = 'none';
      }
    }

    const modelSelect = panel.querySelector('#wa-plus-model-select') as HTMLSelectElement | null;
    if (modelSelect) {
      populateSelectOptions(modelSelect, activeDef.audioModels, settings.model);
    }

    const keyLabel = panel.querySelector('#wa-plus-api-label');
    if (keyLabel) {
      keyLabel.textContent = `${activeDef.label} API key (${activeDef.envKey})`;
    }

    const statusEl = panel.querySelector('#wa-plus-api-status');
    if (statusEl) {
      statusEl.className = `wa-plus-key-status ${activeKey.hasKey || settings.provider === 'openai-compatible' ? 'ok' : 'warn'}`;
      statusEl.textContent = apiKeyFeedback
        ? apiKeyFeedback
        : activeKey.hasKey
          ? `Configured (${activeKey.masked || 'saved in .env'})`
          : settings.provider === 'openai-compatible'
            ? 'Optional for localhost servers (Ollama / Faster-Whisper)'
            : `Not set — enter ${activeDef.envKey} below`;
    }

    const keyInput = panel.querySelector('#wa-plus-api-input') as HTMLInputElement | null;
    if (keyInput) {
      keyInput.placeholder = activeKey.hasKey
        ? `Current: ${activeKey.masked} (enter new key to replace)`
        : `Enter ${activeDef.envKey}...`;
    }

    // Summary Provider section
    const sumProvSelect = panel.querySelector('#wa-plus-summary-provider-select') as HTMLSelectElement | null;
    if (sumProvSelect) {
      populateSelectOptions(
        sumProvSelect,
        [
          { id: 'same', label: 'Same as transcription provider' },
          ...providersCatalog.map((p) => ({ id: p.id, label: p.label })),
        ],
        settings.summaryProvider || 'same'
      );
    }

    const sumExtraWrap = panel.querySelector('#wa-plus-summary-extra') as HTMLElement | null;
    if (sumExtraWrap) {
      const separate = settings.summaryProvider && settings.summaryProvider !== 'same';
      sumExtraWrap.style.display = separate ? 'flex' : 'none';
      if (separate) {
        const sumDef = getProviderDef(settings.summaryProvider as AiProviderId);
        const sumKey = getKeyStatus(sumDef.id);
        const sumModelSelect = panel.querySelector('#wa-plus-summary-model-select') as HTMLSelectElement | null;
        if (sumModelSelect) {
          populateSelectOptions(
            sumModelSelect,
            sumDef.summaryModels,
            settings.summaryModel || sumDef.defaultSummaryModel
          );
        }
        const sumKeyLabel = panel.querySelector('#wa-plus-summary-api-label');
        if (sumKeyLabel) {
          sumKeyLabel.textContent = `${sumDef.label} API key (${sumDef.envKey})`;
        }
        const sumKeyStatus = panel.querySelector('#wa-plus-summary-api-status');
        if (sumKeyStatus) {
          sumKeyStatus.className = `wa-plus-key-status ${sumKey.hasKey ? 'ok' : 'warn'}`;
          sumKeyStatus.textContent = summaryKeyFeedback
            ? summaryKeyFeedback
            : sumKey.hasKey
              ? `Configured (${sumKey.masked || 'saved in .env'})`
              : `Not set — enter ${sumDef.envKey} below`;
        }
        const sumKeyInput = panel.querySelector('#wa-plus-summary-api-input') as HTMLInputElement | null;
        if (sumKeyInput) {
          sumKeyInput.placeholder = sumKey.hasKey
            ? `Current: ${sumKey.masked} (enter new key to replace)`
            : `Enter ${sumDef.envKey}...`;
        }
      }
    }

    // Advanced API fields (only update if not actively focused)
    const adv = settings.advancedApi || {
      baseUrl: '',
      customModel: '',
      summaryModel: '',
      audioMode: 'auto',
      headersJson: '',
      organization: '',
    };
    const syncField = (id: string, val: string, placeholder?: string) => {
      const el = panel.querySelector(id) as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | null;
      if (!el) return;
      if (document.activeElement !== el && el.value !== val) {
        el.value = val;
      }
      if (placeholder !== undefined && 'placeholder' in el) {
        el.placeholder = placeholder;
      }
    };
    syncField(
      '#wa-plus-adv-baseurl',
      adv.baseUrl || '',
      activeDef.defaultBaseUrl || 'https://api.openai.com/v1'
    );
    syncField('#wa-plus-adv-model', adv.customModel || '');
    syncField('#wa-plus-adv-summary-model', adv.summaryModel || '');
    syncField('#wa-plus-adv-audiomode', adv.audioMode || 'auto');
    syncField('#wa-plus-adv-org', adv.organization || '');
    syncField('#wa-plus-adv-headers', adv.headersJson || '');

    const advStatus = panel.querySelector('#wa-plus-adv-status');
    if (advStatus) {
      advStatus.className = `wa-plus-key-status ${advancedFeedback.startsWith('Error') ? 'warn' : 'ok'}`;
      advStatus.textContent = advancedFeedback;
    }
  }

  function closeTranscribePanel(panel: HTMLElement): void {
    if (panel.classList.contains('wa-plus-closing')) return;
    transcribePanelOpen = false;
    panel.classList.remove('wa-plus-open');
    panel.classList.add('wa-plus-closing');
    let removed = false;
    const finish = () => {
      if (removed) return;
      removed = true;
      panel.remove();
    };
    panel.addEventListener('transitionend', (ev) => {
      if (ev.target === panel && ev.propertyName === 'transform') {
        finish();
      }
    });
    setTimeout(finish, 240);
  }

  function renderTranscribePanel(paneRoot: HTMLElement): void {
    const existingPanel = document.getElementById('wa-plus-transcribe-panel');
    if (existingPanel) {
      if (existingPanel.classList.contains('wa-plus-closing')) {
        existingPanel.remove();
      } else {
        refreshTranscribeUiState();
        return;
      }
    }

    ensureStyles();
    if (getComputedStyle(paneRoot).position === 'static') {
      paneRoot.style.position = 'relative';
    }
    if (getComputedStyle(paneRoot).overflowX === 'visible') {
      paneRoot.style.overflowX = 'hidden';
    }

    const panel = document.createElement('div');
    panel.id = 'wa-plus-transcribe-panel';
    panel.className = 'wa-plus-transcribe-panel';

    const header = document.createElement('div');
    header.className = 'wa-plus-panel-header';

    const backBtn = document.createElement('button');
    backBtn.type = 'button';
    backBtn.className = 'wa-plus-back-btn';
    backBtn.setAttribute('aria-label', 'Back to Chats');
    backBtn.innerHTML =
      '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><path d="M12 4l1.4 1.4L7.8 11H20v2H7.8l5.6 5.6L12 20l-8-8 8-8z"/></svg>';
    backBtn.addEventListener('click', () => {
      closeTranscribePanel(panel);
    });

    const title = document.createElement('span');
    title.textContent = 'Transcribe';
    header.appendChild(backBtn);
    header.appendChild(title);
    panel.appendChild(header);

    const secBehavior = document.createElement('div');
    secBehavior.className = 'wa-plus-panel-section';
    secBehavior.textContent = 'Voice note transcription';
    panel.appendChild(secBehavior);

    const makeToggle = (
      key: keyof InjectedSettings,
      label: string,
      desc: string
    ): HTMLElement => {
      const row = document.createElement('div');
      row.className = 'wa-plus-toggle-row';
      row.setAttribute('role', 'switch');

      const info = document.createElement('div');
      info.className = 'wa-plus-toggle-info';
      const t = document.createElement('div');
      t.className = 'wa-plus-toggle-title';
      t.textContent = label;
      const d = document.createElement('div');
      d.className = 'wa-plus-toggle-desc';
      d.textContent = desc;
      info.appendChild(t);
      info.appendChild(d);

      const sw = document.createElement('div');
      sw.className = `wa-plus-switch ${settings[key] ? 'checked' : ''}`;
      sw.setAttribute('data-wa-switch', String(key));

      row.appendChild(info);
      row.appendChild(sw);
      row.addEventListener('click', () => {
        updateSettingsPatch({ [key]: !settings[key] } as Partial<InjectedSettings>);
      });
      return row;
    };

    panel.appendChild(
      makeToggle(
        'serviceEnabled',
        'Enable voice transcription',
        'Show transcripts and Transcribe buttons in chats'
      )
    );
    panel.appendChild(
      makeToggle(
        'autoTranscribe',
        'Auto-transcribe incoming voice notes',
        'Transcribe new voice notes without marking read or played'
      )
    );
    panel.appendChild(
      makeToggle(
        'summarize',
        'Summarize voice notes',
        'Add a concise one-sentence summary beneath the transcript'
      )
    );
    panel.appendChild(
      makeToggle(
        'suppressVoiceNotifications',
        'Suppress default voice-note notifications',
        'Wait for transcription before showing the WhatsApp notification'
      )
    );
    panel.appendChild(
      makeToggle(
        'autoStart',
        'Launch at Windows startup',
        'Start WhatsApp Plus automatically when signing into Windows'
      )
    );

    const secLang = document.createElement('div');
    secLang.className = 'wa-plus-panel-section';
    secLang.textContent = 'Translation';
    panel.appendChild(secLang);

    const langField = document.createElement('div');
    langField.className = 'wa-plus-field';
    const langLabel = document.createElement('div');
    langLabel.className = 'wa-plus-toggle-title';
    langLabel.textContent = 'Preferred language';
    const langDesc = document.createElement('div');
    langDesc.className = 'wa-plus-toggle-desc';
    langDesc.textContent = 'Target language used when translating messages and voice notes';
    const langSelect = document.createElement('select');
    langSelect.id = 'wa-plus-lang-select';
    langSelect.className = 'wa-plus-select';
    langSelect.addEventListener('change', () => {
      updateSettingsPatch({ preferredLanguage: langSelect.value });
    });
    langField.appendChild(langLabel);
    langField.appendChild(langDesc);
    langField.appendChild(langSelect);
    panel.appendChild(langField);

    const secModel = document.createElement('div');
    secModel.className = 'wa-plus-panel-section';
    secModel.textContent = 'AI provider & model';
    panel.appendChild(secModel);

    // Provider selector
    const provField = document.createElement('div');
    provField.className = 'wa-plus-field';
    const provLabel = document.createElement('div');
    provLabel.className = 'wa-plus-toggle-title';
    provLabel.textContent = 'Transcription provider';
    const provSelect = document.createElement('select');
    provSelect.id = 'wa-plus-provider-select';
    provSelect.className = 'wa-plus-select';
    provSelect.addEventListener('change', () => {
      const nextProvider = provSelect.value as AiProviderId;
      const def = getProviderDef(nextProvider);
      updateSettingsPatch({ provider: nextProvider, model: def.defaultModel });
      const advDetails = panel.querySelector('#wa-plus-advanced-details') as HTMLDetailsElement | null;
      if (advDetails && nextProvider === 'openai-compatible') {
        advDetails.open = true;
      }
    });
    const provNote = document.createElement('div');
    provNote.id = 'wa-plus-provider-note';
    provNote.className = 'wa-plus-provider-note';
    provNote.style.display = 'none';
    provField.appendChild(provLabel);
    provField.appendChild(provSelect);
    provField.appendChild(provNote);
    panel.appendChild(provField);

    // Model selector
    const modelField = document.createElement('div');
    modelField.className = 'wa-plus-field';
    const modelLabel = document.createElement('div');
    modelLabel.className = 'wa-plus-toggle-title';
    modelLabel.textContent = 'Model';
    const modelSelect = document.createElement('select');
    modelSelect.id = 'wa-plus-model-select';
    modelSelect.className = 'wa-plus-select';
    modelSelect.addEventListener('change', () => {
      updateSettingsPatch({ model: modelSelect.value });
    });
    modelField.appendChild(modelLabel);
    modelField.appendChild(modelSelect);
    panel.appendChild(modelField);

    // Active provider API key
    const keyField = document.createElement('div');
    keyField.className = 'wa-plus-field';
    const keyLabel = document.createElement('div');
    keyLabel.id = 'wa-plus-api-label';
    keyLabel.className = 'wa-plus-toggle-title';
    keyLabel.textContent = 'API key';
    const keyStatus = document.createElement('div');
    keyStatus.id = 'wa-plus-api-status';
    const keyInput = document.createElement('input');
    keyInput.id = 'wa-plus-api-input';
    keyInput.type = 'password';
    keyInput.className = 'wa-plus-input';
    keyInput.autocomplete = 'off';

    const keyActions = document.createElement('div');
    keyActions.className = 'wa-plus-key-actions';

    const saveBtn = document.createElement('button');
    saveBtn.type = 'button';
    saveBtn.className = 'wa-plus-action-btn';
    saveBtn.textContent = 'Save API key';
    saveBtn.addEventListener('click', () => {
      const val = keyInput.value.trim();
      if (!val) {
        apiKeyFeedback = 'Enter a non-empty API key first';
        refreshTranscribeUiState();
        return;
      }
      const def = getProviderDef(settings.provider);
      apiKeyFeedback = `Saved ${def.envKey} to %LocalAppData%\\WhatsAppPlus\\.env`;
      window.__waPlusBridge?.(
        JSON.stringify({ type: 'save-api-key', provider: settings.provider, apiKey: val })
      );
      keyInput.value = '';
      refreshTranscribeUiState();
      setTimeout(() => {
        apiKeyFeedback = '';
        refreshTranscribeUiState();
      }, 3000);
    });

    const toggleVisBtn = document.createElement('button');
    toggleVisBtn.type = 'button';
    toggleVisBtn.className = 'wa-plus-secondary-btn';
    toggleVisBtn.textContent = 'Show';
    toggleVisBtn.addEventListener('click', () => {
      const hidden = keyInput.type === 'password';
      keyInput.type = hidden ? 'text' : 'password';
      toggleVisBtn.textContent = hidden ? 'Hide' : 'Show';
    });

    keyActions.appendChild(saveBtn);
    keyActions.appendChild(toggleVisBtn);
    keyField.appendChild(keyLabel);
    keyField.appendChild(keyStatus);
    keyField.appendChild(keyInput);
    keyField.appendChild(keyActions);
    panel.appendChild(keyField);

    // Optional separate Summary Provider (great for DeepSeek / Claude / Grok summaries!)
    const secSummary = document.createElement('div');
    secSummary.className = 'wa-plus-panel-section';
    secSummary.textContent = 'Summarization model (optional)';
    panel.appendChild(secSummary);

    const sumField = document.createElement('div');
    sumField.className = 'wa-plus-field';
    const sumProvLabel = document.createElement('div');
    sumProvLabel.className = 'wa-plus-toggle-title';
    sumProvLabel.textContent = 'Summary provider';
    const sumProvDesc = document.createElement('div');
    sumProvDesc.className = 'wa-plus-toggle-desc';
    sumProvDesc.textContent = 'Use DeepSeek, Claude, Grok, or any other model for summaries';
    const sumProvSelect = document.createElement('select');
    sumProvSelect.id = 'wa-plus-summary-provider-select';
    sumProvSelect.className = 'wa-plus-select';
    sumProvSelect.addEventListener('change', () => {
      const val = sumProvSelect.value as AiProviderId | 'same';
      if (val === 'same') {
        updateSettingsPatch({ summaryProvider: 'same', summaryModel: '' });
      } else {
        const def = getProviderDef(val);
        updateSettingsPatch({ summaryProvider: val, summaryModel: def.defaultSummaryModel });
      }
    });
    sumField.appendChild(sumProvLabel);
    sumField.appendChild(sumProvDesc);
    sumField.appendChild(sumProvSelect);

    const sumExtra = document.createElement('div');
    sumExtra.id = 'wa-plus-summary-extra';
    sumExtra.style.display = 'none';
    sumExtra.style.flexDirection = 'column';
    sumExtra.style.gap = '10px';
    sumExtra.style.marginTop = '6px';

    const sumModelLabel = document.createElement('div');
    sumModelLabel.className = 'wa-plus-sub-label';
    sumModelLabel.textContent = 'Summary model';
    const sumModelSelect = document.createElement('select');
    sumModelSelect.id = 'wa-plus-summary-model-select';
    sumModelSelect.className = 'wa-plus-select';
    sumModelSelect.addEventListener('change', () => {
      updateSettingsPatch({ summaryModel: sumModelSelect.value });
    });

    const sumKeyLabel = document.createElement('div');
    sumKeyLabel.id = 'wa-plus-summary-api-label';
    sumKeyLabel.className = 'wa-plus-sub-label';
    const sumKeyStatus = document.createElement('div');
    sumKeyStatus.id = 'wa-plus-summary-api-status';
    const sumKeyInput = document.createElement('input');
    sumKeyInput.id = 'wa-plus-summary-api-input';
    sumKeyInput.type = 'password';
    sumKeyInput.className = 'wa-plus-input';
    sumKeyInput.autocomplete = 'off';

    const sumKeyActions = document.createElement('div');
    sumKeyActions.className = 'wa-plus-key-actions';
    const sumSaveBtn = document.createElement('button');
    sumSaveBtn.type = 'button';
    sumSaveBtn.className = 'wa-plus-action-btn';
    sumSaveBtn.textContent = 'Save summary key';
    sumSaveBtn.addEventListener('click', () => {
      const val = sumKeyInput.value.trim();
      if (!val || settings.summaryProvider === 'same') {
        summaryKeyFeedback = 'Enter a non-empty API key first';
        refreshTranscribeUiState();
        return;
      }
      const def = getProviderDef(settings.summaryProvider);
      summaryKeyFeedback = `Saved ${def.envKey}`;
      window.__waPlusBridge?.(
        JSON.stringify({ type: 'save-api-key', provider: settings.summaryProvider, apiKey: val })
      );
      sumKeyInput.value = '';
      refreshTranscribeUiState();
      setTimeout(() => {
        summaryKeyFeedback = '';
        refreshTranscribeUiState();
      }, 3000);
    });
    sumKeyActions.appendChild(sumSaveBtn);

    sumExtra.appendChild(sumModelLabel);
    sumExtra.appendChild(sumModelSelect);
    sumExtra.appendChild(sumKeyLabel);
    sumExtra.appendChild(sumKeyStatus);
    sumExtra.appendChild(sumKeyInput);
    sumExtra.appendChild(sumKeyActions);
    sumField.appendChild(sumExtra);
    panel.appendChild(sumField);

    // Advanced OpenAI-compatible API settings
    const advDetails = document.createElement('details');
    advDetails.id = 'wa-plus-advanced-details';
    advDetails.className = 'wa-plus-advanced';
    const advHasValues = Boolean(
      settings.provider === 'openai-compatible' ||
        settings.advancedApi?.baseUrl ||
        settings.advancedApi?.customModel ||
        settings.advancedApi?.headersJson ||
        settings.advancedApi?.organization
    );
    advDetails.open = advHasValues;

    const advSummary = document.createElement('summary');
    advSummary.textContent = 'Advanced (OpenAI-compatible API)';
    advDetails.appendChild(advSummary);

    const advBody = document.createElement('div');
    advBody.className = 'wa-plus-advanced-body';

    const makeSubField = (label: string, el: HTMLElement, hint?: string): HTMLElement => {
      const wrap = document.createElement('div');
      wrap.className = 'wa-plus-sub-field';
      const lbl = document.createElement('div');
      lbl.className = 'wa-plus-sub-label';
      lbl.textContent = label;
      wrap.appendChild(lbl);
      wrap.appendChild(el);
      if (hint) {
        const h = document.createElement('div');
        h.className = 'wa-plus-toggle-desc';
        h.textContent = hint;
        wrap.appendChild(h);
      }
      return wrap;
    };

    const advBaseUrl = document.createElement('input');
    advBaseUrl.id = 'wa-plus-adv-baseurl';
    advBaseUrl.type = 'text';
    advBaseUrl.className = 'wa-plus-input';
    advBody.appendChild(
      makeSubField(
        'Base URL',
        advBaseUrl,
        'e.g. https://api.openai.com/v1, https://api.deepseek.com/v1, http://localhost:11434/v1'
      )
    );

    const advCustomModel = document.createElement('input');
    advCustomModel.id = 'wa-plus-adv-model';
    advCustomModel.type = 'text';
    advCustomModel.className = 'wa-plus-input';
    advCustomModel.placeholder = 'Optional custom model ID override';
    advBody.appendChild(makeSubField('Custom model ID', advCustomModel));

    const advAudioMode = document.createElement('select');
    advAudioMode.id = 'wa-plus-adv-audiomode';
    advAudioMode.className = 'wa-plus-select';
    for (const [val, label] of [
      ['auto', 'Auto (detect Whisper vs Multimodal)'],
      ['whisper', 'Whisper (/audio/transcriptions)'],
      ['multimodal', 'Multimodal Chat (/chat/completions)'],
    ]) {
      const o = document.createElement('option');
      o.value = val;
      o.textContent = label;
      advAudioMode.appendChild(o);
    }
    advBody.appendChild(makeSubField('Audio transport mode', advAudioMode));

    const advSummaryModel = document.createElement('input');
    advSummaryModel.id = 'wa-plus-adv-summary-model';
    advSummaryModel.type = 'text';
    advSummaryModel.className = 'wa-plus-input';
    advSummaryModel.placeholder = 'Optional custom summary model ID';
    advBody.appendChild(makeSubField('Custom summary model ID', advSummaryModel));

    const advOrg = document.createElement('input');
    advOrg.id = 'wa-plus-adv-org';
    advOrg.type = 'text';
    advOrg.className = 'wa-plus-input';
    advOrg.placeholder = 'Optional OpenAI Organization ID';
    advBody.appendChild(makeSubField('Organization ID', advOrg));

    const advHeaders = document.createElement('textarea');
    advHeaders.id = 'wa-plus-adv-headers';
    advHeaders.className = 'wa-plus-textarea';
    advHeaders.placeholder = '{"X-Title": "WhatsApp Plus"}';
    advBody.appendChild(makeSubField('Custom headers (JSON)', advHeaders));

    const advStatus = document.createElement('div');
    advStatus.id = 'wa-plus-adv-status';
    advStatus.className = 'wa-plus-key-status';
    advBody.appendChild(advStatus);

    const advActions = document.createElement('div');
    advActions.className = 'wa-plus-key-actions';

    const advSaveBtn = document.createElement('button');
    advSaveBtn.type = 'button';
    advSaveBtn.className = 'wa-plus-action-btn';
    advSaveBtn.textContent = 'Save advanced';
    advSaveBtn.addEventListener('click', () => {
      const rawHeaders = advHeaders.value.trim();
      if (rawHeaders) {
        try {
          const parsed = JSON.parse(rawHeaders);
          if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
            throw new Error('Must be a JSON object');
          }
        } catch {
          advancedFeedback = 'Error: Custom headers must be valid JSON object';
          refreshTranscribeUiState();
          return;
        }
      }
      advancedFeedback = 'Advanced API settings saved';
      updateSettingsPatch({
        advancedApi: {
          baseUrl: advBaseUrl.value.trim(),
          customModel: advCustomModel.value.trim(),
          summaryModel: advSummaryModel.value.trim(),
          audioMode: advAudioMode.value as AudioTransportMode,
          headersJson: rawHeaders,
          organization: advOrg.value.trim(),
        },
      });
      setTimeout(() => {
        advancedFeedback = '';
        refreshTranscribeUiState();
      }, 3000);
    });

    const advResetBtn = document.createElement('button');
    advResetBtn.type = 'button';
    advResetBtn.className = 'wa-plus-secondary-btn';
    advResetBtn.textContent = 'Reset';
    advResetBtn.addEventListener('click', () => {
      advancedFeedback = 'Advanced API settings cleared';
      updateSettingsPatch({
        advancedApi: {
          baseUrl: '',
          customModel: '',
          summaryModel: '',
          audioMode: 'auto',
          headersJson: '',
          organization: '',
        },
      });
      setTimeout(() => {
        advancedFeedback = '';
        refreshTranscribeUiState();
      }, 3000);
    });

    advActions.appendChild(advSaveBtn);
    advActions.appendChild(advResetBtn);
    advBody.appendChild(advActions);
    advDetails.appendChild(advBody);
    panel.appendChild(advDetails);

    paneRoot.appendChild(panel);
    refreshTranscribeUiState();

    // Trigger slide-in transition on the next paint frame
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (!panel.classList.contains('wa-plus-closing')) {
          panel.classList.add('wa-plus-open');
        }
      });
    });

    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape' && document.body.contains(panel)) {
        ev.stopPropagation();
        document.removeEventListener('keydown', onKeyDown, true);
        closeTranscribePanel(panel);
      } else if (!document.body.contains(panel)) {
        document.removeEventListener('keydown', onKeyDown, true);
      }
    };
    document.addEventListener('keydown', onKeyDown, true);
  }

  function scanSettingsUi(): void {
    const chatsHeader = Array.from(document.querySelectorAll('header')).find((h) => {
      const r = h.getBoundingClientRect();
      return r.left < 450 && r.width > 200 && /\bChats\b/.test(h.innerText || '');
    });
    const enterLabel = Array.from(document.querySelectorAll('span')).find((s) => {
      const r = s.getBoundingClientRect();
      return r.left < 450 && r.width > 0 && s.textContent?.trim() === 'Enter is send';
    });

    if (!chatsHeader || !enterLabel) {
      if (!chatsHeader) {
        transcribePanelOpen = false;
        document.getElementById('wa-plus-transcribe-panel')?.remove();
      }
      return;
    }

    ensureStyles();
    const enterCell = enterLabel.closest('[data-testid="cell-frame-container"]');
    const enterWrapper = enterCell?.closest('button') || enterCell?.parentElement;
    const enterItem = enterWrapper?.parentElement;
    const listContainer = enterItem?.parentElement;
    const paneRoot = chatsHeader.parentElement as HTMLElement | null;

    if (listContainer && !listContainer.querySelector('.wa-plus-settings-row')) {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'wa-plus-settings-row';

      const textWrap = document.createElement('div');
      textWrap.className = 'wa-plus-settings-row-text';
      const title = document.createElement('div');
      title.className = 'wa-plus-settings-row-title';
      title.textContent = 'Transcribe';
      const sub = document.createElement('div');
      sub.className = 'wa-plus-settings-row-sub';
      textWrap.appendChild(title);
      textWrap.appendChild(sub);

      const chevron = document.createElement('span');
      chevron.style.color = '#8696a0';
      chevron.innerHTML =
        '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M10 6L8.59 7.41 13.17 12l-4.58 4.59L10 18l6-6z"/></svg>';

      row.appendChild(textWrap);
      row.appendChild(chevron);
      row.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        transcribePanelOpen = true;
        if (paneRoot) renderTranscribePanel(paneRoot);
      });

      listContainer.appendChild(row);
      refreshTranscribeUiState();
    }

    if (transcribePanelOpen && paneRoot) {
      renderTranscribePanel(paneRoot);
    }
  }

  // Find the actual speech bubble card element inside a [data-id] row so UI aligns cleanly
  function findBubbleCard(bubbleRow: Element): HTMLElement {
    const playEl = bubbleRow.querySelector(
      'button[aria-label*="play" i], button[aria-label*="voice" i], span[data-icon*="audio" i], span[data-icon*="ptt" i], audio'
    );
    let cur = playEl as HTMLElement | null;
    while (cur && cur !== bubbleRow) {
      const cs = getComputedStyle(cur);
      const rect = cur.getBoundingClientRect();
      if (
        cs.backgroundColor !== 'rgba(0, 0, 0, 0)' &&
        (cs.borderRadius !== '0px' || rect.width > 180)
      ) {
        return cur;
      }
      cur = cur.parentElement;
    }
    return (playEl?.closest('div') as HTMLElement | null) || (bubbleRow as HTMLElement);
  }

  // 5. Verified CacheStorage + WAWebMediaDataUtils + IDB media lookup
  async function getCachedMediaByFilehash(
    filehash: string | undefined,
    mimeType = 'audio/ogg'
  ): Promise<{ buffer: ArrayBuffer; type: string } | null> {
    if (!filehash || !('caches' in window)) return null;
    try {
      const cache = await caches.open('lru-media-array-buffer-cache');
      const exactUrl = `https://_media_cache_v2_.whatsapp.com/lru-media-array-buffer-cache_${encodeURIComponent(filehash)}`;
      const resp = await cache.match(exactUrl);
      if (resp) {
        const buffer = await resp.arrayBuffer();
        if (buffer.byteLength > 0) {
          return { buffer, type: mimeType };
        }
      }
    } catch {
      // Ignore CacheStorage errors
    }
    return null;
  }

  async function extractAudioFromMsgModel(
    msg: any,
    allowDownload: boolean
  ): Promise<{ buffer: ArrayBuffer; type: string } | null> {
    if (!msg) return null;
    const mime = msg.mimetype || 'audio/ogg';

    const fromCache = await getCachedMediaByFilehash(msg.filehash, mime);
    if (fromCache) return fromCache;

    const mediaUtils = safeRequire('WAWebMediaDataUtils');
    if (msg.mediaData?.mediaBlob && mediaUtils?.opaqueDataToArrayBuffer) {
      try {
        const buf = await mediaUtils.opaqueDataToArrayBuffer(msg.mediaData.mediaBlob);
        if (buf && buf.byteLength > 0) {
          return { buffer: buf, type: mime };
        }
      } catch {
        // Continue to downloadMedia fallback
      }
    }

    if (allowDownload && typeof msg.downloadMedia === 'function') {
      try {
        await msg.downloadMedia({
          downloadEvenIfExpensive: true,
          rmrReason: 1,
          isUserInitiated: false,
        });
        const postDownloadCache = await getCachedMediaByFilehash(msg.filehash, mime);
        if (postDownloadCache) return postDownloadCache;
        if (msg.mediaData?.mediaBlob && mediaUtils?.opaqueDataToArrayBuffer) {
          const buf = await mediaUtils.opaqueDataToArrayBuffer(msg.mediaData.mediaBlob);
          if (buf && buf.byteLength > 0) {
            return { buffer: buf, type: mime };
          }
        }
      } catch {
        // Download may still be in progress
      }
    }

    return null;
  }

  function resolveChatDisplayName(msg: any): string {
    if (msg?.notifyName) return String(msg.notifyName);
    try {
      const chatMod = safeRequire('WAWebChatCollection');
      const remote = msg?.id?.remote || msg?.from || msg?.to;
      const chat = remote && chatMod?.ChatCollection?.get(remote);
      if (chat) {
        return String(
          chat.formattedTitle || chat.name || chat.contact?.name || chat.contact?.pushname || 'WhatsApp'
        );
      }
    } catch {
      // Fallback
    }
    const rawFrom = String(msg?.from || msg?.id?.remote || 'WhatsApp');
    return rawFrom.split('@')[0] || 'WhatsApp';
  }

  async function processIncomingVoiceModel(msg: any): Promise<void> {
    if (!settings.serviceEnabled || !settings.autoTranscribe) return;
    if (!msg || (msg.type !== 'ptt' && msg.type !== 'audio')) return;
    if (msg.fromMe) return;

    const messageId = String(msg.id?._serialized || msg.id || '');
    if (
      !messageId ||
      seenMessageIds.has(messageId) ||
      lookupTranscript(messageId) ||
      isPending(messageId)
    ) {
      return;
    }
    if (typeof msg.t === 'number' && msg.t < startTimeSec - 15) {
      return;
    }

    seenMessageIds.add(messageId);
    markPending(messageId);

    await new Promise((r) => setTimeout(r, 700));
    let media = await extractAudioFromMsgModel(msg, true);
    if (!media) {
      await new Promise((r) => setTimeout(r, 1500));
      media = await extractAudioFromMsgModel(msg, true);
    }
    if (!media) {
      clearPending(messageId);
      seenMessageIds.delete(messageId);
      return;
    }

    const chatId = String(msg.id?.remote || msg.from || '');
    const senderName = resolveChatDisplayName(msg);

    window.__waPlusBridge?.(
      JSON.stringify({
        type: 'transcribe-request',
        messageId,
        chatId,
        senderName,
        audioBase64: arrayBufferToBase64(media.buffer),
        mimeType: media.type,
        isNewIncoming: true,
      })
    );
  }

  function attachMsgCollectionListener(): void {
    if (msgListenerAttached) return;
    const msgMod = safeRequire('WAWebMsgCollection');
    const col = msgMod?.MsgCollection;
    if (col?.on) {
      if (window.__waPlusMsgAddHandler && col.off) {
        try {
          col.off('add', window.__waPlusMsgAddHandler);
        } catch {
          // Ignore prior handler removal errors
        }
      }
      const handler = (msg: any) => {
        void processIncomingVoiceModel(msg);
      };
      window.__waPlusMsgAddHandler = handler;
      msgListenerAttached = true;
      col.on('add', handler);
      log('Attached real-time MsgCollection listener');
    }
  }

  function pollNewVoiceNotesInMemory(): void {
    attachNativeNotificationHooks();
    if (!settings.serviceEnabled || !settings.autoTranscribe) return;
    attachMsgCollectionListener();

    const msgMod = safeRequire('WAWebMsgCollection');
    const models: any[] = msgMod?.MsgCollection?.getModelsArray?.() || [];
    for (const msg of models) {
      if (
        msg &&
        (msg.type === 'ptt' || msg.type === 'audio') &&
        !msg.fromMe &&
        typeof msg.t === 'number' &&
        msg.t >= startTimeSec - 15
      ) {
        void processIncomingVoiceModel(msg);
      }
    }
  }

  function openIdb(name: string): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(name);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  // 6. DOM Rendering & Manual "Transcribe" button for open chats
  async function extractAudioFromDomOrModel(
    bubbleEl: Element,
    domId: string,
    fullId?: string
  ): Promise<{ buffer: ArrayBuffer; type: string } | null> {
    const audioEl = bubbleEl.querySelector('audio');
    const src = audioEl?.getAttribute('src') || audioEl?.currentSrc;
    if (src && blobUrlToBuffer.has(src)) {
      return blobUrlToBuffer.get(src)!;
    }
    if (src && src.startsWith('blob:')) {
      try {
        const resp = await fetch(src);
        const blob = await resp.blob();
        return { buffer: await blob.arrayBuffer(), type: blob.type || 'audio/ogg' };
      } catch {
        // Fallback to MsgCollection
      }
    }

    const model = resolveMessageModel(fullId || domId);
    if (model) {
      const fromModel = await extractAudioFromMsgModel(model, true);
      if (fromModel) return fromModel;
    }

    try {
      const stanza = getStanzaId(fullId || domId);
      const db = await openIdb('model-storage');
      const row = await new Promise<any>((resolve) => {
        const tx = db.transaction('message', 'readonly');
        const store = tx.objectStore('message');
        if (fullId) {
          const directReq = store.get(fullId);
          directReq.onsuccess = () => {
            if (directReq.result) return resolve(directReq.result);
            const curReq = store.openCursor(null, 'prev');
            curReq.onsuccess = () => {
              const c = curReq.result;
              if (!c) return resolve(null);
              if (String(c.key).endsWith(`_${stanza}`)) return resolve(c.value);
              c.continue();
            };
            curReq.onerror = () => resolve(null);
          };
          directReq.onerror = () => resolve(null);
        } else {
          const curReq = store.openCursor(null, 'prev');
          curReq.onsuccess = () => {
            const c = curReq.result;
            if (!c) return resolve(null);
            if (String(c.key).endsWith(`_${stanza}`)) return resolve(c.value);
            c.continue();
          };
          curReq.onerror = () => resolve(null);
        }
      });
      db.close();
      if (row?.filehash) {
        return await getCachedMediaByFilehash(row.filehash, row.mimetype || 'audio/ogg');
      }
    } catch {
      // Ignore
    }
    return null;
  }

  function renderBubbleTranscript(
    bubbleEl: Element,
    domId: string,
    payload: TranscriptPayload
  ): void {
    ensureStyles();
    const card = findBubbleCard(bubbleEl);
    const stanza = getStanzaId(domId);

    bubbleEl
      .querySelectorAll(`.wa-plus-footer[data-wa-stanza="${CSS.escape(stanza)}"]`)
      .forEach((el) => el.remove());

    const text = payload.transcript;
    const formattedText = text.startsWith('"') && text.endsWith('"') ? text : `"${text}"`;
    const showSummary = Boolean(settings.summarize && payload.summary);
    const existingAll = bubbleEl.querySelectorAll(
      `.wa-plus-container[data-wa-stanza="${CSS.escape(stanza)}"]`
    );
    let container = existingAll[0] as HTMLElement | undefined;
    for (let i = 1; i < existingAll.length; i++) {
      existingAll[i].remove();
    }

    if (!container) {
      container = document.createElement('div');
      container.className = 'wa-plus-container';
      container.setAttribute('data-wa-id', domId);
      container.setAttribute('data-wa-stanza', stanza);

      const body = document.createElement('div');
      body.className = 'wa-plus-text';
      body.setAttribute('dir', 'auto');
      body.textContent = formattedText;
      container.appendChild(body);
      card.appendChild(container);
    } else {
      if (container.parentElement !== card) {
        card.appendChild(container);
      }
      const body = container.querySelector('.wa-plus-text');
      if (body) body.textContent = formattedText;
    }

    let summaryEl = container.querySelector('.wa-plus-summary') as HTMLElement | null;
    if (showSummary && payload.summary) {
      if (!summaryEl) {
        summaryEl = document.createElement('div');
        summaryEl.className = 'wa-plus-summary';
        const lbl = document.createElement('div');
        lbl.className = 'wa-plus-summary-label';
        lbl.textContent = 'Summary';
        const txt = document.createElement('div');
        txt.className = 'wa-plus-summary-text';
        txt.setAttribute('dir', 'auto');
        txt.textContent = payload.summary;
        summaryEl.appendChild(lbl);
        summaryEl.appendChild(txt);
        container.appendChild(summaryEl);
      } else {
        const txt = summaryEl.querySelector('.wa-plus-summary-text');
        if (txt) txt.textContent = payload.summary;
      }
    } else if (summaryEl) {
      summaryEl.remove();
    }

    // Add Translate button & cached translation inside transcribed voice-note bubble
    const model = resolveMessageModel(domId);
    const canonicalId = model ? String(model.id?._serialized || model.id) : domId;
    ensureTranslationControls(container, bubbleEl, domId, canonicalId, () => payload.transcript, false);
  }

  function storeTranslation(messageId: string, data: TranslationPayload): void {
    translations.set(messageId, data);
    translationsByStanza.set(getStanzaId(messageId), data);
  }

  function lookupTranslation(domId: string, fullId?: string): TranslationPayload | undefined {
    const lang = settings.preferredLanguage || 'English';
    const hit =
      (fullId ? translations.get(fullId) : undefined) ||
      translations.get(domId) ||
      translationsByStanza.get(getStanzaId(fullId || domId));
    if (hit && hit.targetLanguage === lang) return hit;
    return undefined;
  }

  function renderTranslationBox(
    hostEl: HTMLElement,
    stanza: string,
    data: TranslationPayload | undefined
  ): void {
    const existing = hostEl.querySelector(
      `.wa-plus-translation[data-wa-stanza="${CSS.escape(stanza)}"]`
    ) as HTMLElement | null;
    if (!data || hiddenTranslationStanzas.has(stanza)) {
      existing?.remove();
      return;
    }

    if (!existing) {
      const box = document.createElement('div');
      box.className = 'wa-plus-translation';
      box.setAttribute('data-wa-stanza', stanza);
      const lbl = document.createElement('div');
      lbl.className = 'wa-plus-translation-label';
      lbl.textContent = `Translated (${data.targetLanguage})`;
      const txt = document.createElement('div');
      txt.className = 'wa-plus-translation-text';
      txt.setAttribute('dir', 'auto');
      txt.textContent = data.translatedText;
      box.appendChild(lbl);
      box.appendChild(txt);
      const bar = hostEl.querySelector(`.wa-plus-translate-bar[data-wa-stanza="${CSS.escape(stanza)}"]`);
      if (bar) {
        hostEl.insertBefore(box, bar);
      } else {
        hostEl.appendChild(box);
      }
    } else {
      const lbl = existing.querySelector('.wa-plus-translation-label');
      const txt = existing.querySelector('.wa-plus-translation-text');
      if (lbl) lbl.textContent = `Translated (${data.targetLanguage})`;
      if (txt) txt.textContent = data.translatedText;
    }
  }

  function ensureTranslationControls(
    hostEl: HTMLElement,
    bubbleEl: Element,
    domId: string,
    canonicalId: string,
    getText: () => string,
    isAudioWithoutTranscript: boolean
  ): void {
    const stanza = getStanzaId(domId);
    const cached = lookupTranslation(domId, canonicalId);
    renderTranslationBox(hostEl, stanza, cached);

    let bar = hostEl.querySelector(
      `.wa-plus-translate-bar[data-wa-stanza="${CSS.escape(stanza)}"]`
    ) as HTMLElement | null;
    if (!bar) {
      bar = document.createElement('div');
      bar.className = 'wa-plus-translate-bar';
      bar.setAttribute('data-wa-stanza', stanza);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'wa-plus-translate-btn';
      btn.setAttribute('data-wa-id', canonicalId);
      btn.setAttribute('data-wa-stanza', stanza);
      btn.addEventListener('click', async (ev) => {
        ev.stopPropagation();
        ev.preventDefault();
        const curCached = lookupTranslation(domId, canonicalId);
        if (curCached) {
          if (hiddenTranslationStanzas.has(stanza)) {
            hiddenTranslationStanzas.delete(stanza);
          } else {
            hiddenTranslationStanzas.add(stanza);
          }
          renderTranslationBox(hostEl, stanza, curCached);
          btn.textContent = hiddenTranslationStanzas.has(stanza)
            ? 'Show translation'
            : 'Hide translation';
          return;
        }
        if (pendingTranslateStanzas.has(stanza)) return;
        pendingTranslateStanzas.add(stanza);
        hiddenTranslationStanzas.delete(stanza);
        btn.disabled = true;
        btn.textContent = 'Translating...';

        const text = getText().trim();
        if (!text && isAudioWithoutTranscript) {
          const media = await extractAudioFromDomOrModel(bubbleEl, domId, canonicalId);
          if (!media) {
            pendingTranslateStanzas.delete(stanza);
            btn.disabled = false;
            btn.textContent = 'Retry Translate';
            return;
          }
          const model = resolveMessageModel(canonicalId);
          const headerTitle =
            document.querySelector('#main header span[title]')?.getAttribute('title') ||
            resolveChatDisplayName(model) ||
            'WhatsApp';
          window.__waPlusBridge?.(
            JSON.stringify({
              type: 'translate-request',
              messageId: canonicalId,
              chatId: String(model?.id?.remote || model?.from || ''),
              senderName: headerTitle,
              audioBase64: arrayBufferToBase64(media.buffer),
              mimeType: media.type,
              targetLanguage: settings.preferredLanguage || 'English',
            })
          );
          return;
        }

        if (!text) {
          pendingTranslateStanzas.delete(stanza);
          btn.disabled = false;
          btn.textContent = 'Translate';
          return;
        }

        window.__waPlusBridge?.(
          JSON.stringify({
            type: 'translate-request',
            messageId: canonicalId,
            text,
            targetLanguage: settings.preferredLanguage || 'English',
          })
        );
      });
      bar.appendChild(btn);
      hostEl.appendChild(bar);
    }

    const btn = bar.querySelector('.wa-plus-translate-btn') as HTMLButtonElement | null;
    if (btn) {
      if (pendingTranslateStanzas.has(stanza)) {
        btn.disabled = true;
        btn.textContent = 'Translating...';
      } else if (cached) {
        btn.disabled = false;
        btn.textContent = hiddenTranslationStanzas.has(stanza)
          ? 'Show translation'
          : 'Hide translation';
      } else {
        btn.disabled = false;
        btn.textContent = 'Translate';
      }
    }
  }

  function ensureTranscribeButton(bubbleEl: Element, domId: string, fullId?: string): void {
    ensureStyles();
    const card = findBubbleCard(bubbleEl);
    const stanza = getStanzaId(domId);
    if (
      bubbleEl.querySelector(`.wa-plus-container[data-wa-stanza="${CSS.escape(stanza)}"]`) ||
      bubbleEl.querySelector(`.wa-plus-footer[data-wa-stanza="${CSS.escape(stanza)}"]`)
    ) {
      return;
    }

    const footer = document.createElement('div');
    footer.className = 'wa-plus-footer';
    footer.setAttribute('data-wa-stanza', stanza);

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'wa-plus-btn';
    btn.setAttribute('data-wa-id', fullId || domId);
    btn.setAttribute('data-wa-stanza', stanza);

    const active = isPending(domId, fullId);
    btn.textContent = active ? 'Transcribing...' : 'Transcribe';
    if (active) btn.disabled = true;

    btn.addEventListener('click', async (ev) => {
      ev.stopPropagation();
      ev.preventDefault();
      const model = resolveMessageModel(fullId || domId);
      const canonicalId = model ? String(model.id?._serialized || model.id) : fullId || domId;
      if (isPending(domId, canonicalId)) return;

      btn.disabled = true;
      btn.textContent = 'Transcribing...';
      markPending(canonicalId);

      const media = await extractAudioFromDomOrModel(bubbleEl, domId, canonicalId);
      if (!media) {
        clearPending(canonicalId);
        btn.disabled = false;
        btn.textContent = 'Retry Transcribe';
        return;
      }

      const headerTitle =
        document.querySelector('#main header span[title]')?.getAttribute('title') ||
        resolveChatDisplayName(model) ||
        'WhatsApp';

      window.__waPlusBridge?.(
        JSON.stringify({
          type: 'transcribe-request',
          messageId: canonicalId,
          chatId: String(model?.id?.remote || model?.from || ''),
          senderName: headerTitle,
          audioBase64: arrayBufferToBase64(media.buffer),
          mimeType: media.type,
          isNewIncoming: false,
        })
      );
    });

    footer.appendChild(btn);

    const translateBtn = document.createElement('button');
    translateBtn.type = 'button';
    translateBtn.className = 'wa-plus-btn wa-plus-translate-btn';
    translateBtn.setAttribute('data-wa-id', fullId || domId);
    translateBtn.setAttribute('data-wa-stanza', stanza);
    translateBtn.textContent = pendingTranslateStanzas.has(stanza) ? 'Translating...' : 'Translate';
    if (pendingTranslateStanzas.has(stanza)) translateBtn.disabled = true;
    translateBtn.addEventListener('click', async (ev) => {
      ev.stopPropagation();
      ev.preventDefault();
      const model = resolveMessageModel(fullId || domId);
      const canonicalId = model ? String(model.id?._serialized || model.id) : fullId || domId;
      if (pendingTranslateStanzas.has(stanza)) return;
      pendingTranslateStanzas.add(stanza);
      hiddenTranslationStanzas.delete(stanza);
      translateBtn.disabled = true;
      translateBtn.textContent = 'Translating...';

      const media = await extractAudioFromDomOrModel(bubbleEl, domId, canonicalId);
      if (!media) {
        pendingTranslateStanzas.delete(stanza);
        translateBtn.disabled = false;
        translateBtn.textContent = 'Retry Translate';
        return;
      }

      const headerTitle =
        document.querySelector('#main header span[title]')?.getAttribute('title') ||
        resolveChatDisplayName(model) ||
        'WhatsApp';

      window.__waPlusBridge?.(
        JSON.stringify({
          type: 'translate-request',
          messageId: canonicalId,
          chatId: String(model?.id?.remote || model?.from || ''),
          senderName: headerTitle,
          audioBase64: arrayBufferToBase64(media.buffer),
          mimeType: media.type,
          targetLanguage: settings.preferredLanguage || 'English',
        })
      );
    });
    footer.appendChild(translateBtn);

    card.appendChild(footer);
  }

  function scanVisibleVoiceNotes(): void {
    if (!settings.serviceEnabled) return;
    const main = document.getElementById('main');
    if (!main) return;

    const audioNodes = main.querySelectorAll(
      'audio, [data-testid="audio-play"], span[data-icon*="audio" i], span[data-icon*="ptt" i], button[aria-label*="voice" i], button[aria-label*="play" i]'
    );
    if (audioNodes.length === 0) return;

    const modelMap = buildStanzaModelMap();
    const visitedBubbles = new Set<Element>();

    for (const node of Array.from(audioNodes)) {
      const bubble = node.closest('[data-id]');
      if (!bubble || visitedBubbles.has(bubble)) continue;
      visitedBubbles.add(bubble);

      const domId = bubble.getAttribute('data-id');
      if (!domId) continue;

      const model = modelMap.get(domId) || modelMap.get(getStanzaId(domId));
      if (model && model.type !== 'ptt' && model.type !== 'audio') continue;

      const fullId = model ? String(model.id?._serialized || model.id) : undefined;
      const cached = lookupTranscript(domId, fullId);
      if (cached) {
        renderBubbleTranscript(bubble, domId, cached);
        if (settings.summarize && !cached.summary && fullId && !pendingSummaryIds.has(fullId)) {
          pendingSummaryIds.add(fullId);
          window.__waPlusBridge?.(
            JSON.stringify({ type: 'summarize-request', messageId: fullId })
          );
        }
      } else {
        ensureTranscribeButton(bubble, domId, fullId);
      }
    }
  }

  function findTextBubbleCard(bubbleRow: Element, anchorEl: Element): HTMLElement {
    let cur = anchorEl as HTMLElement | null;
    while (cur && cur !== bubbleRow) {
      const cs = getComputedStyle(cur);
      const rect = cur.getBoundingClientRect();
      if (
        cs.backgroundColor !== 'rgba(0, 0, 0, 0)' &&
        (cs.borderRadius !== '0px' || rect.width > 80)
      ) {
        return cur;
      }
      cur = cur.parentElement;
    }
    return (anchorEl.parentElement as HTMLElement | null) || (bubbleRow as HTMLElement);
  }

  function extractReadableMessageText(bubbleRow: Element, model?: any): string {
    if (model) {
      if (model.type === 'chat' && typeof model.body === 'string' && model.body.trim()) {
        return model.body.trim();
      }
      if (typeof model.caption === 'string' && model.caption.trim()) {
        return model.caption.trim();
      }
    }
    const textEls = Array.from(
      bubbleRow.querySelectorAll('span.selectable-text, [data-testid="msg-text"]')
    ).filter(
      (el) =>
        !el.closest(
          '.wa-plus-container, .wa-plus-translation, .wa-plus-translate-bar, .wa-plus-footer, [aria-label*="Quoted" i]'
        )
    );
    const joined = textEls
      .map((el) => (el.textContent || '').trim())
      .filter(Boolean)
      .join('\n')
      .trim();
    return joined;
  }

  function scanVisibleTextMessages(): void {
    if (!settings.serviceEnabled) return;
    const main = document.getElementById('main');
    if (!main) return;

    const rows = main.querySelectorAll('[data-id]');
    if (rows.length === 0) return;

    const modelMap = buildStanzaModelMap();

    for (const bubble of Array.from(rows)) {
      const domId = bubble.getAttribute('data-id');
      if (!domId) continue;

      // Skip voice notes (handled by scanVisibleVoiceNotes)
      if (
        bubble.querySelector(
          'audio, [data-testid="audio-play"], span[data-icon*="audio" i], span[data-icon*="ptt" i], button[aria-label*="voice" i], .wa-plus-container, .wa-plus-footer'
        )
      ) {
        continue;
      }

      const model = modelMap.get(domId) || modelMap.get(getStanzaId(domId));
      if (model && (model.type === 'ptt' || model.type === 'audio' || model.type === 'revoked')) {
        continue;
      }

      const textAnchor = bubble.querySelector(
        'span.selectable-text, [data-testid="msg-text"]'
      );
      if (!textAnchor) continue;

      const fullId = model ? String(model.id?._serialized || model.id) : domId;
      const msgText = extractReadableMessageText(bubble, model);
      if (!msgText) continue;

      ensureStyles();
      const card = findTextBubbleCard(bubble, textAnchor);
      ensureTranslationControls(
        card,
        bubble,
        domId,
        fullId,
        () => extractReadableMessageText(bubble, resolveMessageModel(fullId) || model),
        false
      );
    }
  }

  // Host callbacks
  window.__waPlusSyncState = (state) => {
    settings = state.settings;
    if (Array.isArray(state.providers) && state.providers.length > 0) {
      providersCatalog = state.providers;
    }
    if (Array.isArray(state.languages) && state.languages.length > 0) {
      languagesCatalog = state.languages;
    }
    if (state.providerKeys && typeof state.providerKeys === 'object') {
      providerKeys = state.providerKeys;
    }
    if (typeof state.hasApiKey === 'boolean') hasApiKey = state.hasApiKey;
    if (typeof state.maskedApiKey === 'string') maskedApiKey = state.maskedApiKey;
    for (const [id, data] of Object.entries(state.transcripts)) {
      storeTranscript(id, data);
    }
    if (state.translations && typeof state.translations === 'object') {
      for (const [id, data] of Object.entries(state.translations)) {
        storeTranslation(id, data);
      }
    }
    scanVisibleVoiceNotes();
    scanVisibleTextMessages();
    refreshTranscribeUiState();
  };

  window.__waPlusOnTranscript = (messageId, data) => {
    clearPending(messageId);
    pendingSummaryIds.delete(messageId);
    const payload = normalizePayload(data);
    storeTranscript(messageId, payload);

    const stanza = getStanzaId(messageId);
    const bubble =
      document.querySelector(`[data-id="${CSS.escape(messageId)}"]`) ||
      document.querySelector(`[data-id="${CSS.escape(stanza)}"]`);
    if (bubble) {
      const domId = bubble.getAttribute('data-id') || messageId;
      renderBubbleTranscript(bubble, domId, payload);
    }

    if (payload.isNewIncoming) {
      void triggerNativeWhatsAppNotification(messageId, payload);
    }
  };

  window.__waPlusOnTranscriptError = (messageId, errorMessage) => {
    clearPending(messageId);
    const stanza = getStanzaId(messageId);
    const btn = (
      document.querySelector(`.wa-plus-btn[data-wa-id="${CSS.escape(messageId)}"]`) ||
      document.querySelector(`.wa-plus-btn[data-wa-stanza="${CSS.escape(stanza)}"]`)
    ) as HTMLButtonElement | null;
    if (btn) {
      btn.disabled = false;
      btn.textContent = 'Retry Transcribe';
      btn.title = errorMessage;
    }
  };

  window.__waPlusOnTranslation = (messageId, data) => {
    const stanza = getStanzaId(messageId);
    pendingTranslateStanzas.delete(stanza);
    hiddenTranslationStanzas.delete(stanza);
    storeTranslation(messageId, data);
    scanVisibleVoiceNotes();
    scanVisibleTextMessages();
  };

  window.__waPlusOnTranslationError = (messageId, errorMessage) => {
    const stanza = getStanzaId(messageId);
    pendingTranslateStanzas.delete(stanza);
    const btn = (
      document.querySelector(`.wa-plus-translate-btn[data-wa-id="${CSS.escape(messageId)}"]`) ||
      document.querySelector(`.wa-plus-translate-btn[data-wa-stanza="${CSS.escape(stanza)}"]`)
    ) as HTMLButtonElement | null;
    if (btn) {
      btn.disabled = false;
      btn.textContent = 'Retry Translate';
      btn.title = errorMessage;
    }
  };

  // Start observers (debounced and ignoring our own injected elements)
  let scanScheduled = false;
  function scheduleScan(): void {
    if (scanScheduled) return;
    scanScheduled = true;
    setTimeout(() => {
      scanScheduled = false;
      scanVisibleVoiceNotes();
      scanVisibleTextMessages();
      scanSettingsUi();
    }, 150);
  }

  const observer = new MutationObserver((mutations) => {
    for (const m of mutations) {
      const t = m.target as Element | null;
      if (
        t?.closest?.(
          '.wa-plus-container, .wa-plus-footer, .wa-plus-translation, .wa-plus-translate-bar, .wa-plus-settings-row, .wa-plus-transcribe-panel'
        )
      ) {
        continue;
      }
      scheduleScan();
      break;
    }
  });
  observer.observe(document, { childList: true, subtree: true });

  attachNativeNotificationHooks();
  attachMsgCollectionListener();
  scanSettingsUi();
  const pollTimer = setInterval(() => {
    pollNewVoiceNotesInMemory();
    scanVisibleVoiceNotes();
    scanVisibleTextMessages();
    scanSettingsUi();
  }, 2500);

  if (document.readyState === 'loading') {
    document.addEventListener(
      'DOMContentLoaded',
      () => {
        attachNativeNotificationHooks();
        attachMsgCollectionListener();
        scanVisibleVoiceNotes();
        scanVisibleTextMessages();
        scanSettingsUi();
        window.__waPlusBridge?.(JSON.stringify({ type: 'ready' }));
      },
      { once: true }
    );
  }

  window.__waPlusCleanup = () => {
    observer.disconnect();
    clearInterval(pollTimer);
    const msgMod = safeRequire('WAWebMsgCollection');
    if (window.__waPlusMsgAddHandler && msgMod?.MsgCollection?.off) {
      try {
        msgMod.MsgCollection.off('add', window.__waPlusMsgAddHandler);
      } catch {
        // Ignore listener removal errors
      }
      window.__waPlusMsgAddHandler = undefined;
    }
    const msgNotifMod = safeRequire('WAWebMsgNotification');
    if (window.__waPlusOrigGetBannerOptions && msgNotifMod?.WAMsgNotification?.prototype) {
      msgNotifMod.WAMsgNotification.prototype.getBannerOptions =
        window.__waPlusOrigGetBannerOptions;
    }
    const backendMod = safeRequire('WAWebNotificationBackend');
    if (window.__waPlusOrigShowMsgNotification && backendMod) {
      backendMod.showMsgNotification = window.__waPlusOrigShowMsgNotification;
    }
    document
      .querySelectorAll(
        '.wa-plus-container, .wa-plus-footer, .wa-plus-btn, .wa-plus-translation, .wa-plus-translate-bar, .wa-plus-settings-row, .wa-plus-transcribe-panel, #wa-plus-styles'
      )
      .forEach((el) => el.remove());
  };

  log('WhatsApp Plus injected script active');
  window.__waPlusBridge?.(JSON.stringify({ type: 'ready' }));
})();
