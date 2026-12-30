import { afterEach, describe, expect, it, vi } from 'vitest';

import { callTool, setup } from '../app-test-utils.ts';
import { ndjson, ntfyError } from '../test-utils.ts';
import { limitResult, MAX_RESULT_CHARS } from './define.ts';
import { ToolName } from './names.ts';

afterEach(() => vi.restoreAllMocks());

describe('limitResult', () => {
  it('leaves a result that fits alone', () => {
    const text = JSON.stringify({ a: 'x'.repeat(1000) });
    expect(limitResult(text)).toBe(text);
  });

  it('cuts a longer one, says so and how much there was, and stays below what clients cut', () => {
    const text = JSON.stringify({
      items: Array.from({ length: 20_000 }, (_, i) => ({ id: i, name: 'n"ame' })),
    });
    const limited = limitResult(text);
    const parsed = JSON.parse(limited) as Record<string, unknown>;
    expect(parsed).toMatchObject({ truncated: true, total_chars: text.length });
    expect(Number(parsed.shown_chars)).toBeLessThan(MAX_RESULT_CHARS);
    expect(String(parsed.note)).toContain('smaller `limit`');
    expect(String(parsed.partial)).toBe(text.slice(0, Number(parsed.shown_chars)));
    expect(limited.length).toBeLessThanOrEqual(MAX_RESULT_CHARS);
  });

  it('applies to tools: a huge poll comes back cut, not whole', async () => {
    const big = Array.from({ length: 500 }, (_, i) => ({
      id: `m${i}`,
      time: i,
      event: 'message',
      topic: 't',
      message: 'x'.repeat(4000),
    }));
    const { app } = setup(() => ndjson(big));
    const { body } = await callTool(app, ToolName.PollMessages, { topic: 't', limit: 500 });
    const text = body.result?.content?.[0]?.text ?? '';
    expect(JSON.parse(text)).toMatchObject({ truncated: true });
    expect(text.length).toBeLessThanOrEqual(MAX_RESULT_CHARS);
  });
});

describe('tool logging', () => {
  it('warns about a slow call', async () => {
    let now = 0;
    vi.spyOn(Date, 'now').mockImplementation(() => (now += 3000));
    const { app, logs } = setup(() => ({}));
    await callTool(app, ToolName.GetAccount);
    const line = logs
      .map((l) => JSON.parse(l) as Record<string, unknown>)
      .find((l) => l.tool === ToolName.GetAccount && l.ok === true);
    expect(line).toMatchObject({ level: 'warn', ok: true });
    expect(String(line?.msg)).toContain('slow');
  });

  it('names a failure by HTTP status when ntfy gave no code', async () => {
    const { app, logs } = setup(() => Response.json({ error: 'nope' }, { status: 418 }));
    await callTool(app, ToolName.GetAccount);
    const lines = logs.map((l) => JSON.parse(l) as Record<string, unknown>);
    expect(lines.find((l) => l.tool === ToolName.GetAccount && l.ok === false)).toMatchObject({
      ok: false,
      error: '418',
    });
  });

  it('names a transport failure', async () => {
    const { app, logs } = setup(() => ntfyError(200, 0, 'x'));
    // A 200 with an error body is still a 200: ntfy only reports errors with an error status.
    await callTool(app, ToolName.GetAccount);
    expect(logs.join('\n')).toContain('"ok":true');
    const broken = setup(() => new Response('x', { status: 503 }));
    await callTool(broken.app, ToolName.GetAccount);
    const lines = broken.logs.map((l) => JSON.parse(l) as Record<string, unknown>);
    expect(lines.find((l) => l.tool === ToolName.GetAccount && l.ok === false)).toMatchObject({
      ok: false,
      error: 'transport',
    });
  });
});
