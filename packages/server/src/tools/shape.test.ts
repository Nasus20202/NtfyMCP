import { describe, expect, it } from 'vitest';

import { pickAccount, pickEvent, pickServerConfig, priorityNumber } from './shape.ts';

describe('priorityNumber', () => {
  it('maps names to ntfy’s numbers', () => {
    expect(['min', 'low', 'default', 'high', 'max'].map((n) => priorityNumber(n as 'min'))).toEqual([
      1, 2, 3, 4, 5,
    ]);
  });
});

describe('pickEvent', () => {
  it('keeps what a reader needs, naming the priority and dropping the topic and expiry', () => {
    expect(
      pickEvent({
        id: 'a',
        time: 1,
        expires: 2,
        event: 'message',
        topic: 'secret',
        sequence_id: 'seq',
        title: 'T',
        message: 'M',
        priority: 1,
        tags: ['x'],
        content_type: 'text/markdown',
        click: 'https://c.example',
        icon: 'https://i.example/i.png',
        actions: [{ action: 'view' }],
        attachment: { name: 'f.png', url: 'https://f.example/f.png', type: 'image/png', size: 3, expires: 9 },
      }),
    ).toEqual({
      id: 'a',
      time: '1970-01-01T00:00:01+00:00',
      event: 'message',
      sequence_id: 'seq',
      title: 'T',
      message: 'M',
      priority: 'min',
      tags: ['x'],
      markdown: true,
      click: 'https://c.example',
      icon: 'https://i.example/i.png',
      actions: [{ action: 'view' }],
      attachment: { name: 'f.png', url: 'https://f.example/f.png', type: 'image/png', size: 3 },
    });
  });

  it('leaves out a sequence id equal to the id, the default priority and plain text', () => {
    expect(
      pickEvent({
        id: 'a',
        time: 1,
        event: 'message',
        topic: 't',
        sequence_id: 'a',
        priority: 3,
        content_type: 'x',
      }),
    ).toEqual({ id: 'a', time: '1970-01-01T00:00:01+00:00', event: 'message' });
  });
});

describe('pickAccount', () => {
  it('copes with a body that is not an account', () => {
    expect(pickAccount(null)).toEqual({
      signed_in: true,
      username: undefined,
      role: undefined,
      subscriptions: [],
      reservations: [],
      limits: undefined,
      usage_today: undefined,
    });
    expect(pickAccount({ username: 'a', subscriptions: 'x', reservations: {} })).toMatchObject({
      subscriptions: [],
      reservations: [],
    });
  });
});

describe('pickServerConfig', () => {
  it('keeps only the settings a model can use', () => {
    expect(pickServerConfig({ enable_login: false, web_push_public_key: 'k', base_url: '' })).toEqual({
      enable_login: false,
    });
    expect(pickServerConfig(undefined)).toEqual({});
  });
});
