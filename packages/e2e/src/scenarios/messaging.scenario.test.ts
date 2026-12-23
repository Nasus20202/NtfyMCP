import { McpClient, textOf } from '@mcp-commons/e2e';
import { describe, expect, it } from 'vitest';

import { USERS, useScenario } from './world.ts';

interface Sent {
  id: string;
  sequence_id: string;
  time: number;
  scheduled_for?: string;
}

interface Polled {
  count: number;
  messages: {
    id: string;
    event: string;
    message?: string;
    title?: string;
    sequence_id?: string;
    priority?: string;
    tags?: string[];
    markdown?: boolean;
    actions?: { action: string; label: string }[];
  }[];
}

/** What a model does, against a real ntfy server: every id comes from an earlier answer. */
describe('sending and reading notifications on a real ntfy server', () => {
  const scenario = useScenario();
  const alice = () => McpClient.bearer(scenario.worker, USERS.alice.token);

  it('publishes with every option ntfy stores, and reads it back the same', async () => {
    const topic = scenario.topic('alice');
    const sent = await alice().json<Sent>('publish_notification', {
      topic,
      message: 'Backup **done**',
      title: 'NAS',
      priority: 'high',
      tags: ['white_check_mark', 'nas'],
      markdown: true,
      click: 'https://nas.example.com',
      actions: [
        { action: 'view', label: 'Open', url: 'https://nas.example.com' },
        { action: 'copy', label: 'Copy', value: '42' },
      ],
    });
    const { messages } = await alice().json<Polled>('poll_messages', { topic });
    expect(messages).toEqual([
      expect.objectContaining({
        id: sent.id,
        event: 'message',
        title: 'NAS',
        message: 'Backup **done**',
        priority: 'high',
        tags: ['white_check_mark', 'nas'],
        markdown: true,
        actions: [
          expect.objectContaining({ action: 'view', label: 'Open' }),
          expect.objectContaining({ action: 'copy', label: 'Copy' }),
        ],
      }),
    ]);
  });

  it('updates, clears and deletes a notification by its id', async () => {
    const topic = scenario.topic('alice');
    const sent = await alice().json<Sent>('publish_notification', { topic, message: 'Downloading' });
    expect(sent.sequence_id).toBe(sent.id);
    await alice().json('update_notification', { topic, sequence_id: sent.sequence_id, message: 'Done' });
    await alice().json('clear_notification', { topic, sequence_id: sent.sequence_id });
    await alice().json('delete_notification', { topic, sequence_id: sent.sequence_id });

    const { messages } = await alice().json<Polled>('poll_messages', { topic });
    expect(messages.map((m) => [m.event, m.message])).toEqual([
      ['message', 'Downloading'],
      ['message', 'Done'],
      ['message_clear', undefined],
      ['message_delete', undefined],
    ]);
    expect(messages.slice(1).every((m) => m.sequence_id === sent.id)).toBe(true);
  });

  it('schedules a message, shows it only with `scheduled`, and cancels it', async () => {
    const topic = scenario.topic('alice');
    const sent = await alice().json<Sent>('publish_notification', {
      topic,
      message: 'Later',
      delay: '1h',
      sequence_id: 'later',
    });
    expect(Date.parse(sent.scheduled_for ?? '')).toBeGreaterThan(
      (Math.floor(Date.now() / 1000) + 3500) * 1000,
    );
    expect((await alice().json<Polled>('poll_messages', { topic })).count).toBe(0);
    expect((await alice().json<Polled>('poll_messages', { topic, scheduled: true })).count).toBe(1);
    await alice().json('delete_notification', { topic, sequence_id: 'later' });
    const after = await alice().json<Polled>('poll_messages', { topic, scheduled: true });
    expect(after.messages.filter((m) => m.event === 'message')).toEqual([]);
  });

  it('filters by priority and tags, and reads on from the last id it saw', async () => {
    const topic = scenario.topic('alice');
    const first = await alice().json<Sent>('publish_notification', { topic, message: 'a', priority: 'low' });
    await alice().json('publish_notification', { topic, message: 'b', priority: 'max', tags: ['x', 'y'] });
    await alice().json('publish_notification', { topic, message: 'c', tags: ['x'] });

    const since = await alice().json<Polled>('poll_messages', { topic, since: first.id });
    expect(since.messages.map((m) => m.message)).toEqual(['b', 'c']);
    const max = await alice().json<Polled>('poll_messages', { topic, priority: ['max'] });
    expect(max.messages.map((m) => m.message)).toEqual(['b']);
    const tagged = await alice().json<Polled>('poll_messages', { topic, tags: ['x', 'y'] });
    expect(tagged.messages.map((m) => m.message)).toEqual(['b']);
    const latest = await alice().json<Polled>('poll_messages', { topic, since: 'latest' });
    expect(latest.messages.map((m) => m.message)).toEqual(['c']);
  });

  it('passes on what ntfy refuses, in words a model can act on', async () => {
    const topic = scenario.topic('alice');
    const soon = await alice().call('publish_notification', { topic, message: 'x', delay: '1s' });
    expect(textOf(soon)).toContain('invalid delay parameter: too small');
    const email = await alice().call('publish_notification', { topic, message: 'x', email: 'a@example.com' });
    expect(textOf(email)).toContain('e-mail notifications are not enabled');
    const since = await alice().call('poll_messages', { topic, since: 'whenever' });
    expect(textOf(since)).toContain('invalid since parameter');
  });

  it('reads the account and the server’s settings', async () => {
    expect(await alice().json('get_account')).toMatchObject({
      signed_in: true,
      username: 'alice',
      role: 'user',
    });
    expect(await alice().json('get_server_info')).toMatchObject({
      health: { healthy: true },
      enable_login: true,
      enable_reservations: true,
      enable_emails: false,
    });
  });
});
