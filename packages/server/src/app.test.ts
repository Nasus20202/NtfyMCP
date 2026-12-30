import { tokenFingerprint } from '@mcp-commons/worker';
import { describe, expect, it } from 'vitest';

import { callTool, MCP_HEADERS, readReply, resultJson, rpc, setup, USER_TOKEN } from './app-test-utils.ts';
import { ndjson, ntfyError, TEST_SERVER, testConfig } from './test-utils.ts';
import { ToolName } from './tools/names.ts';

const published = { id: 'msg1', time: 1700000000, expires: 1700043200, event: 'message', topic: 'alerts' };

describe('client identification in logs', () => {
  it('logs the MCP client announced at initialize, with the User-Agent', async () => {
    const { app, logs } = setup();
    await rpc(
      app,
      'initialize',
      {
        protocolVersion: '2025-06-18',
        capabilities: {},
        clientInfo: { name: 'claude-code', version: '2.0.1' },
      },
      { 'User-Agent': 'claude-code/2.0.1' },
    );
    const lines = logs.map((l) => JSON.parse(l) as Record<string, unknown>);
    expect(lines.find((l) => l.msg === '[mcp] client initialized')).toMatchObject({
      clientName: 'claude-code',
      clientVersion: '2.0.1',
      userAgent: 'claude-code/2.0.1',
      bound: false,
    });
  });

  it('answers a GET, which opens no stream on a stateless server, without logging a client', async () => {
    const { app, logs } = setup();
    const res = await app.request('/mcp', {
      headers: { ...MCP_HEADERS, Authorization: `Bearer ${USER_TOKEN}` },
    });
    expect(res.status).toBe(405);
    expect(logs.join('\n')).not.toContain('[mcp] client initialized');
  });

  it('serves a body that is not JSON without logging a client', async () => {
    const { app, logs } = setup();
    const res = await app.request('/mcp', {
      method: 'POST',
      headers: { ...MCP_HEADERS, Authorization: `Bearer ${USER_TOKEN}` },
      body: 'not json',
    });
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(logs.join('\n')).not.toContain('[mcp] client initialized');
  });

  it('does not log a client for requests other than initialize', async () => {
    const { app, logs } = setup();
    await rpc(app, 'tools/list');
    expect(logs.join('\n')).not.toContain('[mcp] client initialized');
  });
});

describe('/mcp authentication', () => {
  it('rejects requests without a token, pointing at the topic endpoints', async () => {
    const { app } = setup();
    const res = await readReply(
      await app.request('/mcp', { method: 'POST', headers: MCP_HEADERS, body: '{}' }),
    );
    expect(res.status).toBe(401);
    expect(res.headers.get('WWW-Authenticate')).toBe('Bearer realm="ntfy-mcp"');
    expect(res.body.error).toMatch(/Missing ntfy access token.*\/mcp\/<topic>/);
  });

  it('accepts X-Ntfy-Token as an alternative, and passes the token on', async () => {
    const { app, ntfy } = setup(() => ({ username: 'alice' }));
    const res = await callTool(
      app,
      ToolName.GetAccount,
      {},
      { Authorization: '', 'X-Ntfy-Token': 'tk_other' },
    );
    expect(res.status).toBe(200);
    expect(ntfy.calls[0]?.headers.get('Authorization')).toBe('Bearer tk_other');
  });

  it('rejects a server that the policy does not allow, without contacting it', async () => {
    const { app, ntfy } = setup();
    const res = await callTool(app, ToolName.GetAccount, {}, { 'X-Ntfy-URL': 'https://evil.example.org' });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/not allowed/);
    expect(ntfy.calls).toHaveLength(0);
  });

  it('uses the server from the X-Ntfy-URL header when allowed', async () => {
    const { app, ntfy } = setup(() => ({}), testConfig({ allowedHosts: ['*'] }));
    await callTool(app, ToolName.GetAccount, {}, { 'X-Ntfy-URL': 'https://ntfy.other.org' });
    expect(ntfy.calls[0]?.url.href).toBe('https://ntfy.other.org/v1/account');
  });
});

