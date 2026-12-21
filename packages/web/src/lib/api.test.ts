import { afterEach, describe, expect, it, vi } from 'vitest';

import { createToken, fetchAuthorizeContext, fetchConfig, fetchTools, submitConsent } from './api';

function mockFetch(status: number, body: unknown) {
  const fn = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify(body), { status }));
  vi.stubGlobal('fetch', fn);
  return fn;
}

afterEach(() => vi.unstubAllGlobals());

describe('fetchTools', () => {
  it('returns the tools array', async () => {
    mockFetch(200, { tools: [{ name: 'a', description: 'd', readOnly: true, inputSchema: {} }] });
    expect(await fetchTools()).toHaveLength(1);
  });

  it('surfaces backend errors', async () => {
    mockFetch(500, { error: 'tool catalog unavailable' });
    await expect(fetchTools()).rejects.toThrow('tool catalog unavailable');
  });

  it('falls back to the status when the body is not JSON', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('boom', { status: 502 })));
    await expect(fetchTools()).rejects.toThrow('502');
  });
});

describe('fetchConfig', () => {
  it('reads the default server', async () => {
    mockFetch(200, { ntfyUrl: 'https://ntfy.sh', oauth: true });
    expect(await fetchConfig()).toEqual({ ntfyUrl: 'https://ntfy.sh', oauth: true });
  });
});

describe('createToken', () => {
  it('posts the credentials and returns the token', async () => {
    const fetchMock = mockFetch(200, { token: 'tk_abc' });
    const body = { server: 'https://ntfy.sh', username: 'a', password: 'b' };
    expect(await createToken(body)).toBe('tk_abc');
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe('/api/exchange');
    expect(init?.method).toBe('POST');
    expect(JSON.parse(init?.body as string)).toEqual(body);
  });

  it('throws the backend message on failure', async () => {
    mockFetch(502, { error: 'ntfy refused the request: unauthorized' });
    await expect(createToken({ server: 'x', username: 'a', password: 'b' })).rejects.toThrow('unauthorized');
  });
});

describe('OAuth consent', () => {
  it('reads the request context with the query as given', async () => {
    const fetchMock = mockFetch(200, { redirectHost: 'claude.ai', defaultServer: 'https://ntfy.sh' });
    expect(await fetchAuthorizeContext('?a=1')).toMatchObject({ redirectHost: 'claude.ai' });
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/oauth/request?a=1');
  });

  it('submits the form and returns where to go next', async () => {
    const fetchMock = mockFetch(200, { redirectUrl: 'https://claude.ai/cb?code=x' });
    expect(await submitConsent({ server: 'https://ntfy.sh' })).toBe('https://claude.ai/cb?code=x');
    expect((fetchMock.mock.calls[0]?.[1]?.body as URLSearchParams).toString()).toBe(
      'server=https%3A%2F%2Fntfy.sh',
    );
  });
});
