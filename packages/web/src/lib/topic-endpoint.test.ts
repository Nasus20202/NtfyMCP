import { describe, expect, it } from 'vitest';

import { randomTopic, topicEndpoint } from './topic-endpoint';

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
