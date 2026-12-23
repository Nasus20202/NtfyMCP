import { McpClient, textOf } from '@mcp-commons/e2e';
import { describe, expect, it } from 'vitest';

import { ALICE, BOB } from './mock/data.ts';
import { useWorld } from './world.ts';

interface Sent {
  id: string;
  sequence_id: string;
  time: string;
  scheduled_for?: string;
}

interface Polled {
  count: number;
  more?: number;
  messages: { id: string; event: string; message?: string; sequence_id?: string; priority?: string }[];
}

/** What an agent does with the tools, as a model would chain them: ids come from earlier answers. */
describe('flows', () => {
  const world = useWorld();
  const alice = () => McpClient.bearer(world.worker, ALICE.token);

  it('finds a topic in the account, sends to it, updates, clears and deletes the notification', async () => {
    const account = await alice().json<{ subscriptions: { topic: string }[] }>('get_account');
    const topic = account.subscriptions[0]?.topic ?? '';
    expect(topic).toBe('alice-alerts');

    const sent = await alice().json<Sent>('publish_notification', { topic, message: 'Download started' });
    await alice().json('update_notification', {
      topic,
      sequence_id: sent.sequence_id,
      message: 'Download 50%',
    });
    await alice().json('clear_notification', { topic, sequence_id: sent.sequence_id });
    await alice().json('delete_notification', { topic, sequence_id: sent.sequence_id });

    const { messages } = await alice().json<Polled>('poll_messages', { topic });
    expect(messages.map((m) => [m.event, m.message])).toEqual([
      ['message', 'Download started'],
      ['message', 'Download 50%'],
      ['message_clear', undefined],
      ['message_delete', undefined],
    ]);
    // The first message's id is its sequence id; the later events name it.
    expect(messages.slice(1).every((m) => m.sequence_id === sent.id)).toBe(true);
  });

  it('schedules a reminder, sees it with `scheduled`, and cancels it before it is sent', async () => {
    const topic = 'alice-reminders';
    const sent = await alice().json<Sent>('publish_notification', {
      topic,
      message: 'Stand up',
      delay: '30m',
      sequence_id: 'standup',
    });
    expect(Date.parse(sent.scheduled_for ?? '')).toBeGreaterThan(
      (Math.floor(Date.now() / 1000) + 1700) * 1000,
    );
    expect((await alice().json<Polled>('poll_messages', { topic })).count).toBe(0);
    expect((await alice().json<Polled>('poll_messages', { topic, scheduled: true })).count).toBe(1);

    await alice().json('delete_notification', { topic, sequence_id: 'standup' });
    const after = await alice().json<Polled>('poll_messages', { topic, scheduled: true });
    expect(after.messages.map((m) => m.event)).toEqual(['message_delete']);
  });

  it('reads only what is new since the last message it saw, filtered by priority and tags', async () => {
    const topic = 'alice-ci';
    world.ntfy.seed(topic, { message: 'old' });
    const last = world.ntfy.seed(topic, { message: 'seen' });
    world.ntfy.seed(topic, { message: 'build failed', priority: 5, tags: ['ci', 'red'] });
    world.ntfy.seed(topic, { message: 'build ok', priority: 2, tags: ['ci'] });

    const since = await alice().json<Polled>('poll_messages', { topic, since: last.id });
    expect(since.messages.map((m) => m.message)).toEqual(['build failed', 'build ok']);
    const urgent = await alice().json<Polled>('poll_messages', { topic, priority: ['max'], tags: ['ci'] });
    expect(urgent.messages).toEqual([expect.objectContaining({ message: 'build failed', priority: 'max' })]);
    const newest = await alice().json<Polled>('poll_messages', { topic, since: 'latest' });
    expect(newest.messages.map((m) => m.message)).toEqual(['build ok']);
  });

  it('keeps users apart: one cannot read or write another’s topics', async () => {
    world.ntfy.seed('alice-private', { message: 'secret' });
    const bob = McpClient.bearer(world.worker, BOB.token);
    const read = await bob.call('poll_messages', { topic: 'alice-private' });
    expect(read.isError).toBe(true);
    expect(textOf(read)).toContain('forbidden');
    expect(textOf(read)).not.toContain('secret');
    expect((await bob.call('publish_notification', { topic: 'alice-private', message: 'x' })).isError).toBe(
      true,
    );
    expect(world.ntfy.delivered('alice-private')).toHaveLength(1);
  });

  it('explains what ntfy refuses, so the model can fix the call', async () => {
    const tooSoon = await alice().call('publish_notification', {
      topic: 'alice-x',
      message: 'x',
      delay: '1s',
    });
    expect(textOf(tooSoon)).toContain('invalid delay parameter: too small');
    const tooLate = await alice().call('publish_notification', {
      topic: 'alice-x',
      message: 'x',
      delay: '5d',
    });
    expect(textOf(tooLate)).toContain('too large');
    const badSince = await alice().call('poll_messages', { topic: 'alice-x', since: 'yesterday-ish' });
    expect(textOf(badSince)).toContain('invalid since parameter');
  });

  it('reports a server that is down as a tool error, not a crash', async () => {
    world.ntfy.down = true;
    const result = await alice().call('get_server_info');
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('HTTP 502');
  });

  it('reads the server’s health and settings', async () => {
    expect(await alice().json('get_server_info')).toMatchObject({
      health: { healthy: true },
      enable_reservations: true,
      enable_emails: true,
    });
  });
});
