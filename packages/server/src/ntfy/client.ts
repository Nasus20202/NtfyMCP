import { isTopic } from '@ntfy-mcp/shared';

import { type LogFields, type Logger, silentLogger } from '../logger.ts';
import { NtfyTransportError } from './errors.ts';
import { ensureOk, parseJson, readText, send } from './http.ts';
import type { NtfyEvent, PollQuery, PublishBody } from './types.ts';

export const USER_AGENT = 'ntfy-mcp (+https://github.com/Nasus20202/NtfyMCP)';

/** A poll returns at most a topic's cache, which ntfy caps at 10 MB; JSON lines of anything more are not read. */
const MAX_POLL_BYTES = 12 * 1024 * 1024;
const MAX_JSON_BYTES = 1024 * 1024;

export interface NtfyClientOptions {
  /** The ntfy server's origin, e.g. https://ntfy.sh. */
  baseUrl: string;
  /** The user's access token; empty for anonymous access. */
  token: string;
  fetch?: typeof fetch;
  logger?: Logger;
}

/** Log fields that say why a call failed. Messages only: they never carry the token, the topic or the text. */
function failureFields(error: Error) {
  return { error: error.message, cause: error.cause instanceof Error ? error.cause.message : undefined };
}

/** A topic or sequence id the Worker was handed; checked before it goes into a URL path. */
function pathSegment(value: string, what: string): string {
  if (!isTopic(value)) throw new RangeError(`Invalid ${what}`);
  return value;
}

/**
 * The ntfy API, as one user (or anonymously) on one server. It only knows the calls below: publishing, reading a
 * topic's cache, clearing and deleting a notification, and reading the account and the server's settings. Nothing
 * here changes the account, its tokens, reservations or users. Cheap to create; create one per request.
 */
export class NtfyClient {
  readonly #baseUrl: string;
  readonly #token: string;
  readonly #fetch: typeof fetch;
  readonly #log: Logger;

  constructor(options: NtfyClientOptions) {
    this.#baseUrl = options.baseUrl.replace(/\/+$/, '');
    this.#token = options.token;
    this.#fetch = options.fetch ?? fetch;
    // The base URL is a validated server origin (https, no credentials or path), so it is safe to log.
    this.#log = (options.logger ?? silentLogger).child({ server: this.#baseUrl });
  }

  get baseUrl(): string {
    return this.#baseUrl;
  }

  /** Whether calls are made without an access token. */
  get anonymous(): boolean {
    return this.#token === '';
  }

  /** Publishes a notification (JSON to the server root), returning the message ntfy stored. */
  async publish(body: PublishBody): Promise<NtfyEvent> {
    pathSegment(body.topic, 'topic');
    return (await this.#json('publish', '/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })) as NtfyEvent;
  }

  /** Reads a topic's cached events, oldest first, without holding a subscription open. */
  async poll(topic: string, query: PollQuery = {}): Promise<NtfyEvent[]> {
    const params = new URLSearchParams({ poll: '1' });
    for (const [key, value] of Object.entries(query) as [string, string | undefined][])
      if (value !== undefined) params.set(key, value);
    const path = `/${pathSegment(topic, 'topic')}/json?${params.toString()}`;
    const text = await this.#logged(
      'poll',
      async () => {
        const response = await ensureOk(await send(this.#fetch, this.#url(path), this.#init()));
        return readText(response, MAX_POLL_BYTES);
      },
      (body) => ({ bytes: body.length }),
    );
    return text
      .split('\n')
      .filter((line) => line.trim() !== '')
      .map((line) => parseJson(line) as NtfyEvent);
  }

  /** Marks a notification as read and dismisses it on the user's devices. */
  async clear(topic: string, sequenceId: string): Promise<NtfyEvent> {
    const path = `/${pathSegment(topic, 'topic')}/${pathSegment(sequenceId, 'sequence id')}/clear`;
    return (await this.#json('clear', path, { method: 'PUT' })) as NtfyEvent;
  }

  /** Deletes a notification from the user's devices, or cancels it if it is scheduled and not yet sent. */
  async delete(topic: string, sequenceId: string): Promise<NtfyEvent> {
    const path = `/${pathSegment(topic, 'topic')}/${pathSegment(sequenceId, 'sequence id')}`;
    return (await this.#json('delete', path, { method: 'DELETE' })) as NtfyEvent;
  }

  /** The account of the token's owner; for anonymous access, the limits of the caller's IP address. */
  account(): Promise<unknown> {
    return this.#json('account', '/v1/account', {});
  }

  health(): Promise<unknown> {
    return this.#json('health', '/v1/health', {});
  }

  config(): Promise<unknown> {
    return this.#json('config', '/v1/config', {});
  }

  #url(path: string): string {
    return `${this.#baseUrl}${path}`;
  }

  #init(init: RequestInit = {}): RequestInit {
    const headers = new Headers(init.headers);
    headers.set('User-Agent', USER_AGENT);
    headers.set('Accept', 'application/json');
    if (this.#token) headers.set('Authorization', `Bearer ${this.#token}`);
    return { ...init, headers };
  }

  #json(op: string, path: string, init: RequestInit): Promise<unknown> {
    return this.#logged(op, async () => {
      const response = await ensureOk(await send(this.#fetch, this.#url(path), this.#init(init)));
      return parseJson(await readText(response, MAX_JSON_BYTES));
    });
  }

  /** Runs `request`, logging its outcome and time; a failure is logged by its message, which carries no secrets. */
  async #logged<T>(
    op: string,
    request: () => Promise<T>,
    fields: (result: T) => LogFields = () => ({}),
  ): Promise<T> {
    const started = Date.now();
    try {
      const result = await request();
      const ms = Date.now() - started;
      this.#log.info(`ntfy ${op} ok ${ms}ms`, {
        op,
        ok: true,
        anonymous: this.anonymous,
        ...fields(result),
        ms,
      });
      return result;
    } catch (error) {
      const ms = Date.now() - started;
      this.#log.warn(`ntfy ${op} failed ${ms}ms`, {
        op,
        ok: false,
        anonymous: this.anonymous,
        ms,
        ...failureFields(error as Error),
      });
      throw error;
    }
  }
}

/**
 * Trades a username and password for a new access token, labelled `label` and without an expiry, the way the ntfy
 * web app makes one on its account page. The password is sent to the ntfy server only, and never logged.
 */
export async function createAccessToken(
  baseUrl: string,
  credentials: { username: string; password: string; label: string },
  doFetch: typeof fetch,
): Promise<string> {
  const basic = btoa(
    String.fromCharCode(...new TextEncoder().encode(`${credentials.username}:${credentials.password}`)),
  );
  const response = await ensureOk(
    await send(doFetch, `${baseUrl.replace(/\/+$/, '')}/v1/account/token`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${basic}`,
        'Content-Type': 'application/json',
        'User-Agent': USER_AGENT,
      },
      body: JSON.stringify({ label: credentials.label, expires: 0 }),
    }),
  );
  const body = parseJson(await readText(response, MAX_JSON_BYTES)) as { token?: unknown };
  if (typeof body.token !== 'string' || body.token === '')
    throw new NtfyTransportError('The ntfy server did not return a token');
  return body.token;
}
