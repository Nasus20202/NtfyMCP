import { describe, expect, it, vi } from 'vitest';

import { createApp } from '../app.ts';
import { createLogger } from '../logger.ts';
import { fakeNtfy, ntfyError, type RecordedCall, TEST_SERVER, testConfig } from '../test-utils.ts';
import { pkceChallenge } from './encoding.ts';

const SECRET = 'a-secret-that-is-at-least-32-characters-long';
const ORIGIN = 'https://mcp.example.com';
const REDIRECT = 'https://chatgpt.example/callback';
const VERIFIER = 'v'.repeat(64);
const NTFY_TOKEN = 'tk_ntfytokenntfytokenntfytoken12';

function setup(respond: (call: RecordedCall) => unknown = () => ({ username: 'alice' }), oauth = true) {
  const ntfy = fakeNtfy(respond);
  const logs: string[] = [];
  const logger = createLogger('debug', (_l, line) => logs.push(line));
  const app = createApp(testConfig(oauth ? { oauthSecret: SECRET } : {}), { fetch: ntfy.fetch, logger });
  const request = (path: string, init?: RequestInit) => app.request(`${ORIGIN}${path}`, init);
  return { app, ntfy, logs, request };
}

type Harness = ReturnType<typeof setup>;

const form = (fields: Record<string, string>): RequestInit => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams(fields),
});

async function register(h: Harness, redirectUris = [REDIRECT]): Promise<string> {
  const res = await h.request('/oauth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ redirect_uris: redirectUris, client_name: 'ChatGPT' }),
  });
  expect(res.status).toBe(201);
  return (await res.json<{ client_id: string }>()).client_id;
}

async function authorizeParams(clientId: string, redirectUri = REDIRECT) {
  return {
    response_type: 'code',
    client_id: clientId,
    redirect_uri: redirectUri,
    code_challenge: await pkceChallenge(VERIFIER),
    code_challenge_method: 'S256',
    state: 'xyz',
  };
}

/** Runs register → authorize and returns the client id and the authorization code. */
async function obtainCode(h: Harness, token = NTFY_TOKEN) {
  const clientId = await register(h);
  const params = await authorizeParams(clientId);
  const res = await h.request('/oauth/authorize', form({ ...params, server: TEST_SERVER, token }));
  expect(res.status).toBe(200);
  const location = new URL((await res.json<{ redirectUrl: string }>()).redirectUrl);
  expect(`${location.origin}${location.pathname}`).toBe(REDIRECT);
  expect(location.searchParams.get('state')).toBe('xyz');
  return { clientId, code: location.searchParams.get('code') ?? '' };
}

interface TokenReply {
  access_token: string;
  refresh_token: string;
  token_type: string;
  expires_in: number;
  error?: string;
}

const exchange = async (h: Harness, fields: Record<string, string>) => {
  const res = await h.request('/oauth/token', form(fields));
  return { status: res.status, body: await res.json<TokenReply>() };
};

describe('OAuth discovery', () => {
  it('advertises the endpoints', async () => {
    const h = setup();
    const resource = await (await h.request('/.well-known/oauth-protected-resource/mcp')).json();
    expect(resource).toMatchObject({ resource: `${ORIGIN}/mcp`, authorization_servers: [ORIGIN] });

    const server = await (await h.request('/.well-known/oauth-authorization-server')).json();
    expect(server).toMatchObject({
      issuer: ORIGIN,
      authorization_endpoint: `${ORIGIN}/oauth/authorize`,
      token_endpoint: `${ORIGIN}/oauth/token`,
      registration_endpoint: `${ORIGIN}/oauth/register`,
      code_challenge_methods_supported: ['S256'],
    });
  });

  it.each([
    ['/.well-known/oauth-protected-resource', 'resource'],
    ['/.well-known/oauth-protected-resource/mcp', 'resource'],
    ['/.well-known/oauth-authorization-server', 'issuer'],
    ['/.well-known/oauth-authorization-server/mcp', 'issuer'],
  ])('serves %s, with or without the resource path after it', async (path, field) => {
    const res = await setup().request(path);
    expect(res.status).toBe(200);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('*');
    expect(await res.json()).toHaveProperty(field);
  });

  it('points unauthenticated MCP calls at the metadata', async () => {
    const res = await setup().request('/mcp', { method: 'POST', body: '{}' });
    expect(res.status).toBe(401);
    expect(res.headers.get('WWW-Authenticate')).toContain(
      `resource_metadata="${ORIGIN}/.well-known/oauth-protected-resource/mcp"`,
    );
  });

  it('is off without a secret', async () => {
    const h = setup(undefined, false);
    expect((await h.request('/.well-known/oauth-authorization-server')).status).toBe(404);
    expect((await h.request('/oauth/register', { method: 'POST' })).status).toBe(404);
    const res = await h.request('/mcp', { method: 'POST', body: '{}' });
    expect(res.headers.get('WWW-Authenticate')).not.toContain('resource_metadata');
  });
});

