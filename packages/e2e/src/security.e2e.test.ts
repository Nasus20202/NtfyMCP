import { McpClient, rpc } from '@mcp-commons/e2e';
import { describe, expect, it } from 'vitest';

import { ALICE, SERVER_URL } from './mock/data.ts';
import { useWorld } from './world.ts';

/** What every tool may send to ntfy: the calls the Worker knows, and nothing that touches the account. */
const ALLOWED_REQUESTS = [
  /^POST \/$/,
  /^GET \/[-\w]+\/json$/,
  /^PUT \/[-\w]+\/[-\w]+\/clear$/,
  /^DELETE \/[-\w]+\/[-\w]+$/,
  /^GET \/v1\/(account|health|config)$/,
];

describe('security', () => {
  const world = useWorld({}, { clearLogs: true });
  const alice = () => McpClient.bearer(world.worker, ALICE.token);

  it('only ever makes the requests it knows, even when a model tries to steer it elsewhere', async () => {
    const attempts: [string, Record<string, unknown>][] = [
      ['publish_notification', { topic: '../v1/account', message: 'x' }],
      ['publish_notification', { topic: 'alice-x', message: 'x', icon: 'javascript:alert(1)' }],
      ['clear_notification', { topic: 'alice-x', sequence_id: '../../v1/account/token' }],
      ['delete_notification', { topic: 'alice-x', sequence_id: 'a/b' }],
      ['poll_messages', { topic: 'alice-x', since: 'all&auth=x' }],
      ['poll_messages', { topic: 'alice-x?x=1' }],
      ['get_account', { topic: 'x' }],
    ];
    for (const [tool, args] of attempts) await alice().call(tool, args);
    for (const tool of (await alice().listTools()).map((t) => t.name))
      await alice().call(tool, { topic: 'alice-x', sequence_id: 's', message: 'm' });

    for (const request of world.ntfy.requests) {
      const line = `${request.method} ${request.url.pathname}`;
      expect(
        ALLOWED_REQUESTS.some((r) => r.test(line)),
        line,
      ).toBe(true);
      expect(request.url.search === '' || request.url.searchParams.get('poll') === '1', line).toBe(true);
      expect(request.url.searchParams.has('auth'), line).toBe(false);
    }
    expect(world.network.stray).toEqual([]);
  });

  it('marks what each tool does, so clients ask before sending or deleting', async () => {
    const tools = Object.fromEntries((await alice().listTools()).map((t) => [t.name, t.annotations]));
    expect(tools.poll_messages).toMatchObject({ readOnlyHint: true });
    expect(tools.get_account).toMatchObject({ readOnlyHint: true });
    expect(tools.publish_notification).toMatchObject({ readOnlyHint: false, destructiveHint: false });
    expect(tools.delete_notification).toMatchObject({ readOnlyHint: false, destructiveHint: true });
  });

  it('never shows the model the account’s tokens, sync topic or contact details', async () => {
    const account = JSON.stringify(await alice().json('get_account'));
    expect(account).not.toMatch(/tk_|st_|SYNC|\+48|@example\.com/);
  });

  it('never logs the token, topics or message text', async () => {
    await alice().json('publish_notification', {
      topic: 'alice-secret-topic',
      message: 'PRIVATE MESSAGE',
      title: 'PRIVATE TITLE',
    });
    await alice().json('poll_messages', { topic: 'alice-secret-topic' });
    await alice().call('publish_notification', {
      topic: 'forbidden-secret-topic',
      message: 'PRIVATE MESSAGE',
    });
    const raw = await world.worker.rawLogs();
    expect(raw).toContain('[tool] publish_notification');
    for (const secret of [ALICE.token, 'secret-topic', 'PRIVATE']) expect(raw).not.toContain(secret);
  });

  it('identifies callers in logs only by IP and a token fingerprint', async () => {
    await rpc(
      world.worker,
      { Authorization: `Bearer ${ALICE.token}`, 'CF-Connecting-IP': '203.0.113.4' },
      'tools/list',
    );
    const line = (await world.worker.logs()).find((l) => l.msg.startsWith('[http] POST /mcp'));
    expect(line).toMatchObject({
      ip: '203.0.113.4',
      tokenId: expect.stringMatching(/^[0-9a-f]{12}$/) as string,
    });
  });

  it('does not follow a redirect from the ntfy server', async () => {
    const original = world.ntfy.handle.bind(world.ntfy);
    world.ntfy.handle = () =>
      Promise.resolve(
        new Response(null, { status: 302, headers: { Location: 'https://evil.example/steal' } }),
      );
    try {
      const result = await alice().call('get_account');
      expect(result.isError).toBe(true);
      expect(world.network.stray).toEqual([]);
    } finally {
      world.ntfy.handle = original;
    }
    expect(SERVER_URL).toContain('ntfy');
  });
});
