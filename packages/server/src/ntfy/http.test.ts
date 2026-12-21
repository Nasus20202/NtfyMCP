import { describe, expect, it } from 'vitest';

import { NtfyError, NtfyTransportError } from './errors.ts';
import { ensureOk, parseJson, readText, send } from './http.ts';

describe('send', () => {
  it('passes the request through, never following redirects', async () => {
    const response = new Response('ok');
    let seen: RequestInit | undefined;
    const result = await send((_url, init) => {
      seen = init;
      return Promise.resolve(response);
    }, 'https://ntfy.example/x');
    expect(result).toBe(response);
    expect(seen?.redirect).toBe('manual');
  });

  it('turns a network failure into a transport error that keeps the cause', async () => {
    const cause = new TypeError('fetch failed');
    const error = await send(() => Promise.reject(cause), 'https://ntfy.example/x').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(NtfyTransportError);
    expect((error as Error).cause).toBe(cause);
  });

  it('tries once more when Cloudflare could not connect, sending the same body', async () => {
    const bodies: string[] = [];
    const replies = [new Response('timeout', { status: 522 }), new Response('ok')];
    const result = await send(
      (_url, init) => {
        bodies.push(init?.body as string);
        return Promise.resolve(replies.shift() ?? new Response('extra', { status: 500 }));
      },
      'https://ntfy.example/x',
      { method: 'POST', body: '{"a":1}' },
    );
    expect(await result.text()).toBe('ok');
    expect(bodies).toEqual(['{"a":1}', '{"a":1}']);
  });

  it('tries only once more', async () => {
    let calls = 0;
    const result = await send(() => {
      calls++;
      return Promise.resolve(new Response(null, { status: 522 }));
    }, 'https://ntfy.example/x');
    expect(result.status).toBe(522);
    expect(calls).toBe(2);
  });

  it('refuses a redirect, so the credential is not sent on to another host', async () => {
    const redirect = new Response(null, { status: 302, headers: { Location: 'https://evil.example' } });
    await expect(send(() => Promise.resolve(redirect), 'https://ntfy.example/x')).rejects.toThrow(
      /redirected \(HTTP 302\)/,
    );
  });
});

describe('ensureOk', () => {
  it('returns a successful response', async () => {
    const response = new Response('ok');
    expect(await ensureOk(response)).toBe(response);
  });

  it("turns ntfy's JSON error into an NtfyError with its code, status and a hint", async () => {
    const res = Response.json(
      { code: 40301, http: 403, error: 'forbidden', link: 'https://ntfy.sh/docs/publish/#authentication' },
      { status: 403 },
    );
    const error = (await ensureOk(res).catch((e: unknown) => e)) as NtfyError;
    expect(error).toBeInstanceOf(NtfyError);
    expect(error.code).toBe(40301);
    expect(error.status).toBe(403);
    expect(error.message).toBe(
      'ntfy refused the request: forbidden (HTTP 403, code 40301). This account (or anonymous access) may not ' +
        'use this topic, or the server forbids it. See https://ntfy.sh/docs/publish/#authentication',
    );
  });

  it.each([
    [401, 'access token is wrong'],
    [429, 'ntfy.tedomum.fr, ntfy.envs.net'],
    [400, 'refused the request: x (HTTP 400).'],
  ])('explains HTTP %i', async (status, text) => {
    const error = await ensureOk(Response.json({ error: 'x' }, { status })).catch((e: unknown) => e);
    expect((error as NtfyError).code).toBe(0);
    expect((error as Error).message).toContain(text);
  });

  it('drops a link that is not a plain https URL', async () => {
    const res = Response.json({ error: 'x', link: 'javascript:alert(1)' }, { status: 400 });
    expect(((await ensureOk(res).catch((e: unknown) => e)) as Error).message).not.toContain('javascript');
  });

  it('throws a transport error with the status for a failure without an ntfy body', async () => {
    await expect(ensureOk(new Response('<html>nope</html>', { status: 503 }))).rejects.toThrow(
      new NtfyTransportError('The ntfy server returned HTTP 503'),
    );
    await expect(ensureOk(Response.json({ other: 1 }, { status: 500 }))).rejects.toThrow(NtfyTransportError);
  });
});

describe('readText', () => {
  it('reads a whole body, across chunks and multi-byte characters', async () => {
    const bytes = new TextEncoder().encode('zażółć');
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes.slice(0, 3));
        controller.enqueue(bytes.slice(3));
        controller.close();
      },
    });
    expect(await readText(new Response(body), 100)).toBe('zażółć');
  });

  it('is empty without a body', async () => {
    expect(await readText(new Response(null), 10)).toBe('');
  });

  it('refuses a body over the limit', async () => {
    await expect(readText(new Response('x'.repeat(20)), 10)).rejects.toThrow(NtfyTransportError);
  });
});

describe('parseJson', () => {
  it('parses JSON and refuses anything else', () => {
    expect(parseJson('{"a":1}')).toEqual({ a: 1 });
    expect(() => parseJson('<html>')).toThrow(NtfyTransportError);
  });
});
