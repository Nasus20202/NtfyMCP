import { join } from 'node:path';

import { expectMatchesFile } from '@mcp-commons/e2e';
import { McpClient } from '@mcp-commons/e2e';
import { describe, expect, it } from 'vitest';

import { ALICE, SERVER_URL } from './mock/data.ts';
import { useWorld } from './world.ts';

const EXPECTED = join(import.meta.dirname, 'expected', 'tools');

/** Replaces what differs between runs (ids and times) with placeholders, keeping where they repeat. */
function normalise(value: unknown): unknown {
  const ids = new Map<string, string>();
  const walk = (v: unknown, key = ''): unknown => {
    if (Array.isArray(v)) return v.map((item) => walk(item));
    if (typeof v === 'object' && v !== null)
      return Object.fromEntries(Object.entries(v).map(([k, item]) => [k, walk(item, k)]));
    if (typeof v === 'string' && /^m\d{11}$/.test(v)) {
      if (!ids.has(v)) ids.set(v, `<id ${ids.size + 1}>`);
      return ids.get(v);
    }
    if (typeof v === 'number' && ['reset_at'].includes(key)) return '<time>';
    if (
      typeof v === 'string' &&
      /^\d{4}-\d{2}-\d{2}T.*[+-]\d{2}:\d{2}$/.test(v) &&
      ['time', 'scheduled_for'].includes(key)
    )
      return '<time>';
    return v;
  };
  return walk(value);
}

interface ToolCase {
  tool: string;
  args: Record<string, unknown>;
  /** What the mock ntfy must have received, as `METHOD /path`. */
  request: string;
  /** Prepares the server, e.g. with messages to read. */
  before?: (world: ReturnType<typeof useWorld>) => void;
}

// One row per tool. What the model receives is the file expected/tools/<tool>.json: the mock's answers as the
// Worker is meant to shape them. Run with UPDATE_EXPECTED=1 after changing a tool, and read the diff.
const CASES: ToolCase[] = [
  {
    tool: 'publish_notification',
    args: {
      topic: 'alice-alerts',
      message: 'Backup **finished**',
      title: 'Backup',
      priority: 'high',
      tags: ['white_check_mark', 'nas'],
      markdown: true,
      click: 'https://nas.example.com/backups',
      actions: [{ action: 'view', label: 'Open', url: 'https://nas.example.com' }],
      sequence_id: 'backup-1',
    },
    request: 'POST /',
  },
  {
    tool: 'update_notification',
    args: { topic: 'alice-alerts', sequence_id: 'job-7', message: 'Download 50%', priority: 'low' },
    request: 'POST /',
  },
  {
    tool: 'clear_notification',
    args: { topic: 'alice-alerts', sequence_id: 'job-7' },
    request: 'PUT /alice-alerts/job-7/clear',
  },
  {
    tool: 'delete_notification',
    args: { topic: 'alice-alerts', sequence_id: 'job-7' },
    request: 'DELETE /alice-alerts/job-7',
  },
  {
    tool: 'poll_messages',
    args: { topic: 'alice-alerts' },
    request: 'GET /alice-alerts/json',
    before: ({ ntfy }) => {
      ntfy.seed('alice-alerts', { title: 'Disk', message: 'Disk 91% full', priority: 4, tags: ['warning'] });
      ntfy.seed('alice-alerts', { message: 'Disk cleaned', sequence_id: 'disk' });
      ntfy.seed('alice-alerts', { event: 'message_clear', sequence_id: 'disk' });
    },
  },
  { tool: 'get_account', args: {}, request: 'GET /v1/account' },
  { tool: 'get_server_info', args: {}, request: 'GET /v1/health' },
];

describe('every tool, against the mock ntfy server', () => {
  const world = useWorld();
  const alice = () => McpClient.bearer(world.worker, ALICE.token);

  it('has a row for every tool the server lists', async () => {
    const listed = (await alice().listTools()).map((t) => t.name).sort();
    expect([...new Set(CASES.map((c) => c.tool))].sort()).toEqual(listed);
  });

  it.each(CASES)('$tool', async (c) => {
    c.before?.(world);
    const result = await alice().json(c.tool, c.args);
    expect(world.ntfy.requests.map((r) => `${r.method} ${r.url.pathname}`)).toContain(c.request);
    for (const request of world.ntfy.requests) expect(request.user).toBe('alice');
    expectMatchesFile(EXPECTED, c.tool, result, normalise);
  });

  it('sends the same request a direct ntfy client would', async () => {
    await alice().json('publish_notification', { topic: 'alice-alerts', message: 'hi', priority: 'max' });
    const [request] = world.ntfy.requests;
    expect(request?.url.href).toBe(`${SERVER_URL}/`);
    expect(request?.body).toEqual({ topic: 'alice-alerts', message: 'hi', priority: 5 });
    expect(request?.userAgent).toMatch(/^ntfy-mcp /);
    const [stored] = world.ntfy.delivered('alice-alerts');
    expect(stored).toMatchObject({ message: 'hi', priority: 5 });
  });
});
