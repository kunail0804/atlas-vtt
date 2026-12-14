import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import { FEEDBACK_PATH, MAX_DIAGNOSTIC_BODY, parseErrorReport, parseFeedback, REPORTS_PATH } from '../../src/app/online/protocol/diagnostics.ts';
import { RateLimit } from './rateLimit.ts';
import { RotatingLog, type RotatingLogOptions } from './rotatingLog.ts';
import { sendJson } from './respond.ts';

const FILES: Readonly<Record<string, { readonly file: string; readonly parse: (value: unknown) => unknown }>> = {
  [FEEDBACK_PATH]: { file: 'feedback.jsonl', parse: parseFeedback },
  [REPORTS_PATH]: { file: 'reports.jsonl', parse: parseErrorReport },
};

/** The body, or null once it is longer than `max` bytes. */
async function readBody(request: IncomingMessage, max: number): Promise<string | null> {
  const chunks: Buffer[] = [];
  let length = 0;
  for await (const chunk of request) {
    length += (chunk as Buffer).length;
    if (length > max) return null;
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks).toString('utf8');
}

export interface Diagnostics {
  /** Whether the path is one of these two. */
  owns(pathname: string): boolean;
  handle(request: IncomingMessage, response: ServerResponse, pathname: string): void;
}

/**
 * The plugin's feedback and its error reports (`POST /api/feedback`, `POST /api/reports`, GM side only).
 * The hosted Atlas service would keep them; a self-hosted relay keeps them in its data folder, one JSON
 * object per line, as the plugin's own parser reads them, so the GM can read or send them on. A full
 * file is turned over (`RotatingLog`), so the newest lines are always kept.
 */
export function createDiagnostics(dataDir: string, now: () => number = Date.now, logs: RotatingLogOptions = {}): Diagnostics {
  const rate = new RateLimit(0.2, 10, now);
  const files = new Map(Object.entries(FILES).map(([route, { file }]) => [route, new RotatingLog(path.join(dataDir, file), logs)]));
  return {
    owns: (pathname) => Object.hasOwn(FILES, pathname),
    handle(request, response, pathname) {
      const target = FILES[pathname];
      if (target === undefined) return sendJson(response, 404, { error: 'not-found' });
      if (request.method !== 'POST') return sendJson(response, 405, { error: 'method-not-allowed' });
      void (async (): Promise<void> => {
        const body = await readBody(request, MAX_DIAGNOSTIC_BODY);
        if (body === null) return sendJson(response, 413, { error: 'too-large' });
        let parsed: unknown = null;
        try {
          parsed = target.parse(JSON.parse(body));
        } catch {
          parsed = null;
        }
        if (parsed === null) return sendJson(response, 400, { error: 'malformed' });
        if (!rate.take()) return sendJson(response, 429, { error: 'rate' });
        await files.get(pathname)?.append(JSON.stringify({ at: new Date(now()).toISOString(), ...(parsed as object) }));
        sendJson(response, 202, { ok: true });
      })().catch(() => {
        if (!response.headersSent) sendJson(response, 500, { error: 'failed' });
      });
    },
  };
}
