import { createHash } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { McpClient, rpc } from '@mcp-commons/e2e';
import { ALICE, CAROL, OTHER_SERVER_URL, SERVER_URL } from './mock/data.ts';
import { OAUTH_SECRET } from '@mcp-commons/e2e';
import { useWorld, type World } from './world.ts';

const REDIRECT = 'https://chat.example.com/callback';
const VERIFIER = 'v'.repeat(64);
const challengeOf = (verifier: string) => createHash('sha256').update(verifier).digest('base64url');

interface Tokens {
  access_token: string;
  refresh_token: string;
  token_type: string;
  expires_in: number;
  error?: string;
}

const form = (fields: Record<string, string>): RequestInit => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams(fields),
});

async function register(world: World): Promise<string> {
  const res = await world.worker.fetch('/oauth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ redirect_uris: [REDIRECT], client_name: 'E2E client' }),
  });
  expect(res.status).toBe(201);
  return ((await res.json()) as { client_id: string }).client_id;
}

const authorizeParams = (clientId: string): Record<string, string> => ({
  response_type: 'code',
  client_id: clientId,
  redirect_uri: REDIRECT,
  code_challenge: challengeOf(VERIFIER),
  code_challenge_method: 'S256',
  state: 'state-123',
});

/** Registers, consents and redeems the code: what a connector such as ChatGPT does. */
async function signIn(world: World, fields: { server?: string; token?: string } = {}) {
  const clientId = await register(world);
  const consent = await world.worker.fetch(
    '/oauth/authorize',
    form({ ...authorizeParams(clientId), server: SERVER_URL, token: ALICE.token, ...fields }),
  );
  expect(consent.status).toBe(200);
  const redirect = new URL(((await consent.json()) as { redirectUrl: string }).redirectUrl);
  expect(redirect.searchParams.get('state')).toBe('state-123');
  const res = await world.worker.fetch(
    '/oauth/token',
    form({
      grant_type: 'authorization_code',
      code: redirect.searchParams.get('code') ?? '',
      redirect_uri: REDIRECT,
      code_verifier: VERIFIER,
      client_id: clientId,
    }),
  );
  return { clientId, tokens: (await res.json()) as Tokens };
}

describe('OAuth enabled', () => {
  const world = useWorld({ OAUTH_SECRET, ALLOWED_NTFY_HOSTS: '*' }, { clearLogs: true });

  it('serves discovery metadata pointing to this server', async () => {
    const resource = (await (
      await world.worker.fetch('/.well-known/oauth-protected-resource/mcp')
    ).json()) as {
      resource: string;
    };
    expect(resource.resource).toBe(`${world.worker.origin}/mcp`);
    const server = (await (await world.worker.fetch('/.well-known/oauth-authorization-server')).json()) as {
      code_challenge_methods_supported: string[];
    };
    expect(server.code_challenge_methods_supported).toEqual(['S256']);
  });

  it('points unauthenticated /mcp calls at the metadata', async () => {
    const reply = await rpc(world.worker, {}, 'tools/list');
    expect(reply.status).toBe(401);
    expect(reply.headers.get('WWW-Authenticate')).toContain('resource_metadata=');
  });

  it('sends the browser to the consent page, which knows the default server', async () => {
    const clientId = await register(world);
    const query = new URLSearchParams(authorizeParams(clientId)).toString();
    const res = await world.worker.fetch(`/oauth/authorize?${query}`);
    expect(res.status).toBe(302);
    expect(res.headers.get('Location')).toBe(`/connect?${query}`);
    const context = await (await world.worker.fetch(`/oauth/request?${query}`)).json();
    expect(context).toEqual({ redirectHost: 'chat.example.com', defaultServer: SERVER_URL });
  });

  it('runs the whole flow: the access token acts as the ntfy user, and refreshes', async () => {
    const { tokens } = await signIn(world);
    expect(tokens.token_type).toBe('Bearer');
    expect(tokens.access_token).not.toContain(ALICE.token);
    expect(world.ntfy.requests[0]?.url.pathname).toBe('/v1/account');

    const client = McpClient.bearer(world.worker, tokens.access_token);
    expect(await client.json('get_account')).toMatchObject({ username: 'alice' });
    expect(world.ntfy.requests.at(-1)?.authorization).toBe(`Bearer ${ALICE.token}`);

    const refreshed = await world.worker.fetch(
      '/oauth/token',
      form({ grant_type: 'refresh_token', refresh_token: tokens.refresh_token }),
    );
    const next = (await refreshed.json()) as Tokens;
    expect(await McpClient.bearer(world.worker, next.access_token).json('get_account')).toMatchObject({
      username: 'alice',
    });
  });

  it('signs in anonymously with no token, for public topics only', async () => {
    const { tokens } = await signIn(world, { token: '' });
    expect(world.ntfy.requests.map((r) => r.url.pathname)).toEqual(['/v1/health']);
    const client = McpClient.bearer(world.worker, tokens.access_token);
    expect(await client.json('get_account')).toMatchObject({ signed_in: false });
    await client.json('publish_notification', { topic: 'public-x', message: 'hi' });
    expect((await client.call('publish_notification', { topic: 'alice-alerts', message: 'x' })).isError).toBe(
      true,
    );
    expect(world.ntfy.requests.every((r) => r.authorization === null)).toBe(true);
  });

  it('carries a self-hosted server chosen on the consent page', async () => {
    const { tokens } = await signIn(world, { server: OTHER_SERVER_URL, token: CAROL.token });
    expect(await McpClient.bearer(world.worker, tokens.access_token).json('get_account')).toMatchObject({
      username: 'carol',
    });
    // The server inside the token wins over a header.
    await McpClient.bearer(world.worker, tokens.access_token, { 'X-Ntfy-URL': SERVER_URL }).json(
      'get_account',
    );
    expect(world.other.requests.filter((r) => r.url.pathname === '/v1/account')).toHaveLength(3);
  });

  it('re-asks when ntfy rejects the token, without issuing a code', async () => {
    const clientId = await register(world);
    const res = await world.worker.fetch(
      '/oauth/authorize',
      form({ ...authorizeParams(clientId), server: SERVER_URL, token: 'tk_wrong' }),
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'ntfy rejected this access token. Check it and the server.' });
  });

  it('never logs tokens, codes or the secret', async () => {
    const { tokens } = await signIn(world);
    const raw = await world.worker.rawLogs();
    for (const secret of [ALICE.token, tokens.access_token, tokens.refresh_token, OAUTH_SECRET, VERIFIER])
      expect(raw).not.toContain(secret);
  });
});

describe('OAuth disabled', () => {
  const world = useWorld();

  it('serves none of its routes', async () => {
    expect((await world.worker.fetch('/.well-known/oauth-authorization-server')).status).toBe(404);
    expect((await world.worker.fetch('/oauth/register', { method: 'POST', body: '{}' })).status).toBe(404);
  });
});
