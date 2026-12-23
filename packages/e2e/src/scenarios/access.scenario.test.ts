import type { ExchangeResponse } from '@ntfy-mcp/shared';
import { describe, expect, it } from 'vitest';

import { McpClient, textOf } from '@mcp-commons/e2e';
import { SCENARIO_SERVER } from '../ntfy/docker.ts';
import { OAUTH_SECRET } from '@mcp-commons/e2e';
import { USERS, useScenario } from './world.ts';

describe('who may do what, as the real ntfy server decides', () => {
  const scenario = useScenario({ OAUTH_SECRET });
  const as = (user: keyof typeof USERS) => McpClient.bearer(scenario.worker, USERS[user].token);

  it('keeps users apart', async () => {
    const topic = scenario.topic('alice');
    await as('alice').json('publish_notification', { topic, message: 'private' });
    const read = await as('bob').call('poll_messages', { topic });
    expect(read.isError).toBe(true);
    expect(textOf(read)).toContain('forbidden (HTTP 403, code 40301)');
    expect(textOf(read)).not.toContain('private');
    expect((await as('bob').call('publish_notification', { topic, message: 'x' })).isError).toBe(true);
  });

  it('rejects a wrong token with ntfy’s own error', async () => {
    const result = await McpClient.bearer(scenario.worker, 'tk_000000000000000000000000000000').call(
      'get_account',
    );
    expect(textOf(result)).toContain('unauthorized (HTTP 401, code 40101)');
  });

  it('serves a public topic on a topic endpoint without an account', async () => {
    const topic = scenario.topic('public');
    const client = McpClient.topic(scenario.worker, `/mcp/${topic}`);
    await client.json('publish_notification', { message: 'anonymous hello' });
    const { messages } = await client.json<{ messages: { message: string }[] }>('poll_messages');
    expect(messages.map((m) => m.message)).toEqual(['anonymous hello']);
    expect(scenario.network.requests.every((r) => r.authorization === null)).toBe(true);
  });

  it('refuses anonymous writes to a read-only topic and to someone’s topic', async () => {
    expect(
      (await McpClient.topic(scenario.worker, '/mcp/readonly').call('poll_messages')).isError,
    ).toBeUndefined();
    const write = await McpClient.topic(scenario.worker, '/mcp/readonly').call('publish_notification', {
      message: 'x',
    });
    expect(textOf(write)).toContain('forbidden');
    const other = McpClient.topic(scenario.worker, `/mcp/${scenario.topic('alice')}`);
    expect((await other.call('poll_messages')).isError).toBe(true);
  });

  it('creates an access token from a username and password, labelled for this server', async () => {
    const res = await scenario.worker.fetch('/api/exchange', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ server: SCENARIO_SERVER, username: 'bob', password: USERS.bob.password }),
    });
    expect(res.status).toBe(200);
    const { token } = (await res.json()) as ExchangeResponse;
    expect(token).toMatch(/^tk_/);
    const bob = McpClient.bearer(scenario.worker, token);
    expect(await bob.json('get_account')).toMatchObject({ username: 'bob' });

    const wrong = await scenario.worker.fetch('/api/exchange', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ server: SCENARIO_SERVER, username: 'bob', password: 'nope' }),
    });
    expect(wrong.status).toBe(502);
  });

  it('checks a token on the OAuth consent form against the real server', async () => {
    const registered = await scenario.worker.fetch('/oauth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ redirect_uris: ['https://chat.example.com/cb'] }),
    });
    const { client_id } = (await registered.json()) as { client_id: string };
    const consent = (token: string) =>
      scenario.worker.fetch('/oauth/authorize', {
        method: 'POST',
        body: new URLSearchParams({
          response_type: 'code',
          client_id,
          redirect_uri: 'https://chat.example.com/cb',
          code_challenge: 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
          code_challenge_method: 'S256',
          server: SCENARIO_SERVER,
          token,
        }),
      });
    expect((await consent(USERS.alice.token)).status).toBe(200);
    expect((await consent('')).status).toBe(200);
    const rejected = await consent('tk_000000000000000000000000000000');
    expect(rejected.status).toBe(400);
    expect(await rejected.json()).toEqual({
      error: 'ntfy rejected this access token. Check it and the server.',
    });
  });

  it('only ever contacts the ntfy server it was given', () => {
    expect(scenario.network.stray).toEqual([]);
  });
});
