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
    const obj = Object.fromEntries(this.entries.entries());
    const tmp = `${this.filePath}.tmp`;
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
