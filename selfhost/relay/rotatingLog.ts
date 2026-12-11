import { appendFile, rename, stat, unlink } from 'node:fs/promises';

/** The size each log file grows to before it is turned over. */
export const MAX_LOG_FILE = 1024 * 1024;
/** How many turned-over files a log keeps by default (`LOG_KEEP_FILES`). */
export const DEFAULT_KEPT_LOG_FILES = 5;

export interface RotatingLogOptions {
  /** A file reaching this size is turned over before the next line. */
  readonly maxBytes?: number;
  /** Turned-over files kept beside the current one (`feedback.jsonl.1` the newest); 0 keeps none. */
  readonly keep?: number;
}

const missing = (error: unknown): boolean => (error as NodeJS.ErrnoException).code === 'ENOENT';

/**
 * A log of JSON lines that never refuses a line: once the file is full it is renamed `<file>.1`, the
 * older ones move up by one and the oldest beyond `keep` is deleted, then the line starts a new file.
 * Lines are written one after another, so two at once never turn the file over twice.
 */
export class RotatingLog {
  private readonly maxBytes: number;
  private readonly keep: number;
  private queue: Promise<void> = Promise.resolve();

  constructor(private readonly file: string, options: RotatingLogOptions = {}) {
    this.maxBytes = options.maxBytes ?? MAX_LOG_FILE;
    this.keep = Math.max(0, Math.floor(options.keep ?? DEFAULT_KEPT_LOG_FILES));
  }

  /** Appends one line (a newline is added), turning the file over first when it would grow past its size. */
  append(line: string): Promise<void> {
    const text = `${line}\n`;
    const write = this.queue.then(async () => {
      const size = await stat(this.file).then((info) => info.size, () => 0);
      if (size > 0 && size + Buffer.byteLength(text) > this.maxBytes) await this.turnOver();
      await appendFile(this.file, text, { mode: 0o600 });
    });
    this.queue = write.catch(() => undefined);
    return write;
  }

  /** The files this log holds now, the current one first. */
  files(): string[] {
    return [this.file, ...Array.from({ length: this.keep }, (_, index) => `${this.file}.${index + 1}`)];
  }

  private async turnOver(): Promise<void> {
    const oldest = `${this.file}.${this.keep}`;
    if (this.keep === 0) return unlink(this.file).catch((error: unknown) => { if (!missing(error)) throw error; });
    await unlink(oldest).catch((error: unknown) => { if (!missing(error)) throw error; });
    for (let index = this.keep - 1; index >= 1; index -= 1) {
      await rename(`${this.file}.${index}`, `${this.file}.${index + 1}`).catch((error: unknown) => { if (!missing(error)) throw error; });
    }
    await rename(this.file, `${this.file}.1`);
  }
}
