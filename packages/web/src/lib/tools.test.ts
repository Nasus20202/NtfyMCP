import type { ToolInfo } from '@ntfy-mcp/shared';
import { describe, expect, it } from 'vitest';

import { codeSegments, summary, toolArguments, toolBadge } from './tools';

const tool = (inputSchema: ToolInfo['inputSchema']): ToolInfo => ({
  name: 't',
  description: 'd',
  readOnly: true,
  destructive: false,
  inputSchema,
});

describe('toolArguments', () => {
  it('flattens properties and marks required ones', () => {
    const args = toolArguments(
      tool({
        properties: { course_id: { type: 'integer', description: 'id' }, q: {} },
        required: ['course_id'],
      }),
    );
    expect(args).toEqual([
      { name: 'course_id', type: 'integer', description: 'id', required: true },
      { name: 'q', type: 'any', description: undefined, required: false },
    ]);
  });

  it('reports defaults as text', () => {
    const [arg, text] = toolArguments(
      tool({
        properties: { raw: { type: 'boolean', default: false }, since: { type: 'string', default: 'all' } },
      }),
    );
    expect(arg).toMatchObject({ name: 'raw', required: false, default: 'false' });
    expect(text).toMatchObject({ default: 'all' });
  });

  it('names choices and lists', () => {
    const args = toolArguments(
      tool({
        properties: {
          priority: { type: 'string', enum: ['low', 'high'] },
          tags: { type: 'array', items: { type: 'string' } } as never,
          list: { type: 'array' },
        },
      }),
    );
    expect(args.map((a) => a.type)).toEqual(['low | high', 'string[]', 'array']);
  });

  it('handles tools without arguments', () => {
    expect(toolArguments(tool({}))).toEqual([]);
  });
});

describe('summary', () => {
  it.each([
    ['Show the site. Rarely needed.', 'Show the site'],
    [
      'Look up one activity by its `cmid` and get its type (`modname`). Use this when',
      'Look up one activity by its cmid and get its type (modname)',
    ],
    [
      'Search ALL visible courses on the site by name, including ones the user is not enrolled in.',
      'Search ALL visible courses on the site by name, including ones the user is not enrolled in',
    ],
    ['Open https://x.org/a.b now. Then go.', 'Open https://x.org/a.b now'],
    ['no punctuation', 'no punctuation'],
  ])('%s', (input, expected) => {
    expect(summary(input)).toBe(expected);
  });
});

describe('codeSegments', () => {
  it('marks backtick spans as code', () => {
    expect(codeSegments('call `assign_id`/`forum_id`.')).toEqual([
      { text: 'call ', code: false },
      { text: 'assign_id', code: true },
      { text: '/', code: false },
      { text: 'forum_id', code: true },
      { text: '.', code: false },
    ]);
  });

  it('leaves an unmatched backtick as text', () => {
    expect(codeSegments('a ` b')).toEqual([{ text: 'a ` b', code: false }]);
  });
});

describe('toolBadge', () => {
  it('says what a tool does to ntfy', () => {
    expect(toolBadge({ readOnly: true, destructive: false })).toBe('read-only');
    expect(toolBadge({ readOnly: false, destructive: false })).toBe('sends');
    expect(toolBadge({ readOnly: false, destructive: true })).toBe('deletes');
  });
});
