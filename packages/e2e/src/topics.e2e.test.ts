import { describe, expect, it } from 'vitest';

import { McpClient, textOf } from '@mcp-commons/e2e';
import { ALICE, OTHER_SERVER_URL } from './mock/data.ts';
import { useWorld } from './world.ts';

describe('topic endpoints: one topic, no account', () => {
  const world = useWorld({ ALLOWED_NTFY_HOSTS: '*' }, { clearLogs: true });
  const topic = (name: string, headers: Record<string, string> = {}) =>
    McpClient.topic(world.worker, `/mcp/${name}`, headers);

  it('publishes anonymously to a public topic, and reads it back', async () => {
    const client = topic('public-chat');
    const sent = await client.json<{ id: string }>('publish_notification', {
      message: 'Hello from the agent',
    });
    expect(world.ntfy.requests[0]?.authorization).toBeNull();
    expect(world.ntfy.requests[0]?.user).toBe('*');

    const { messages } = await client.json<{ messages: { id: string; message: string }[] }>('poll_messages');
    expect(messages).toEqual([expect.objectContaining({ id: sent.id, message: 'Hello from the agent' })]);
  });

  it('offers no account tool and asks for no topic', async () => {
    const tools = await topic('public-chat').listTools();
    expect(tools.map((t) => t.name)).not.toContain('get_account');
    for (const tool of tools) expect(Object.keys(tool.inputSchema.properties ?? {})).not.toContain('topic');
  });

  it('cannot be pointed at another topic through a tool argument', async () => {
    await topic('public-chat').json('poll_messages', { topic: 'alice-alerts' });
    expect(world.ntfy.requests[0]?.url.pathname).toBe('/public-chat/json');
  });

  it('passes on ntfy’s refusal of a protected topic, and works there with a token', async () => {
    const anonymous = await topic('alice-alerts').call('publish_notification', { message: 'x' });
    expect(anonymous.isError).toBe(true);
    expect(textOf(anonymous)).toContain('forbidden (HTTP 403, code 40301)');

    const signedIn = topic('alice-alerts', { Authorization: `Bearer ${ALICE.token}` });
    await signedIn.json('publish_notification', { message: 'x' });
    expect(world.ntfy.delivered('alice-alerts')).toHaveLength(1);
  });

  it('respects read-only and write-only topics', async () => {
    expect((await topic('readonly').call('publish_notification', { message: 'x' })).isError).toBe(true);
    expect((await topic('readonly').call('poll_messages')).isError).toBeUndefined();
    expect((await topic('writeonly').call('poll_messages')).isError).toBe(true);
    expect((await topic('writeonly').call('publish_notification', { message: 'x' })).isError).toBeUndefined();
  });

  it('serves a topic on another server by host', async () => {
    await McpClient.topic(world.worker, `/mcp/${new URL(OTHER_SERVER_URL).host}/public-x`).json(
      'publish_notification',
      { message: 'self-hosted' },
    );
    expect(world.other.delivered('public-x')).toEqual([expect.objectContaining({ message: 'self-hosted' })]);
    expect(world.ntfy.requests).toHaveLength(0);
  });

  it('refuses an OAuth token, a private host and a path that names no topic', async () => {
    const statuses = await Promise.all(
      [
        world.worker.fetch('/mcp/public-x', {
          method: 'POST',
          headers: { Authorization: 'Bearer nm1.x' },
          body: '{}',
        }),
        world.worker.fetch('/mcp/localhost/public-x', { method: 'POST', body: '{}' }),
        world.worker.fetch('/mcp/a/b/c', { method: 'POST', body: '{}' }),
        world.worker.fetch('/mcp/not%20a%20topic', { method: 'POST', body: '{}' }),
      ].map(async (res) => (await res).status),
    );
    expect(statuses).toEqual([400, 400, 404, 404]);
    expect(world.network.stray).toEqual([]);
  });

  it('never logs the topic', async () => {
    await topic('public-secret-name-x7').json('publish_notification', { message: 'x' });
    await McpClient.topic(world.worker, `/mcp/${new URL(OTHER_SERVER_URL).host}/public-secret-name-x7`).call(
      'poll_messages',
    );
    const raw = await world.worker.rawLogs();
    expect(raw).toContain('/mcp/<topic>');
    expect(raw).toContain('/mcp/<host>/<topic>');
    expect(raw).not.toContain('secret-name');
  });
});
