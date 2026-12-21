import { normalizeServer } from '@ntfy-mcp/shared';

import { ANY_HOST, type AppConfig } from './config.ts';

/** A caller asked for an ntfy server this Worker will not talk to. The message is safe to show. */
export class ServerNotAllowedError extends Error {
  override name = 'ServerNotAllowedError';
}

const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;
const PRIVATE_SUFFIXES = ['.localhost', '.local', '.internal'];

/**
 * Decides which ntfy servers a caller may point the Worker at. Without it, a caller-supplied URL
 * would turn the Worker into an open HTTP proxy.
 */
export class ServerPolicy {
  readonly defaultUrl: string;
  readonly #allowedHosts: ReadonlySet<string>;
  readonly #allowAny: boolean;
  readonly #insecure: boolean;

  constructor(config: Pick<AppConfig, 'ntfyUrl' | 'allowedHosts' | 'allowInsecureServers'>) {
    this.defaultUrl = normalizeServer(config.ntfyUrl);
    this.#insecure = config.allowInsecureServers;
    this.#allowAny = config.allowedHosts.includes(ANY_HOST);
    const hosts = config.allowedHosts.filter((h) => h !== ANY_HOST);
    // Secure default: when nothing is listed, only the configured server's own host is allowed.
    this.#allowedHosts = new Set(
      hosts.length > 0 ? hosts : [new URL(this.defaultUrl).hostname.toLowerCase()],
    );
  }

  /** Normalises a caller-supplied server URL to its origin, or throws ServerNotAllowedError. */
  validate(raw: string): string {
    let url: URL;
    try {
      url = new URL(raw.trim());
    } catch {
      throw new ServerNotAllowedError('Invalid ntfy server URL');
    }
    const secure = url.protocol === 'https:' || (this.#insecure && url.protocol === 'http:');
    if (!secure) throw new ServerNotAllowedError('The ntfy server URL must use https');
    if (url.username || url.password || url.search || url.hash) {
      throw new ServerNotAllowedError('The ntfy server URL must not contain credentials, query or fragment');
    }
    // ntfy serves its API from the root of its host, so a path can only be a mistake (often a topic URL).
    if (url.pathname !== '/') {
      throw new ServerNotAllowedError('The ntfy server URL must be just the address, like https://ntfy.sh');
    }
    if (!(this.#insecure || isPublicHostname(url.hostname))) {
      throw new ServerNotAllowedError('The ntfy server URL must be a public hostname');
    }
    if (!(this.#allowAny || this.#allowedHosts.has(url.hostname.toLowerCase()))) {
      throw new ServerNotAllowedError('This ntfy server is not allowed on this MCP server');
    }
    return url.origin;
  }

  /** The server for a request: the caller's choice if given (and allowed), else the default. */
  resolve(requested: string | null | undefined): string {
    const raw = requested?.trim();
    return raw ? this.validate(raw) : this.defaultUrl;
  }
}

function isPublicHostname(host: string): boolean {
  const h = host.toLowerCase();
  if (!h.includes('.') || h === 'localhost' || h.startsWith('[') || IPV4.test(h)) return false;
  return !PRIVATE_SUFFIXES.some((suffix) => h.endsWith(suffix));
}
