import { NtfyError, NtfyTransportError } from './errors.ts';

/**
 * Cloudflare's answer when it could not open a connection to the server. The request never reached it, so sending
 * it again cannot publish twice. Workers see it now and then from ntfy.sh, on the first request from a location.
 */
const CONNECTION_TIMED_OUT = 522;

/**
 * Sends one request with `doFetch`, turning a network failure into a transport error, and trying once more when
 * Cloudflare could not connect. `doFetch` is called as a plain function: Workers rejects the global fetch invoked
 * with any other `this`. Redirects are never followed, so the credential cannot be forwarded to another host.
 */
export async function send(
  doFetch: typeof fetch,
  url: string | URL,
  init: RequestInit = {},
): Promise<Response> {
  let response: Response;
  try {
    const request = { ...init, redirect: 'manual' } as const;
    response = await doFetch(url, request);
    if (response.status === CONNECTION_TIMED_OUT) {
      await response.body?.cancel();
      response = await doFetch(url, request);
    }
  } catch (cause) {
    throw new NtfyTransportError('Could not reach the ntfy server', { cause });
  }
  if (response.status >= 300 && response.status < 400) {
    await response.body?.cancel();
    throw new NtfyTransportError(
      `The ntfy server redirected (HTTP ${response.status}); is the server URL right?`,
    );
  }
  return response;
}

/** ntfy's JSON error body: `{"code":40301,"http":403,"error":"forbidden","link":"…"}`. */
interface ErrorBody {
  code?: unknown;
  error?: unknown;
  link?: unknown;
}

/** Returns the response, or throws: an NtfyError when ntfy explained the failure, a transport error otherwise. */
export async function ensureOk(response: Response): Promise<Response> {
  if (response.ok) return response;
  const text = await response.text();
  let body: ErrorBody | undefined;
  try {
    body = JSON.parse(text) as ErrorBody;
  } catch {
    body = undefined;
  }
  if (body && typeof body.error === 'string') {
    const link = typeof body.link === 'string' && /^https:\/\/\S+$/.test(body.link) ? body.link : undefined;
    throw new NtfyError(response.status, typeof body.code === 'number' ? body.code : 0, body.error, link);
  }
  throw new NtfyTransportError(`The ntfy server returned HTTP ${response.status}`);
}

/** Reads a body as text, refusing more than `maxBytes` (Content-Length may be absent or wrong). */
export async function readText(response: Response, maxBytes: number): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) return '';
  const decoder = new TextDecoder();
  let text = '';
  let total = 0;
  for (;;) {
    const result = (await reader.read()) as ReadableStreamReadResult<Uint8Array>;
    if (result.done) break;
    total += result.value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new NtfyTransportError('The ntfy server sent more than this server reads at once');
    }
    text += decoder.decode(result.value, { stream: true });
  }
  return text + decoder.decode();
}

/** Parses a JSON body, or throws a transport error. */
export function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch (cause) {
    throw new NtfyTransportError('The ntfy server returned a response that is not JSON', { cause });
  }
}