describe('client registration', () => {
  it.each([[[]], [['http://evil.example/cb']], [['not a url']], [['https://a.example/cb#frag']]])(
    'rejects redirect URIs %j',
    async (uris) => {
      const res = await setup().request('/oauth/register', {
        method: 'POST',
        body: JSON.stringify({ redirect_uris: uris }),
      });
      expect(res.status).toBe(400);
    },
  );

  it('rejects a body that is not JSON', async () => {
    const res = await setup().request('/oauth/register', { method: 'POST', body: 'nope' });
    expect(res.status).toBe(400);
  });

  it('accepts loopback http for native clients', async () => {
    expect(await register(setup(), ['http://127.0.0.1:33418/cb'])).toMatch(/^nm1\./);
  });
});

describe('authorization', () => {
  it('sends the user to the consent screen of the setup app, keeping the request', async () => {
    const h = setup();
    const params = new URLSearchParams(await authorizeParams(await register(h)));
    const res = await h.request(`/oauth/authorize?${params.toString()}`);
    expect(res.status).toBe(302);
    expect(res.headers.get('Location')).toBe(`/connect?${params.toString()}`);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
  });

  it('tells the consent screen who is asking and which server to prefill', async () => {
    const h = setup();
    const params = new URLSearchParams(await authorizeParams(await register(h)));
    const res = await h.request(`/oauth/request?${params.toString()}`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ redirectHost: 'chatgpt.example', defaultServer: TEST_SERVER });
    expect(h.ntfy.calls).toHaveLength(0);
  });

  it('redirects without a state when the client sent none', async () => {
    const h = setup();
    const { state: _state, ...params } = await authorizeParams(await register(h));
    const res = await h.request(
      '/oauth/authorize',
      form({ ...params, server: TEST_SERVER, token: NTFY_TOKEN }),
    );
    const url = new URL((await res.json<{ redirectUrl: string }>()).redirectUrl);
    expect(url.searchParams.has('state')).toBe(false);
    expect(url.searchParams.get('code')).toBeTruthy();
  });

  it('checks the token by reading its account', async () => {
    const h = setup();
    await obtainCode(h);
    const [call] = h.ntfy.calls;
    expect(call?.url.href).toBe(`${TEST_SERVER}/v1/account`);
    expect(call?.headers.get('Authorization')).toBe(`Bearer ${NTFY_TOKEN}`);
  });

  it('allows anonymous access without a token, once the server answers', async () => {
    const h = setup(() => ({ healthy: true }));
    const { code } = await obtainCode(h, '');
    expect(code).toBeTruthy();
    expect(h.ntfy.calls.map((c) => c.url.pathname)).toEqual(['/v1/health']);
    expect(h.logs.join('\n')).toContain('"anonymous":true');
  });

  it('never redirects to an unregistered address', async () => {
    const h = setup();
    const params = new URLSearchParams(
      await authorizeParams(await register(h), 'https://attacker.example/cb'),
    );
    const res = await h.request(`/oauth/request?${params.toString()}`);
    expect(res.status).toBe(400);
    expect(res.headers.get('Location')).toBeNull();

    const post = await h.request(
      '/oauth/authorize',
      form({
        ...(await authorizeParams(await register(h), 'https://attacker.example/cb')),
        server: TEST_SERVER,
        token: NTFY_TOKEN,
      }),
    );
    expect(post.status).toBe(400);
    expect(post.headers.get('Location')).toBeNull();
    expect(h.ntfy.calls).toHaveLength(0);
  });

  it('rejects an unknown client', async () => {
    const h = setup();
    const params = new URLSearchParams(await authorizeParams('nm1.not-a-client'));
    const res = await h.request(`/oauth/request?${params.toString()}`);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'Unknown client. Remove and re-add the connector.' });
  });

  it('rejects a consent form that is missing fields', async () => {
    const h = setup();
    const res = await h.request('/oauth/authorize', form({ server: TEST_SERVER }));
    expect(res.status).toBe(400);
  });

  it('requires PKCE S256', async () => {
    const h = setup();
    const params = new URLSearchParams({
      ...(await authorizeParams(await register(h))),
      code_challenge_method: 'plain',
    });
    expect((await h.request(`/oauth/request?${params.toString()}`)).status).toBe(400);
  });
});

