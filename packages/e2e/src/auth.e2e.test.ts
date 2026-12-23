import { McpClient, rpc } from '@mcp-commons/e2e';
import { describe, expect, it } from 'vitest';

import { ALICE, BOB, CAROL, OTHER_SERVER_URL, SERVER_URL } from './mock/data.ts';
import { useWorld } from './world.ts';

describe('header authentication, default server only', () => {
  const world = useWorld({ ALLOWED_NTFY_HOSTS: '' });
  const account = (headers: Record<string, string>) =>
    rpc(world.worker, headers, 'tools/call', { name: 'get_account', arguments: {} });
  const userOf = (reply: Awaited<ReturnType<typeof account>>) =>
    JSON.parse((reply.body.result as { content: { text: string }[] }).content[0]?.text ?? '{}') as {
      username?: string;
    };

  describe('the credential', () => {
    it('accepts Authorization: Bearer', async () => {
      const reply = await account({ Authorization: `Bearer ${ALICE.token}` });
      expect(reply.status).toBe(200);
      expect(userOf(reply).username).toBe('alice');
    });

    it('accepts the scheme in any case', async () => {
      expect(userOf(await account({ Authorization: `bEaReR ${ALICE.token}` })).username).toBe('alice');
    });

    it('accepts X-Ntfy-Token for clients that cannot set Authorization', async () => {
      expect(userOf(await account({ 'X-Ntfy-Token': BOB.token })).username).toBe('bob');
    });

    it('prefers Authorization over X-Ntfy-Token', async () => {
      const reply = await account({ Authorization: `Bearer ${ALICE.token}`, 'X-Ntfy-Token': BOB.token });
      expect(userOf(reply).username).toBe('alice');
    });

    it('trims whitespace around the token', async () => {
      expect(userOf(await account({ 'X-Ntfy-Token': `  ${ALICE.token}  ` })).username).toBe('alice');
    });

    it('sends the token to ntfy as a Bearer token, and nothing else from the caller', async () => {
      await account({
        Authorization: `Bearer ${ALICE.token}`,
        Cookie: 'session=abc',
        'X-Forwarded-For': '1.2.3.4',
      });
      const [request] = world.ntfy.requests;
      expect(request?.authorization).toBe(`Bearer ${ALICE.token}`);
      expect(JSON.stringify(request)).not.toMatch(/session=abc|1\.2\.3\.4/);
    });
  });

  describe('a missing or unusable credential', () => {
    it.each([
      ['no credentials', {}],
      ['an empty Authorization header', { Authorization: '' }],
      ['a Basic Authorization header', { Authorization: 'Basic dXNlcjpwYXNz' }],
      ['"Bearer" without a token', { Authorization: 'Bearer ' }],
      ['an empty X-Ntfy-Token', { 'X-Ntfy-Token': '   ' }],
    ])('answers 401 with a Bearer challenge for %s, without contacting ntfy', async (_name, headers) => {
      const reply = await account(headers);
      expect(reply.status).toBe(401);
      expect(reply.headers.get('WWW-Authenticate')).toMatch(/^Bearer realm="ntfy-mcp"/);
      expect(reply.body.error).toMatch(/Missing ntfy access token/);
      expect(world.ntfy.requests).toHaveLength(0);
    });

    it('does not advertise OAuth when it is not configured', async () => {
      expect((await account({})).headers.get('WWW-Authenticate')).not.toContain('resource_metadata');
    });

    it('lets ntfy judge a token that looks well-formed but is wrong', async () => {
      const reply = await account({ Authorization: 'Bearer tk_definitelywrong' });
      expect(reply.status).toBe(200);
      const result = reply.body.result as { isError?: boolean; content: { text: string }[] };
      expect(result.isError).toBe(true);
      expect(result.content[0]?.text).toContain('unauthorized (HTTP 401, code 40101)');
    });

    it('treats a token that merely looks sealed as an ntfy token when OAuth is off', async () => {
      await account({ Authorization: 'Bearer nm1.AAAA' });
      expect(world.ntfy.requests[0]?.authorization).toBe('Bearer nm1.AAAA');
    });
  });

  describe('choosing the ntfy server', () => {
    const withServer = (server: string) =>
      account({ Authorization: `Bearer ${ALICE.token}`, 'X-Ntfy-URL': server });

    it('uses the configured default server when no header is sent', async () => {
      await account({ Authorization: `Bearer ${ALICE.token}` });
      expect(world.ntfy.requests).toHaveLength(1);
      expect(world.other.requests).toHaveLength(0);
    });

    it('accepts the default server named explicitly, in any spelling', async () => {
      for (const spelling of [SERVER_URL, `${SERVER_URL}/`, 'HTTPS://NTFY.EXAMPLE.COM']) {
        expect((await withServer(spelling)).status, spelling).toBe(200);
      }
      expect(world.ntfy.requests).toHaveLength(3);
    });

    it.each([
      ['another server', OTHER_SERVER_URL, 'not allowed'],
      ['a host that only starts like the default', 'https://ntfy.example.com.evil.example', 'not allowed'],
      ['plain http', 'http://ntfy.example.com', 'must use https'],
      ['a non-web scheme', 'file:///etc/passwd', 'must use https'],
      ['credentials in the URL', 'https://user:pass@ntfy.example.com', 'credentials'],
      ['a query string', 'https://ntfy.example.com/?x=1', 'query'],
      ['a topic URL', 'https://ntfy.example.com/alerts', 'just the address'],
      ['not a URL', 'ntfy please', 'Invalid ntfy server URL'],
    ])('refuses %s with 400 and contacts nothing', async (_name, server, reason) => {
      const reply = await withServer(server);
      expect(reply.status).toBe(400);
      expect(reply.body.error).toContain(reason);
      expect(world.network.servers.flatMap((s) => s.requests)).toHaveLength(0);
      expect(world.network.stray).toEqual([]);
    });
  });
});

describe('header authentication, any public ntfy server allowed', () => {
  const world = useWorld({ ALLOWED_NTFY_HOSTS: '*' });

  it('talks to the server named in X-Ntfy-URL, with that server’s own accounts', async () => {
    const client = McpClient.bearer(world.worker, CAROL.token, { 'X-Ntfy-URL': OTHER_SERVER_URL });
    expect(await client.json('get_account')).toMatchObject({
      username: 'carol',
      subscriptions: [{ topic: 'carol-home', server: OTHER_SERVER_URL, name: 'Home' }],
    });
    expect(world.other.requests).toHaveLength(1);
    expect(world.ntfy.requests).toHaveLength(0);
  });

  it('does not let a token of one server work on another', async () => {
    const result = await McpClient.bearer(world.worker, ALICE.token, { 'X-Ntfy-URL': OTHER_SERVER_URL }).call(
      'get_account',
    );
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toContain('unauthorized');
  });

  it('still refuses private and non-public hosts, so the Worker cannot be aimed at internal services', async () => {
    for (const server of [
      'https://localhost',
      'https://127.0.0.1',
      'https://10.0.0.5',
      'https://169.254.169.254',
      'https://[::1]',
      'https://intranet',
      'https://ntfy.local',
      'https://ntfy.internal',
      'https://api.localhost',
    ]) {
      const reply = await rpc(
        world.worker,
        { Authorization: 'Bearer tk_x', 'X-Ntfy-URL': server },
        'tools/list',
      );
      expect(reply.status, server).toBe(400);
      expect(reply.body.error, server).toMatch(/public hostname/);
    }
    expect(world.network.stray).toEqual([]);
  });
});
