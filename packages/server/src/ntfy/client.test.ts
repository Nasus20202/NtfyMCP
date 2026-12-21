import { describe, expect, it } from 'vitest';

import { createLogger } from '../logger.ts';
import { fakeNtfy, ndjson, ntfyError, TEST_SERVER } from '../test-utils.ts';
import { createAccessToken, NtfyClient, USER_AGENT } from './client.ts';
import { NtfyError, NtfyTransportError } from './errors.ts';

const TOKEN = 'tk_secrettokensecrettokensecret1';

function setup(respond: Parameters<typeof fakeNtfy>[0] = () => ({}), token = TOKEN) {
  const ntfy = fakeNtfy(respond);
  const logs: string[] = [];
  const logger = createLogger('debug', (_l, line) => logs.push(line));
  const client = new NtfyClient({ baseUrl: `${TEST_SERVER}/`, token, fetch: ntfy.fetch, logger });
  return { client, ntfy, logs };
}

describe('NtfyClient', () => {
  it('publishes as JSON to the server root, with the token and its own user agent', async () => {
    const { client, ntfy } = setup(() => ({ id: 'm1', time: 1, event: 'message', topic: 'alerts' }));
    const event = await client.publish({ topic: 'alerts', message: 'hi', priority: 4 });
    expect(event.id).toBe('m1');
    const [call] = ntfy.calls;
    expect(call?.method).toBe('POST');
    expect(call?.url.href).toBe(`${TEST_SERVER}/`);
    expect(call?.body).toEqual({ topic: 'alerts', message: 'hi', priority: 4 });
    expect(call?.headers.get('Authorization')).toBe(`Bearer ${TOKEN}`);
    expect(call?.headers.get('User-Agent')).toBe(USER_AGENT);
  });

  it('sends no Authorization header when anonymous', async () => {
    const { client, ntfy } = setup(undefined, '');
    expect(client.anonymous).toBe(true);
    await client.health();
    expect(ntfy.calls[0]?.headers.has('Authorization')).toBe(false);
  });

  it('polls with the query it is given and reads every line', async () => {
    const { client, ntfy } = setup(() =>
      ndjson([
        { id: 'a', time: 1, event: 'message', topic: 't', message: 'one' },
        { id: 'b', time: 2, event: 'message', topic: 't', message: 'two' },
      ]),
    );
    const events = await client.poll('t', { since: '10m', scheduled: '1', priority: undefined });
    expect(events.map((e) => e.message)).toEqual(['one', 'two']);
    const url = ntfy.calls[0]?.url;
    expect(url?.pathname).toBe('/t/json');
    expect(Object.fromEntries(url?.searchParams ?? [])).toEqual({ poll: '1', since: '10m', scheduled: '1' });
  });

  it('reads an empty poll as no events', async () => {
    const { client } = setup(() => new Response(''));
    expect(await client.poll('t')).toEqual([]);
  });

  it('clears with PUT and deletes with DELETE, by sequence id', async () => {
    const { client, ntfy } = setup(() => ({ id: 'x', time: 1, event: 'message_clear', topic: 't' }));
    await client.clear('t', 'seq-1');
    await client.delete('t', 'seq-1');
    expect(ntfy.calls.map((c) => `${c.method} ${c.url.pathname}`)).toEqual([
      'PUT /t/seq-1/clear',
      'DELETE /t/seq-1',
    ]);
  });

  it('reads the account, health and config', async () => {
    const { client, ntfy } = setup(() => ({ ok: true }));
    await client.account();
    await client.health();
    await client.config();
    expect(ntfy.calls.map((c) => c.url.pathname)).toEqual(['/v1/account', '/v1/health', '/v1/config']);
    expect(client.baseUrl).toBe(TEST_SERVER);
  });

  it.each([
    ['a topic with a slash', () => setup().client.poll('a/b')],
    ['a topic with dots', () => setup().client.publish({ topic: '../v1/account' })],
    ['a sequence id with a slash', () => setup().client.delete('t', 'x/clear')],
  ])('never puts %s into a path', async (_name, call) => {
    await expect(call()).rejects.toThrow(RangeError);
  });

  it('reports ntfy errors and logs only the outcome', async () => {
    const { client, logs } = setup(() => ntfyError(403, 40301, 'forbidden'));
    await expect(client.publish({ topic: 'secret-topic', message: 'PRIVATE TEXT' })).rejects.toThrow(
      NtfyError,
    );
    const line = JSON.parse(logs[0] ?? '{}') as Record<string, unknown>;
    expect(line).toMatchObject({
      level: 'warn',
      op: 'publish',
      ok: false,
      server: TEST_SERVER,
      anonymous: false,
    });
    expect(logs.join('\n')).not.toMatch(/secret-topic|PRIVATE TEXT|tk_secret/);
  });

  it('logs a transport failure with its cause', async () => {
    const ntfy = { fetch: () => Promise.reject(new TypeError('connection refused')) };
    const logs: string[] = [];
    const client = new NtfyClient({
      baseUrl: TEST_SERVER,
      token: '',
      fetch: ntfy.fetch,
      logger: createLogger('debug', (_l, line) => logs.push(line)),
    });
    await expect(client.health()).rejects.toThrow(NtfyTransportError);
    expect(JSON.parse(logs[0] ?? '{}')).toMatchObject({ cause: 'connection refused', anonymous: true });
  });

  it('logs the size of a poll', async () => {
    const { client, logs } = setup(() => ndjson([{ id: 'a', time: 1, event: 'message', topic: 't' }]));
    await client.poll('t');
    expect(JSON.parse(logs[0] ?? '{}')).toMatchObject({
      op: 'poll',
      ok: true,
      bytes: expect.any(Number) as number,
    });
  });

  it('calls fetch as a plain function, which Workers require', async () => {
    let self: unknown = 'unset';
    const client = new NtfyClient({
      baseUrl: TEST_SERVER,
      token: '',
      fetch: function (this: unknown) {
        // eslint-disable-next-line @typescript-eslint/no-this-alias -- the point of the test
        self = this;
        return Promise.resolve(Response.json({}));
      },
    });
    await client.health();
    expect(self).toBeUndefined();
  });

  it('works without a logger or fetch given', () => {
    expect(new NtfyClient({ baseUrl: TEST_SERVER, token: '' }).anonymous).toBe(true);
  });
});