describe('consent rejections', () => {
  const unreachable = () => new Response('down', { status: 503 });
  const rejected = () => ntfyError(401, 40101, 'unauthorized');

  it.each([
    {
      reason: 'server_not_allowed',
      token: NTFY_TOKEN,
      server: 'https://evil.example.org',
      respond: () => ({}),
      error: 'This ntfy server is not allowed on this MCP server',
      loggedServer: undefined,
    },
    {
      reason: 'ntfy_rejected',
      token: NTFY_TOKEN,
      server: TEST_SERVER,
      respond: rejected,
      error: 'ntfy rejected this access token. Check it and the server.',
      loggedServer: TEST_SERVER,
    },
    {
      reason: 'ntfy_rejected',
      token: NTFY_TOKEN,
      server: TEST_SERVER,
      respond: () => ntfyError(403, 40301, 'forbidden'),
      error: 'ntfy rejected this access token. Check it and the server.',
      loggedServer: TEST_SERVER,
    },
    {
      reason: 'ntfy_error',
      token: '',
      server: TEST_SERVER,
      respond: () => ntfyError(500, 50001, 'boom'),
      error:
        'ntfy refused the request: boom (HTTP 500, code 50001). See https://ntfy.sh/docs/publish/#authentication',
      loggedServer: TEST_SERVER,
    },
    {
      reason: 'ntfy_unreachable',
      token: NTFY_TOKEN,
      server: TEST_SERVER,
      respond: unreachable,
      error: 'Could not reach that ntfy server.',
      loggedServer: TEST_SERVER,
    },
  ])('asks again on $reason, logging why without the token', async (c) => {
    const h = setup(c.respond);
    const params = await authorizeParams(await register(h));
    const res = await h.request('/oauth/authorize', form({ ...params, server: c.server, token: c.token }));
    expect(res.status).toBe(400);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({ error: c.error });

    const lines = h.logs.map((l) => JSON.parse(l) as Record<string, unknown>);
    const line = lines.find((l) => l.msg === `oauth consent rejected: ${c.reason}`);
    expect(line).toMatchObject({ level: 'warn', redirectHost: 'chatgpt.example' });
    expect(line?.server).toBe(c.loggedServer);
    expect(lines.some((l) => l.msg === 'oauth code issued')).toBe(false);
    expect(h.logs.join('\n')).not.toContain(NTFY_TOKEN);
  });
});

