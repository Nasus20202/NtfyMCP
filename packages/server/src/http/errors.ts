import type { ErrorResponse } from '@ntfy-mcp/shared';
import type { ErrorHandler } from 'hono';
import * as z from 'zod/v4';

import type { Logger } from '../logger.ts';
import { NtfyError, NtfyTransportError } from '../ntfy/errors.ts';
import { ServerNotAllowedError } from '../server-policy.ts';
import type { AppEnv } from './context.ts';

/** An error with the HTTP status and message to return to the caller. */
export class HttpError extends Error {
  override name = 'HttpError';

  readonly status: 400 | 401 | 404 | 413 | 502;
  readonly headers: Record<string, string>;

  constructor(status: HttpError['status'], message: string, headers: Record<string, string> = {}) {
    super(message);
    this.status = status;
    this.headers = headers;
  }
}

export const jsonError = (message: string): ErrorResponse => ({ error: message });

/** Turns thrown errors into JSON error responses; unexpected ones are logged and reported opaquely. */
export function errorHandler(logger: Logger): ErrorHandler<AppEnv> {
  return (error, c) => {
    // Messages of the turned-away cases are fixed strings, so they are safe to log: they say why a caller was refused.
    const refused = (message: string) =>
      logger.warn(message, { ...c.get('client'), path: pathOf(c.req.path) });
    if (error instanceof HttpError) {
      if (error.status === 401) refused(`auth rejected: ${error.message}`);
      if (error.status === 413) refused('request rejected: too large');
      return c.json(jsonError(error.message), error.status, error.headers);
    }
    if (error instanceof ServerNotAllowedError) {
      refused(`server rejected: ${error.message}`);
      return c.json(jsonError(error.message), 400);
    }
    if (error instanceof z.ZodError) return c.json(jsonError('Invalid request'), 400);
    if (error instanceof NtfyError || error instanceof NtfyTransportError)
      return c.json(jsonError(error.message), 502);

    logger.error('unhandled error', { path: pathOf(c.req.path), error: String(error) });
    return c.json(jsonError('Internal error'), 500);
  };
}

/**
 * The path as it may be logged. A topic endpoint's path holds the topic, which on a public server is as good as a
 * password, so only its shape is kept.
 */
export function pathOf(path: string): string {
  if (!path.startsWith('/mcp/')) return path;
  return path.split('/').length > 3 ? '/mcp/<host>/<topic>' : '/mcp/<topic>';
}
