import type { AppEnv } from '@mcp-commons/worker';
import { Hono } from 'hono';
import { describe, expect, it } from 'vitest';
import * as z from 'zod/v4';

import { createLogger } from '../logger.ts';
import { NtfyTransportError } from '../ntfy/errors.ts';
import { errorHandler, pathOf } from './errors.ts';

function appThrowing(error: unknown) {
  const logs: string[] = [];
  const app = new Hono<AppEnv>()
    .get('/x', () => {
      throw error;
    })
    .onError(errorHandler(createLogger('debug', (_l, line) => logs.push(line))));
  return { app, logs };
}

describe('errorHandler', () => {
  it('answers invalid input with 400 and nothing more', async () => {
    const { app } = appThrowing(z.object({ a: z.string() }).safeParse({}).error);
    const res = await app.request('/x');
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'Invalid request' });
  });

  it('answers an ntfy failure with 502 and its message', async () => {
    const { app } = appThrowing(new NtfyTransportError('Could not reach the ntfy server'));
    const res = await app.request('/x');
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: 'Could not reach the ntfy server' });
  });

  it('hides anything unexpected behind a 500, and logs it', async () => {
    const { app, logs } = appThrowing(new Error('database exploded'));
    const res = await app.request('/x');
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'Internal error' });
    expect(logs.join('\n')).toContain('database exploded');
  });
});

describe('pathOf', () => {
  it.each([
    ['/mcp', '/mcp'],
    ['/api/tools', '/api/tools'],
    ['/mcp/secret', '/mcp/<topic>'],
    ['/mcp/ntfy.example.com/secret', '/mcp/<host>/<topic>'],
  ])('%s → %s', (path, logged) => {
    expect(pathOf(path)).toBe(logged);
  });
});
