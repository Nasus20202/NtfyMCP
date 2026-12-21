import { describe, expect, it } from 'vitest';

import { isTopic, parseTopicInput, topicEndpointPath, TopicError, topicFromPath } from './topic.ts';

const DEFAULT = 'https://ntfy.sh';

describe('isTopic', () => {
  it.each([
    ['alerts', true],
    ['a-b_C9', true],
    ['x'.repeat(64), true],
    ['x'.repeat(65), false],
    ['', false],
    ['with space', false],
    ['a/b', false],
    ['ü', false],
  ])('%j → %s', (value, want) => {
    expect(isTopic(value)).toBe(want);
  });
});

describe('parseTopicInput', () => {
  it('puts a bare name on the default server', () => {
    expect(parseTopicInput(' alerts ', `${DEFAULT}/`)).toEqual({ server: DEFAULT, topic: 'alerts' });
  });

  it('reads a topic URL, with or without its scheme', () => {
    expect(parseTopicInput('https://ntfy.example.com/alerts', DEFAULT)).toEqual({
      server: 'https://ntfy.example.com',
      topic: 'alerts',
    });
    expect(parseTopicInput('ntfy.example.com/alerts/', DEFAULT)).toEqual({
      server: 'https://ntfy.example.com',
      topic: 'alerts',
    });
    expect(parseTopicInput('http://localhost:8080/alerts', DEFAULT)).toEqual({
      server: 'http://localhost:8080',
      topic: 'alerts',
    });
  });

  it.each([
    ['nested paths', 'https://ntfy.sh/a/b'],
    ['a query', 'https://ntfy.sh/alerts?x=1'],
    ['a fragment', 'https://ntfy.sh/alerts#x'],
    ['credentials', 'https://u:p@ntfy.sh/alerts'],
    ['no topic', 'https://ntfy.sh/'],
    ['garbage', 'not a topic'],
    ['a host with spaces', 'https://not a host/topic'],
    ['an unparsable URL', 'https://[nope/alerts'],
  ])('rejects %s', (_name, input) => {
    expect(() => parseTopicInput(input, DEFAULT)).toThrow(TopicError);
  });
});

describe('topic endpoints', () => {
  it('uses the short path on the default server', () => {
    expect(topicEndpointPath({ server: `${DEFAULT}/`, topic: 'alerts' }, DEFAULT)).toBe('/mcp/alerts');
  });

  it('names another server by host', () => {
    expect(topicEndpointPath({ server: 'https://ntfy.example.com:8443', topic: 'alerts' }, DEFAULT)).toBe(
      '/mcp/ntfy.example.com:8443/alerts',
    );
  });

  it('reads both forms back', () => {
    expect(topicFromPath('/mcp/alerts', DEFAULT)).toEqual({ server: DEFAULT, topic: 'alerts' });
    expect(topicFromPath('/mcp/ntfy.example.com/alerts', DEFAULT)).toEqual({
      server: 'https://ntfy.example.com',
      topic: 'alerts',
    });
  });

  it.each(['/mcp', '/mcp/', '/mcpx/alerts', '/mcp/bad topic', '/mcp/a/b/c', '/mcp/host/bad%20topic'])(
    'finds no topic in %j',
    (path) => {
      expect(topicFromPath(path, DEFAULT)).toBeUndefined();
    },
  );
});