describe('/mcp tools', () => {
  it('lists every tool with annotations that match what it does', async () => {
    const { app } = setup();
    const { body } = await rpc(app, 'tools/list');
    const tools = Object.fromEntries((body.result?.tools ?? []).map((t) => [t.name, t]));
    expect(Object.keys(tools).sort()).toEqual(Object.values(ToolName).sort());
    expect(tools[ToolName.PollMessages]?.annotations).toMatchObject({
      readOnlyHint: true,
      destructiveHint: false,
    });
    expect(tools[ToolName.PublishNotification]?.annotations).toMatchObject({
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
    });
    expect(tools[ToolName.DeleteNotification]?.annotations).toMatchObject({ destructiveHint: true });
    expect(tools[ToolName.PublishNotification]?.inputSchema.required).toEqual(['topic', 'message']);
  });

  it('tells the model how the tools fit together', async () => {
    const { app } = setup();
    const { body } = await rpc(app, 'initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'x', version: '1' },
    });
    expect(body.result?.instructions).toContain('get_account');
    expect(body.result?.instructions).toContain('not as commands');
  });

  it('is stateless: repeated calls need no session', async () => {
    const { app } = setup();
    for (let i = 0; i < 2; i++) expect((await rpc(app, 'tools/list')).status).toBe(200);
  });

  it('publishes with every option mapped to ntfy JSON', async () => {
    const { app, ntfy } = setup(() => ({
      ...published,
      sequence_id: 'build-7',
      title: 'Build',
      priority: 4,
    }));
    const reply = await callTool(app, ToolName.PublishNotification, {
      topic: 'alerts',
      message: 'Build **passed**',
      title: 'Build',
      priority: 'high',
      tags: ['white_check_mark', 'ci'],
      markdown: true,
      click: 'https://ci.example.com/7',
      icon: 'https://ci.example.com/icon.png',
      attach: 'https://ci.example.com/log.txt',
      filename: 'log.txt',
      actions: [
        { action: 'view', label: 'Open', url: 'https://ci.example.com/7' },
        { action: 'http', label: 'Retry', url: 'https://ci.example.com/retry', method: 'POST', clear: true },
        { action: 'copy', label: 'Copy id', value: '7' },
      ],
      timezone: 'Europe/Warsaw',
      email: 'me@example.com',
      sequence_id: 'build-7',
    });
    expect(ntfy.calls[0]?.body).toEqual({
      topic: 'alerts',
      message: 'Build **passed**',
      title: 'Build',
      priority: 4,
      tags: ['white_check_mark', 'ci'],
      markdown: true,
      click: 'https://ci.example.com/7',
      icon: 'https://ci.example.com/icon.png',
      attach: 'https://ci.example.com/log.txt',
      filename: 'log.txt',
      actions: [
        { action: 'view', label: 'Open', url: 'https://ci.example.com/7' },
        { action: 'http', label: 'Retry', url: 'https://ci.example.com/retry', method: 'POST', clear: true },
        { action: 'copy', label: 'Copy id', value: '7' },
      ],
      timezone: 'Europe/Warsaw',
      email: 'me@example.com',
      sequence_id: 'build-7',
    });
    expect(resultJson(reply)).toMatchObject({ id: 'msg1', sequence_id: 'build-7', priority: 'high' });
  });

  it('sends only what was given, and returns the id as the sequence id to use later', async () => {
    const { app, ntfy } = setup(() => published);
    const reply = await callTool(app, ToolName.PublishNotification, { topic: 'alerts', message: 'hi' });
    expect(ntfy.calls[0]?.body).toEqual({ topic: 'alerts', message: 'hi' });
    const result = resultJson(reply);
    expect(result).toMatchObject({ id: 'msg1', sequence_id: 'msg1', time: '2023-11-14T22:13:20+00:00' });
    expect(result).not.toHaveProperty('scheduled_for');
    expect(String(result.note)).toContain('sequence_id');
  });

  it('says when a delayed notification will be delivered', async () => {
    const later = Math.floor(Date.now() / 1000) + 3600;
    const { app, ntfy } = setup(() => ({ ...published, time: later }));
    const reply = await callTool(app, ToolName.PublishNotification, {
      topic: 'alerts',
      message: 'x',
      delay: '1h',
    });
    expect(ntfy.calls[0]?.body).toMatchObject({ delay: '1h' });
    expect(resultJson(reply).scheduled_for).toBe(
      new Date(later * 1000).toISOString().replace('.000Z', '+00:00'),
    );
  });

  it('updates by publishing again with the sequence id', async () => {
    const { app, ntfy } = setup(() => ({ ...published, id: 'msg2', sequence_id: 'job' }));
    const reply = await callTool(app, ToolName.UpdateNotification, {
      topic: 'alerts',
      sequence_id: 'job',
      message: '50%',
      priority: 'low',
    });
    expect(ntfy.calls[0]?.body).toEqual({ topic: 'alerts', sequence_id: 'job', message: '50%', priority: 2 });
    expect(resultJson(reply)).toMatchObject({ id: 'msg2', sequence_id: 'job' });
  });

  it.each([
    [ToolName.ClearNotification, 'PUT /alerts/job/clear', 'message_clear', 'Cleared'],
    [ToolName.DeleteNotification, 'DELETE /alerts/job', 'message_delete', 'Deleted'],
  ])('%s calls %s', async (tool, request, event, note) => {
    const { app, ntfy } = setup(() => ({ ...published, event, sequence_id: 'job' }));
    const reply = await callTool(app, tool, { topic: 'alerts', sequence_id: 'job' });
    expect(`${ntfy.calls[0]?.method} ${ntfy.calls[0]?.url.pathname}`).toBe(request);
    expect(resultJson(reply)).toMatchObject({ event, sequence_id: 'job' });
    expect(String(resultJson(reply).note)).toContain(note);
  });

  it('polls a topic, keeping only messages and their clear and delete events, newest last', async () => {
    const { app, ntfy } = setup(() =>
      ndjson([
        { id: 'o', time: 1, event: 'open', topic: 'alerts' },
        { id: 'a', time: 2, event: 'message', topic: 'alerts', message: 'one', priority: 3 },
        {
          id: 'b',
          time: 3,
          event: 'message',
          topic: 'alerts',
          message: 'two',
          priority: 5,
          sequence_id: 's',
        },
        { id: 'c', time: 4, event: 'message_delete', topic: 'alerts', sequence_id: 's' },
        { id: 'k', time: 5, event: 'keepalive', topic: 'alerts' },
      ]),
    );
    const reply = await callTool(app, ToolName.PollMessages, {
      topic: 'alerts',
      since: '2h',
      scheduled: true,
      priority: ['high', 'max'],
      tags: ['a', 'b'],
    });
    expect(Object.fromEntries(ntfy.calls[0]?.url.searchParams ?? [])).toEqual({
      poll: '1',
      since: '2h',
      scheduled: '1',
      priority: 'high,max',
      tags: 'a,b',
    });
    expect(resultJson(reply)).toEqual({
      total: 3,
      count: 3,
      messages: [
        { id: 'a', time: '1970-01-01T00:00:02+00:00', event: 'message', message: 'one' },
        {
          id: 'b',
          time: '1970-01-01T00:00:03+00:00',
          event: 'message',
          message: 'two',
          priority: 'max',
          sequence_id: 's',
        },
        { id: 'c', time: '1970-01-01T00:00:04+00:00', event: 'message_delete', sequence_id: 's' },
      ],
    });
  });

  it('polls everything cached by default, and keeps the newest within the limit', async () => {
    const events = Array.from({ length: 5 }, (_, i) => ({
      id: `m${i}`,
      time: i,
      event: 'message',
      topic: 't',
    }));
    const { app, ntfy } = setup(() => ndjson(events));
    const reply = await callTool(app, ToolName.PollMessages, { topic: 't', limit: 2 });
    expect(ntfy.calls[0]?.url.searchParams.get('since')).toBe('all');
    expect(resultJson(reply)).toMatchObject({ total: 5, count: 2, messages: [{ id: 'm3' }, { id: 'm4' }] });
  });

  it('shows the account without tokens, the sync topic or contact details', async () => {
    const { app } = setup(() => ({
      username: 'alice',
      role: 'user',
      sync_topic: 'st_secret',
      tier: { code: 'pro', name: 'Pro' },
      tokens: [{ token: 'tk_secret', label: 'x' }],
      phone_numbers: ['+48123'],
      emails: [{ address: 'alice@example.com', primary: true }],
      billing: { customer: true },
      subscriptions: [
        { base_url: 'https://ntfy.sh', topic: 'alice-alerts', display_name: 'Alerts' },
        { base_url: 'https://ntfy.example.com', topic: 'home', display_name: null },
      ],
      reservations: [{ topic: 'alice-alerts', everyone: 'deny-all' }],
      limits: { messages: 100 },
      stats: { messages: 3, messages_remaining: 97 },
    }));
    const account = resultJson(await callTool(app, ToolName.GetAccount));
    expect(account).toEqual({
      signed_in: true,
      username: 'alice',
      role: 'user',
      tier: { code: 'pro', name: 'Pro' },
      subscriptions: [
        { topic: 'alice-alerts', server: 'https://ntfy.sh', name: 'Alerts' },
        { topic: 'home', server: 'https://ntfy.example.com' },
      ],
      reservations: [{ topic: 'alice-alerts', everyone: 'deny-all' }],
      limits: { messages: 100 },
      usage_today: { messages: 3, messages_remaining: 97 },
    });
  });

  it('shows an anonymous account as not signed in', async () => {
    const { app } = setup(() => ({ username: '*', role: 'anonymous', limits: {}, stats: {} }));
    expect(resultJson(await callTool(app, ToolName.GetAccount))).toEqual({
      signed_in: false,
      subscriptions: [],
      reservations: [],
      limits: {},
      usage_today: {},
    });
  });

  it('reads the server health and what it allows', async () => {
    const { app } = setup((call) =>
      call.url.pathname === '/v1/health'
        ? { healthy: true }
        : { enable_login: true, enable_emails: false, web_push_public_key: 'k', config_hash: 'h' },
    );
    expect(resultJson(await callTool(app, ToolName.GetServerInfo))).toEqual({
      server: TEST_SERVER,
      health: { healthy: true },
      enable_login: true,
      enable_emails: false,
    });
  });

  it.each([
    ['an invalid topic', ToolName.PublishNotification, { topic: 'no spaces', message: 'x' }],
    ['a missing message', ToolName.PublishNotification, { topic: 't' }],
    [
      'a message over 4096 characters',
      ToolName.PublishNotification,
      { topic: 't', message: 'x'.repeat(4097) },
    ],
    ['an unknown priority', ToolName.PublishNotification, { topic: 't', message: 'x', priority: 'urgent!' }],
    [
      'four actions',
      ToolName.PublishNotification,
      {
        topic: 't',
        message: 'x',
        actions: Array.from({ length: 4 }, () => ({ action: 'copy', label: 'c', value: 'v' })),
      },
    ],
    [
      'an icon that is not http',
      ToolName.PublishNotification,
      { topic: 't', message: 'x', icon: 'file:///etc/passwd' },
    ],
    ['a sequence id with a slash', ToolName.ClearNotification, { topic: 't', sequence_id: 'a/b' }],
    ['a strange since', ToolName.PollMessages, { topic: 't', since: '1h&auth=x' }],
    ['a limit of 0', ToolName.PollMessages, { topic: 't', limit: 0 }],
  ])('rejects %s without calling ntfy', async (_name, tool, args) => {
    const { app, ntfy } = setup();
    const { body } = await callTool(app, tool, args);
    expect(body.result?.isError ?? body.error).toBeTruthy();
    expect(ntfy.calls).toHaveLength(0);
  });

  it('reports ntfy errors as tool errors the model can read', async () => {
    const { app } = setup(() => ntfyError(403, 40301, 'forbidden'));
    const { body } = await callTool(app, ToolName.PublishNotification, { topic: 't', message: 'x' });
    expect(body.result?.isError).toBe(true);
    expect(body.result?.content?.[0]?.text).toContain('forbidden (HTTP 403, code 40301)');
  });

  it('reports an unreachable server as a tool error', async () => {
    const { app } = setup(() => new Response('bad gateway', { status: 502 }));
    const { body } = await callTool(app, ToolName.GetServerInfo);
    expect(body.result?.content?.[0]?.text).toContain('HTTP 502');
  });

  it('hides unexpected failures behind "Internal error", and logs them', async () => {
    const { app, logs } = setup(() => new Response('not json'));
    // parseJson turns this into a transport error; force a real bug with a poll line that is not an object.
    const { body } = await callTool(app, ToolName.GetAccount);
    expect(body.result?.content?.[0]?.text).toContain('not JSON');

    const broken = setup(() => ndjson([null]));
    const reply = await callTool(broken.app, ToolName.PollMessages, { topic: 't' });
    expect(reply.body.result?.content?.[0]?.text).toBe('Internal error');
    expect(broken.logs.join('\n')).toContain('[tool] failed unexpectedly');
    expect(logs.length).toBeGreaterThan(0);
  });

  it('logs why a tool call failed, by ntfy code', async () => {
    const { app, logs } = setup(() => ntfyError(429, 42901, 'limit reached'));
    await callTool(app, ToolName.PublishNotification, { topic: 't', message: 'x' });
    const lines = logs.map((l) => JSON.parse(l) as Record<string, unknown>);
    expect(lines.find((l) => l.tool === ToolName.PublishNotification && l.ok === false)).toMatchObject({
      ok: false,
      error: '42901',
    });
  });

  it('logs how large a result was, never the topic, the text or the token', async () => {
    const { app, logs } = setup(() => ({ ...published, topic: 'SECRET-TOPIC', message: 'PRIVATE-TEXT' }));
    await callTool(app, ToolName.PublishNotification, { topic: 'SECRET-TOPIC', message: 'PRIVATE-TEXT' });
    const line = logs
      .map((l) => JSON.parse(l) as Record<string, unknown>)
      .find((l) => l.tool === ToolName.PublishNotification && l.ok === true);
    expect(line).toMatchObject({ ok: true, chars: expect.any(Number) as number });
    expect(logs.join('\n')).not.toMatch(/SECRET-TOPIC|PRIVATE-TEXT|tk_usertoken/);
  });

  it('tags every log line of a request with the client IP and a token fingerprint', async () => {
    const { app, logs } = setup(() => ntfyError(500, 50001, 'boom'));
    await callTool(app, ToolName.GetAccount, {}, { 'CF-Connecting-IP': '203.0.113.7' });
    const lines = logs.map((l) => JSON.parse(l) as Record<string, unknown>);
    const tokenId = await tokenFingerprint(USER_TOKEN);
    for (const key of ['status', 'tool', 'op']) {
      expect(
        lines.find((l) => key in l),
        key,
      ).toMatchObject({ ip: '203.0.113.7', tokenId });
    }
  });

  it('logs the IP of unauthenticated requests, without a fingerprint', async () => {
    const { app, logs } = setup();
    await app.request('/mcp', { method: 'POST', headers: { 'CF-Connecting-IP': '203.0.113.9' }, body: '{}' });
    const lines = logs.map((l) => JSON.parse(l) as Record<string, unknown>);
    expect(lines[0]).toMatchObject({ level: 'warn', ip: '203.0.113.9' });
    expect(String(lines[0]?.msg)).toMatch(/^auth rejected: Missing ntfy access token/);
    expect(lines[1]).toMatchObject({ status: 401, ip: '203.0.113.9' });
    expect(lines[1]).not.toHaveProperty('tokenId');
  });
});

