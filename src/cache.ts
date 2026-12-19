import fs from 'node:fs';
import path from 'node:path';

export interface TranscriptEntry {
  messageId: string;
  chatId: string;
  senderName: string;
  transcript: string;
  summary?: string;
  model: string;
  createdAt: string;
  audioSha256?: string;
}

export interface CachedRenderValue {
  transcript: string;
  summary?: string;
}

export class TranscriptCache {
  private readonly filePath: string;
  private entries = new Map<string, TranscriptEntry>();

  constructor(filePath: string) {
    this.filePath = filePath;
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    this.load();
  }

  private load(): void {
    if (!fs.existsSync(this.filePath)) return;
    try {
      const text = fs.readFileSync(this.filePath, 'utf8').replace(/^\uFEFF/, '');
      const parsed = JSON.parse(text) as Record<string, TranscriptEntry>;
      for (const [id, entry] of Object.entries(parsed)) {
        if (entry && typeof entry.transcript === 'string') {
          this.entries.set(id, entry);
        }
      }
    } catch {
      // Corrupt cache should not crash startup; start empty.
      this.entries.clear();
    }
  }

  private persist(): void {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const obj = Object.fromEntries(this.entries.entries());
    const tmp = `${this.filePath}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 6)}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(obj, null, 2), 'utf8');
    fs.renameSync(tmp, this.filePath);
  }

  get(messageId: string): TranscriptEntry | undefined {
    return this.entries.get(messageId);
  }

  has(messageId: string): boolean {
    return this.entries.has(messageId);
  }

  set(entry: TranscriptEntry): void {
    this.entries.set(entry.messageId, entry);
    this.persist();
  }

  getAllMap(): Record<string, string> {
    const out: Record<string, string> = {};
    for (const [id, entry] of this.entries.entries()) {
      out[id] = entry.transcript;
    }
    return out;
  }

  getAllRenderMap(includeSummary: boolean): Record<string, CachedRenderValue> {
    const out: Record<string, CachedRenderValue> = {};
    for (const [id, entry] of this.entries.entries()) {
      out[id] = {
        transcript: entry.transcript,
        summary: includeSummary ? entry.summary : undefined,
      };
    }
    return out;
  }

  size(): number {
    return this.entries.size;
  }
}

export interface TranslationEntry {
  messageId: string;
  targetLanguage: string;
  translatedText: string;
  createdAt: string;
}

export class TranslationCache {
  private readonly filePath: string;
  // messageId -> { [targetLanguage]: TranslationEntry }
  private entries = new Map<string, Record<string, TranslationEntry>>();

  constructor(filePath: string) {
    this.filePath = filePath;
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    this.load();
  }

  private load(): void {
    if (!fs.existsSync(this.filePath)) return;
    try {
      const text = fs.readFileSync(this.filePath, 'utf8').replace(/^\uFEFF/, '');
      const parsed = JSON.parse(text) as Record<string, Record<string, TranslationEntry>>;
      for (const [id, langs] of Object.entries(parsed)) {
        if (langs && typeof langs === 'object') {
          this.entries.set(id, langs);
        }
      }
    } catch {
      this.entries.clear();
    }
  }

  private persist(): void {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const obj = Object.fromEntries(this.entries.entries());
    const tmp = `${this.filePath}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 6)}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(obj, null, 2), 'utf8');
    fs.renameSync(tmp, this.filePath);
  }

  get(messageId: string, targetLanguage: string): TranslationEntry | undefined {
    return this.entries.get(messageId)?.[targetLanguage];
  }

  set(entry: TranslationEntry): void {
    const existing = this.entries.get(entry.messageId) || {};
    existing[entry.targetLanguage] = entry;
    this.entries.set(entry.messageId, existing);
    this.persist();
  }

  getAllForLanguage(targetLanguage: string): Record<string, { translatedText: string; targetLanguage: string }> {
    const out: Record<string, { translatedText: string; targetLanguage: string }> = {};
    for (const [id, langs] of this.entries.entries()) {
      const hit = langs[targetLanguage];
      if (hit) {
        out[id] = {
          translatedText: hit.translatedText,
          targetLanguage: hit.targetLanguage,
        };
      }
    }
    return out;
  }
}
