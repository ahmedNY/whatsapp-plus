import path from 'node:path';
import systrayPkg from 'systray2';
import type { AppSettings, SettingsStore } from './config.js';
import { PROJECT_ROOT } from './config.js';
import type { Logger } from './logger.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const SysTray = (systrayPkg as any).default || systrayPkg;

interface MenuItem {
  title: string;
  tooltip: string;
  checked?: boolean;
  enabled?: boolean;
  hidden?: boolean;
  items?: MenuItem[];
  click?: () => void | Promise<void>;
  __id?: number;
}

export interface TrayCallbacks {
  onToggleService: (enabled: boolean) => void;
  onReapplyAndRestart: () => Promise<void>;
  onExit: () => Promise<void>;
}

export class TrayController {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private tray: any = null;
  private readonly store: SettingsStore;
  private readonly logger: Logger;
  private readonly callbacks: TrayCallbacks;

  private itemStatus!: MenuItem;
  private itemToggleService!: MenuItem;

  constructor(store: SettingsStore, logger: Logger, callbacks: TrayCallbacks) {
    this.store = store;
    this.logger = logger;
    this.callbacks = callbacks;
  }

  async start(): Promise<void> {
    const s = this.store.get();
    const iconPath = path.join(PROJECT_ROOT, 'assets', 'icon.ico');

    this.itemStatus = {
      title: s.serviceEnabled ? 'Status: Waiting for WhatsApp...' : 'Status: Service Paused',
      tooltip: 'Connection status with WhatsApp Desktop WebView2',
      enabled: false,
    };

    this.itemToggleService = {
      title: s.serviceEnabled ? 'Pause Transcription Service' : 'Resume Transcription Service',
      tooltip: 'Pause or resume voice note transcription',
      enabled: true,
      click: () => {
        const cur = this.store.get();
        const next = this.store.update({ serviceEnabled: !cur.serviceEnabled });
        this.itemToggleService.title = next.serviceEnabled
          ? 'Pause Transcription Service'
          : 'Resume Transcription Service';
        this.updateItem(this.itemToggleService);
        this.setStatusText(
          next.serviceEnabled ? 'Waiting for WhatsApp...' : 'Service Paused'
        );
        this.callbacks.onToggleService(next.serviceEnabled);
      },
    };

    const itemRestart: MenuItem = {
      title: 'Re-apply WebView2 Policy and Restart WhatsApp',
      tooltip: 'Ensure WebView2 remote debugging policy is set and restart WhatsApp Desktop',
      enabled: true,
      click: async () => {
        try {
          await this.callbacks.onReapplyAndRestart();
        } catch (err) {
          this.logger.error('Failed to restart WhatsApp', err);
        }
      },
    };

    const itemExit: MenuItem = {
      title: 'Exit',
      tooltip: 'Stop WhatsApp Plus tray and transcription service',
      enabled: true,
      click: async () => {
        await this.callbacks.onExit();
      },
    };

    this.tray = new SysTray({
      menu: {
        icon: iconPath,
        title: 'WhatsApp Plus',
        tooltip: 'WhatsApp Plus Voice Transcription',
        items: [
          this.itemStatus,
          this.itemToggleService,
          SysTray.separator,
          itemRestart,
          SysTray.separator,
          itemExit,
        ],
      },
      debug: false,
      copyDir: false,
    });

    this.tray.onClick((action: { item?: MenuItem }) => {
      if (action.item?.click) {
        Promise.resolve(action.item.click()).catch((err) => {
          this.logger.error('Tray click handler error', err);
        });
      }
    });

    await this.tray.ready();
    this.logger.info('System tray initialized');
  }

  private updateItem(item: MenuItem): void {
    if (!this.tray) return;
    this.tray.sendAction({ type: 'update-item', item });
  }

  setStatusText(status: string): void {
    if (!this.itemStatus) return;
    this.itemStatus.title = `Status: ${status}`;
    this.updateItem(this.itemStatus);
  }

  syncSettings(s: AppSettings): void {
    if (!this.tray) return;
    this.itemToggleService.title = s.serviceEnabled
      ? 'Pause Transcription Service'
      : 'Resume Transcription Service';
    this.updateItem(this.itemToggleService);
  }

  async stop(): Promise<void> {
    if (!this.tray) return;
    try {
      await this.tray.kill(false);
    } catch {
      // Ignore shutdown error
    }
    this.tray = null;
  }
}
