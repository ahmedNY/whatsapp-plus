import { WhatsAppCdpBridge } from './cdp-bridge.js';
import {
  getProviderApiKey,
  loadEnv,
  SettingsStore,
} from './config.js';
import { getProviderDefinition } from './providers.js';
import { TranscriptCache, TranslationCache } from './cache.js';
import {
  ensureWebView2Policy,
  restartWhatsAppDesktop,
} from './installer.js';
import { Logger } from './logger.js';
import { VoiceTranscriber } from './transcriber.js';
import { TrayController } from './tray.js';

async function main(): Promise<void> {
  loadEnv();
  const store = new SettingsStore();
  const logger = new Logger(store.logPath);
  const cache = new TranscriptCache(store.transcriptsPath);
  const translationCache = new TranslationCache(store.translationsPath);

  const activeProvider = store.get().provider;
  const activeDef = getProviderDefinition(activeProvider);
  const apiKey = getProviderApiKey(activeProvider);
  if (!apiKey) {
    logger.warn(
      `${activeDef.envKey} is not set — configure it in WhatsApp Settings -> Chats -> Transcribe or via the Tray menu.`
    );
  }

  try {
    const changed = await ensureWebView2Policy(store.get().cdpPort);
    if (changed) {
      logger.info('Applied WebView2 AdditionalBrowserArguments policy for WhatsApp.Root.exe');
    }
  } catch (err) {
    logger.error('Failed to ensure WebView2 registry policy', err);
  }

  const transcriber = new VoiceTranscriber();
  if (apiKey) {
    transcriber.setApiKey(apiKey, activeProvider);
  }
  let tray: TrayController;

  const bridge = new WhatsAppCdpBridge({
    store,
    cache,
    translationCache,
    transcriber,
    logger,
    onConnectionChange: (_connected, detail) => {
      if (detail) tray?.setStatusText(detail);
    },
    onSettingsSynced: (next) => {
      tray?.syncSettings(next);
    },
  });

  tray = new TrayController(store, logger, {
    onToggleService: async () => {
      await bridge.pushStateToPage();
    },
    onReapplyAndRestart: async () => {
      tray.setStatusText('Restarting WhatsApp...');
      const port = store.get().cdpPort;
      await ensureWebView2Policy(port);
      await restartWhatsAppDesktop(port);
    },
    onExit: async () => {
      logger.info('Shutting down WhatsApp Plus...');
      await bridge.stop();
      await tray.stop();
      process.exit(0);
    },
  });

  await tray.start();
  if (!apiKey && activeProvider !== 'openai-compatible') {
    tray.setStatusText(`Set ${activeDef.envKey} in WhatsApp Settings`);
  }

  // Keep CDP bridge connected even when serviceEnabled is paused so the in-app
  // Settings -> Chats -> Transcribe UI stays accessible to re-enable it.
  bridge.start();

  const shutdown = async () => {
    await bridge.stop();
    await tray.stop();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}

main().catch((err) => {
  console.error('Fatal error starting WhatsApp Plus:', err);
  process.exit(1);
});
