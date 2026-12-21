import { publicServerHosts } from '@ntfy-mcp/shared';

/** An error reported by the ntfy server itself (its JSON error body). Its message is safe to show to the user. */
export class NtfyError extends Error {
  override name = 'NtfyError';

  /** ntfy's own error code, such as 40301; 0 when the body had none. */
  readonly code: number;
  /** The HTTP status ntfy answered with. */
  readonly status: number;

  constructor(status: number, code: number, error: string, link?: string) {
    super(
      `ntfy refused the request: ${error} (HTTP ${status}${code ? `, code ${code}` : ''})${hint(status)}` +
        (link ? ` See ${link}` : ''),
    );
    this.status = status;
    this.code = code;
  }
}

/** What a model can do about the common refusals. */
function hint(status: number): string {
  switch (status) {
    case 401:
      return '. The access token is wrong or expired.';
    case 403:
      return '. This account (or anonymous access) may not use this topic, or the server forbids it.';
    case 429:
      return (
        '. A rate limit was hit. ntfy.sh counts free accounts and anonymous use per IP address, and this server ' +
        'shares its addresses with others, so the daily quota may be spent: tell the user, and suggest a paid ' +
        `ntfy.sh plan, their own ntfy server, or a public one such as ${publicServerHosts()} (pick it with the ` +
        'X-Ntfy-URL header, on the sign-in page, or as /mcp/<host>/<topic>).'
      );
    default:
      return '.';
  }
}

/** Anything that stopped us from getting a usable answer from ntfy (network, redirect, unreadable body). */
export class NtfyTransportError extends Error {
  override name = 'NtfyTransportError';
}