describe('token endpoint', () => {
  it('runs the whole flow and then serves MCP with the access token', async () => {
    const h = setup(() => ({ username: 'alice' }));
    const { clientId, code } = await obtainCode(h);

    const { status, body } = await exchange(h, {
      grant_type: 'authorization_code',
      code,
      redirect_uri: REDIRECT,
      code_verifier: VERIFIER,
      client_id: clientId,
    });
    expect(status).toBe(200);
    expect(body.token_type).toBe('Bearer');
    expect(body.access_token).not.toContain(NTFY_TOKEN);

    const res = await h.request('/mcp', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: `Bearer ${body.access_token}`,
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'get_account', arguments: {} },
      }),
    });
    expect(res.status).toBe(200);
    await res.text();
    const last = h.ntfy.calls.at(-1);
    expect(last?.headers.get('Authorization')).toBe(`Bearer ${NTFY_TOKEN}`);
    expect(last?.url.href).toBe(`${TEST_SERVER}/v1/account`);
  });

  it('rejects a wrong PKCE verifier, redirect or client', async () => {
    const h = setup();
    const { clientId, code } = await obtainCode(h);
    const good = {
      grant_type: 'authorization_code',
      code,
      redirect_uri: REDIRECT,
      code_verifier: VERIFIER,
      client_id: clientId,
    };
    for (const bad of [
      { code_verifier: 'w'.repeat(64) },
      { redirect_uri: 'https://attacker.example/cb' },
      { client_id: 'other' },
    ]) {
      const { status, body } = await exchange(h, { ...good, ...bad });
      expect(status).toBe(400);
      expect(body.error).toBe('invalid_grant');
    }
    expect((await exchange(h, good)).status).toBe(200);
  });

  it('rejects an expired code', async () => {
    vi.useFakeTimers();
    try {
      const h = setup();
      const { clientId, code } = await obtainCode(h);
      vi.advanceTimersByTime(61_000);
      const { status } = await exchange(h, {
        grant_type: 'authorization_code',
        code,
        redirect_uri: REDIRECT,
        code_verifier: VERIFIER,
        client_id: clientId,
      });
      expect(status).toBe(400);
    } finally {
      vi.useRealTimers();
    }
  });

  it('refreshes, and an access token is not accepted as a refresh token', async () => {
    const h = setup();
    const { clientId, code } = await obtainCode(h);
    const first = await exchange(h, {
      grant_type: 'authorization_code',
      code,
      redirect_uri: REDIRECT,
      code_verifier: VERIFIER,
      client_id: clientId,
    });

    const refreshed = await exchange(h, {
      grant_type: 'refresh_token',
      refresh_token: first.body.refresh_token,
    });
    expect(refreshed.status).toBe(200);
    expect(refreshed.body.access_token).toBeTruthy();

    const swapped = await exchange(h, {
      grant_type: 'refresh_token',
      refresh_token: first.body.access_token,
    });
    expect(swapped.status).toBe(400);
  });

  it('rejects a refresh token sent by another client, or one that is not ours', async () => {
    const h = setup();
    const { clientId, code } = await obtainCode(h);
    const first = await exchange(h, {
      grant_type: 'authorization_code',
      code,
      redirect_uri: REDIRECT,
      code_verifier: VERIFIER,
      client_id: clientId,
    });
    const other = await exchange(h, {
      grant_type: 'refresh_token',
      refresh_token: first.body.refresh_token,
      client_id: 'someone-else',
    });
    expect(other.status).toBe(400);
    const same = await exchange(h, {
      grant_type: 'refresh_token',
      refresh_token: first.body.refresh_token,
      client_id: clientId,
    });
    expect(same.status).toBe(200);
    expect((await exchange(h, { grant_type: 'refresh_token', refresh_token: 'nm1.garbage' })).status).toBe(
      400,
    );
  });

  it('keeps an anonymous grant anonymous through a refresh', async () => {
    const h = setup(() => ({ healthy: true }));
    const { clientId, code } = await obtainCode(h, '');
    const first = await exchange(h, {
      grant_type: 'authorization_code',
      code,
      redirect_uri: REDIRECT,
      code_verifier: VERIFIER,
      client_id: clientId,
    });
    const { body } = await exchange(h, {
      grant_type: 'refresh_token',
      refresh_token: first.body.refresh_token,
    });
    const res = await h.request('/mcp', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: `Bearer ${body.access_token}`,
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'get_server_info', arguments: {} },
      }),
    });
    await res.text();
    expect(h.ntfy.calls.at(-1)?.headers.has('Authorization')).toBe(false);
  });

  it('rejects an unknown grant type', async () => {
    const { status, body } = await exchange(setup(), { grant_type: 'password' });
    expect(status).toBe(400);
    expect(body.error).toBe('invalid_request');
  });
});

describe('access tokens on /mcp', () => {
  it('rejects a tampered or expired token with invalid_token', async () => {
    const h = setup();
    const res = await h.request('/mcp', {
      method: 'POST',
      headers: { Authorization: 'Bearer nm1.AAAAAAAAAAAAAAAAAAAAAAAAAAAA' },
      body: '{}',
    });
    expect(res.status).toBe(401);
    expect(res.headers.get('WWW-Authenticate')).toContain('error="invalid_token"');
  });

  it('logs each step of the flow by outcome', async () => {
    const h = setup();
    const { clientId, code } = await obtainCode(h);
    await exchange(h, {
      grant_type: 'authorization_code',
      code,
      redirect_uri: REDIRECT,
      code_verifier: 'w'.repeat(64),
      client_id: clientId,
    });
    const msgs = h.logs.map((l) => String((JSON.parse(l) as { msg: unknown }).msg));
    expect(msgs).toContain('oauth client registered');
    expect(msgs).toContain('oauth code issued');
    expect(msgs).toContain('oauth token rejected: invalid_grant');
  });

  it('refuses oversized OAuth requests', async () => {
    const h = setup();
    const res = await h.request(
      '/oauth/token',
      form({ grant_type: 'refresh_token', refresh_token: 'x'.repeat(40_000) }),
    );
    expect(res.status).toBe(413);
  });

  it('never logs tokens, codes or the secret', async () => {
    const h = setup();
    const { clientId, code } = await obtainCode(h);
    const { body } = await exchange(h, {
      grant_type: 'authorization_code',
      code,
      redirect_uri: REDIRECT,
      code_verifier: VERIFIER,
      client_id: clientId,
    });
    const all = h.logs.join('\n');
    for (const secret of [NTFY_TOKEN, code, body.access_token, body.refresh_token, SECRET, VERIFIER])
      expect(all).not.toContain(secret);
  });
});
