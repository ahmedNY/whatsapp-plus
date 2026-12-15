import fs from 'node:fs';
import path from 'node:path';

export class Logger {
  private readonly logPath: string;
  private readonly maxBytes = 2 * 1024 * 1024;

  constructor(logPath: string) {
    this.logPath = logPath;
    fs.mkdirSync(path.dirname(this.logPath), { recursive: true });
  }

  private write(level: string, message: string): void {
    const line = `[${new Date().toISOString()}] [${level}] ${message}\n`;
    if (level === 'ERROR') {
      console.error(line.trimEnd());
    } else {
      console.log(line.trimEnd());
    }
    try {
      if (fs.existsSync(this.logPath) && fs.statSync(this.logPath).size > this.maxBytes) {
        const prev = `${this.logPath}.old`;
        if (fs.existsSync(prev)) fs.unlinkSync(prev);
        fs.renameSync(this.logPath, prev);
      }
      fs.appendFileSync(this.logPath, line, 'utf8');
    } catch {
      // Ignore file-logging errors to avoid crashing background service.
    }
  }

  info(msg: string): void {
    this.write('INFO', msg);
  }

  warn(msg: string): void {
    this.write('WARN', msg);
  }

  error(msg: string, err?: unknown): void {
    const detail = err instanceof Error ? ` (${err.stack || err.message})` : err ? ` (${String(err)})` : '';
    this.write('ERROR', `${msg}${detail}`);
  }
}
