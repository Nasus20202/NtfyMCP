import { errorHandler as sharedErrorHandler, type ErrorKinds, type Logger } from '@mcp-commons/worker';

import { NtfyError, NtfyTransportError } from '../ntfy/errors.ts';
import { ServerNotAllowedError } from '../server-policy.ts';

export { HttpError, jsonError } from '@mcp-commons/worker';

/**
 * The path as it may be logged. A topic endpoint's path holds the topic, which on a public server is as good as a
 * password, so only its shape is kept.
 */
export function pathOf(path: string): string {
  if (!path.startsWith('/mcp/')) return path;
  return path.split('/').length > 3 ? '/mcp/<host>/<topic>' : '/mcp/<topic>';
}

/** How the shared error handler recognises ntfy's errors, so it answers with the right status. */
const kinds: ErrorKinds = {
  isApiError: (error) => error instanceof NtfyError,
  isTransportError: (error) => error instanceof NtfyTransportError,
  isNotAllowedError: (error) => error instanceof ServerNotAllowedError,
  pathOf,
};

/** Turns thrown errors into JSON error responses; unexpected ones are logged and reported opaquely. */
export const errorHandler = (logger: Logger) => sharedErrorHandler(logger, kinds);