describe('createAccessToken', () => {
  it('signs in with Basic auth and asks for a labelled token that does not expire', async () => {
    const ntfy = fakeNtfy(() => ({ token: 'tk_new', label: 'ntfy MCP' }));
    const token = await createAccessToken(
      `${TEST_SERVER}/`,
      { username: 'żaneta', password: 'p:ss', label: 'ntfy MCP' },
      ntfy.fetch,
    );
    expect(token).toBe('tk_new');
    const [call] = ntfy.calls;
    expect(call?.method).toBe('POST');
    expect(call?.url.href).toBe(`${TEST_SERVER}/v1/account/token`);
    expect(call?.body).toEqual({ label: 'ntfy MCP', expires: 0 });
    const basic = call?.headers.get('Authorization')?.replace('Basic ', '') ?? '';
    expect(new TextDecoder().decode(Uint8Array.from(atob(basic), (c) => c.charCodeAt(0)))).toBe(
      'żaneta:p:ss',
    );
  });

  it('passes on a refusal', async () => {
    const ntfy = fakeNtfy(() => ntfyError(401, 40101, 'unauthorized'));
    await expect(
      createAccessToken(TEST_SERVER, { username: 'a', password: 'b', label: 'l' }, ntfy.fetch),
    ).rejects.toThrow(NtfyError);
  });

  it('refuses an answer without a token', async () => {
    const ntfy = fakeNtfy(() => ({ label: 'l' }));
    await expect(
      createAccessToken(TEST_SERVER, { username: 'a', password: 'b', label: 'l' }, ntfy.fetch),
    ).rejects.toThrow(/did not return a token/);
  });
});
