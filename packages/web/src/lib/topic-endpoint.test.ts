import { describe, expect, it } from 'vitest';

import { formatCount, randomTopic, topicEndpoint, useServer } from './topic-endpoint';

const DEFAULT = 'https://ntfy.sh';

describe('topicEndpoint', () => {
  it('is nothing while the field is empty', () => {
    expect(topicEndpoint('  ', DEFAULT)).toBeUndefined();
  });

  it('turns a name or a URL into the endpoint path', () => {
    expect(topicEndpoint('alerts', DEFAULT)).toEqual({ path: '/mcp/alerts' });
    expect(topicEndpoint('https://ntfy.sh/alerts', DEFAULT)).toEqual({ path: '/mcp/alerts' });
    expect(topicEndpoint('ntfy.example.com/alerts', DEFAULT)).toEqual({
      path: '/mcp/ntfy.example.com/alerts',
    });
  });

  it('explains what is wrong', () => {
    expect(topicEndpoint('not a topic', DEFAULT)?.error).toMatch(/not a topic/);
  });
});

describe('randomTopic', () => {
  it('adds a random suffix of unambiguous characters', () => {
    expect(randomTopic('alerts', (n) => new Uint8Array(n).fill(0))).toBe('alerts_aaaaaaaaaa');
    expect(randomTopic()).toMatch(/^mcp_[a-z2-9]{10}$/);
  });
});

describe('useServer', () => {
  const session = (mode: 'token' | 'topic', topic = '') => ({
    mode,
    topic,
    server: DEFAULT,
    defaultServer: DEFAULT,
  });

  it('sets the server field in account mode, leaving the topic alone', () => {
    const s = session('token', 'alerts');
    useServer(s, 'ntfy.envs.net');
    expect(s).toMatchObject({ server: 'https://ntfy.envs.net', topic: 'alerts' });
  });

  it('moves the topic to the server in topic mode, keeping its name', () => {
    const s = session('topic', 'https://ntfy.sh/alerts');
    useServer(s, 'ntfy.envs.net');
    expect(s.topic).toBe('https://ntfy.envs.net/alerts');
    expect(topicEndpoint(s.topic, DEFAULT)).toEqual({ path: '/mcp/ntfy.envs.net/alerts' });
  });

  it('makes up a topic name when there is none yet', () => {
    const s = session('topic', '');
    useServer(s, 'ntfy.envs.net');
    expect(s.topic).toMatch(/^https:\/\/ntfy\.envs\.net\/mcp_[a-z2-9]{10}$/);
  });
});

describe('formatCount', () => {
  it('groups thousands', () => {
    expect(formatCount(17280)).toBe('17,280');
    expect(formatCount(250)).toBe('250');
  });
});