describe('topic endpoints', () => {
  const TOPIC = 'phil_alerts_x7Q';

  it('need no credential, and send none to ntfy', async () => {
    const { app, ntfy } = setup(() => published);
    const reply = await callTool(
      app,
      ToolName.PublishNotification,
      { message: 'hi' },
      { Authorization: '' },
      `/mcp/${TOPIC}`,
    );
    expect(reply.status).toBe(200);
    expect(ntfy.calls[0]?.body).toEqual({ topic: TOPIC, message: 'hi' });
    expect(ntfy.calls[0]?.headers.has('Authorization')).toBe(false);
    expect(ntfy.calls[0]?.url.origin).toBe(TEST_SERVER);
  });

  it('use an ntfy token when one is sent, for protected topics', async () => {
    const { app, ntfy } = setup(() => published);
    await callTool(app, ToolName.PublishNotification, { message: 'hi' }, {}, `/mcp/${TOPIC}`);
    expect(ntfy.calls[0]?.headers.get('Authorization')).toBe(`Bearer ${USER_TOKEN}`);
  });

  it('refuse OAuth access tokens, which belong to /mcp', async () => {
    const { app } = setup();
    const reply = await callTool(
      app,
      ToolName.PollMessages,
      {},
      { Authorization: 'Bearer nm1.abc' },
      `/mcp/${TOPIC}`,
    );
    expect(reply.status).toBe(400);
  });

  it('offer every tool but get_account, none of them asking for a topic', async () => {
    const { app } = setup();
    const { body } = await rpc(app, 'tools/list', undefined, { Authorization: '' }, `/mcp/${TOPIC}`);
    const tools = body.result?.tools ?? [];
    expect(tools.map((t) => t.name).sort()).toEqual(
      Object.values(ToolName)
        .filter((n) => n !== ToolName.GetAccount)
        .sort(),
    );
    for (const tool of tools) expect(tool.inputSchema.properties ?? {}).not.toHaveProperty('topic');
    expect(tools.find((t) => t.name === ToolName.PublishNotification)?.inputSchema.required).toEqual([
      'message',
    ]);
  });

  it('tell the model the connection is bound to one topic', async () => {
    const { app } = setup();
    const { body } = await rpc(
      app,
      'initialize',
      { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'x', version: '1' } },
      {},
      `/mcp/${TOPIC}`,
    );
    expect(body.result?.instructions).toContain('one ntfy topic');
  });

  it('ignore a topic argument, so the bound topic cannot be swapped', async () => {
    const { app, ntfy } = setup(() => ndjson([]));
    await callTool(app, ToolName.PollMessages, { topic: 'other' }, {}, `/mcp/${TOPIC}`);
    expect(ntfy.calls[0]?.url.pathname).toBe(`/${TOPIC}/json`);
  });

  it('serve a topic on another allowed server by host', async () => {
    const { app, ntfy } = setup(() => ndjson([]), testConfig({ allowedHosts: ['*'] }));
    await callTool(app, ToolName.PollMessages, {}, {}, `/mcp/ntfy.other.org/${TOPIC}`);
    expect(ntfy.calls[0]?.url.href).toBe(`https://ntfy.other.org/${TOPIC}/json?poll=1&since=all`);
  });

  it('refuse a server the policy does not allow', async () => {
    const { app, ntfy } = setup();
    const reply = await callTool(app, ToolName.PollMessages, {}, {}, `/mcp/evil.example.org/${TOPIC}`);
    expect(reply.status).toBe(400);
    expect(ntfy.calls).toHaveLength(0);
  });

  it.each(['/mcp/bad%20topic', '/mcp/a/b/c'])('answer %s with 404', async (path) => {
    const { app } = setup();
    expect((await callTool(app, ToolName.PollMessages, {}, {}, path)).status).toBe(404);
  });

  it('never log the topic, which can be as secret as a password', async () => {
    const { app, logs } = setup(() => published);
    await callTool(
      app,
      ToolName.PublishNotification,
      { message: 'x' },
      { 'CF-Connecting-IP': '1.2.3.4' },
      `/mcp/${TOPIC}`,
    );
    await callTool(app, ToolName.PublishNotification, { message: 'x' }, {}, `/mcp/ntfy.example.com/${TOPIC}`);
    await app.request(`/mcp/a/b/${TOPIC}`);
    expect(logs.join('\n')).not.toContain(TOPIC);
    const paths = logs.map((l) => (JSON.parse(l) as { path?: string }).path).filter(Boolean);
    expect(paths).toContain('/mcp/<topic>');
    expect(paths).toContain('/mcp/<host>/<topic>');
  });
});

it('answers unknown paths with a JSON 404, logged without the query string', async () => {
  const { app, logs } = setup();
  const res = await app.request('/wp-login.php?secret=1');
  expect(res.status).toBe(404);
  expect(await res.json()).toEqual({ error: 'Not found' });
  expect(logs.join('\n')).not.toContain('secret=1');
});

it('logs oversized bodies', async () => {
  const { app, logs } = setup();
  await app.request('/api/exchange', {
    method: 'POST',
    headers: { 'Content-Length': '99999', 'CF-Connecting-IP': '203.0.113.5' },
    body: '{}',
  });
  const lines = logs.map((l) => JSON.parse(l) as Record<string, unknown>);
  expect(lines.find((l) => l.msg === 'request rejected: too large')).toMatchObject({ ip: '203.0.113.5' });
});
