import type { ConfigResponse, ErrorResponse, ExchangeResponse, ToolsResponse } from '@ntfy-mcp/shared';
import { describe, expect, it } from 'vitest';

import type { createApp } from '../app.ts';
import { setup } from '../app-test-utils.ts';
import { ntfyError, TEST_SERVER, testConfig } from '../test-utils.ts';
import { ToolName } from '../tools/names.ts';

describe('/api', () => {
  it('GET /api/config returns the default server', async () => {
    const { app } = setup();
    const body = await (await app.request('/api/config')).json<ConfigResponse>();
    expect(body).toEqual({ ntfyUrl: TEST_SERVER, oauth: false });
  });

  it('GET /api/config reports when OAuth is enabled', async () => {
    const { app } = setup(undefined, testConfig({ oauthSecret: 'x'.repeat(32) }));
    const body = await (await app.request('/api/config')).json<ConfigResponse>();
    expect(body.oauth).toBe(true);
  });

  it('GET /api/tools returns the catalog, with what each tool may do, without needing a token', async () => {
    const { app } = setup();
    const res = await app.request('/api/tools');
    const { tools } = await res.json<ToolsResponse>();
    expect(res.status).toBe(200);
    expect(tools).toHaveLength(Object.values(ToolName).length);
    const publish = tools.find((t) => t.name === ToolName.PublishNotification);
    expect(publish).toMatchObject({ readOnly: false, destructive: false });
    expect(publish?.inputSchema.required).toEqual(['topic', 'message']);
    expect(publish?.inputSchema.properties?.priority?.enum).toEqual(['min', 'low', 'default', 'high', 'max']);
    expect(tools.find((t) => t.name === ToolName.DeleteNotification)?.destructive).toBe(true);
    expect(tools.find((t) => t.name === ToolName.PollMessages)?.readOnly).toBe(true);
    // Built once, then served from memory.
    expect((await (await app.request('/api/tools')).json<ToolsResponse>()).tools).toEqual(tools);
  });

  describe('POST /api/exchange', () => {
    const post = (app: ReturnType<typeof createApp>, body: unknown) =>
      app.request('/api/exchange', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
    const credentials = { server: TEST_SERVER, username: 'alice', password: 'hunter2' };

    it('trades a username and password for a new access token', async () => {
      const { app, ntfy } = setup(() => ({ token: 'tk_fresh' }));
      const res = await post(app, credentials);
      expect(res.status).toBe(200);
      expect(res.headers.get('Cache-Control')).toBe('no-store');
      expect((await res.json<ExchangeResponse>()).token).toBe('tk_fresh');
      expect(ntfy.calls[0]?.url.href).toBe(`${TEST_SERVER}/v1/account/token`);
      expect(ntfy.calls[0]?.body).toEqual({ label: 'ntfy MCP', expires: 0 });
    });

    it('refuses servers the policy does not allow', async () => {
      const { app, ntfy } = setup();
      const res = await post(app, { ...credentials, server: 'https://evil.example.org' });
      expect(res.status).toBe(400);
      expect(ntfy.calls).toHaveLength(0);
    });

    it.each([
      ['a missing field', { server: TEST_SERVER, username: 'a' }],
      ['an empty password', { ...credentials, password: '' }],
    ])('rejects %s', async (_name, body) => {
      const { app } = setup();
      expect((await post(app, body)).status).toBe(400);
    });

    it('rejects a body that is not JSON', async () => {
      const { app } = setup();
      expect((await app.request('/api/exchange', { method: 'POST', body: 'nope' })).status).toBe(400);
    });

    it('reports a wrong password as a bad gateway with ntfy’s reason', async () => {
      const { app } = setup(() => ntfyError(401, 40101, 'unauthorized'));
      const res = await post(app, credentials);
      expect(res.status).toBe(502);
      expect((await res.json<ErrorResponse>()).error).toContain('unauthorized');
    });

    it('does not log the password or the token', async () => {
      const { app, logs } = setup(() => ({ token: 'tk_fresh' }));
      await post(app, credentials);
      expect(logs.join('\n')).toContain('access token created');
      expect(logs.join('\n')).not.toMatch(/tk_fresh|hunter2/);
    });

    it('rejects an oversized body', async () => {
      const { app } = setup();
      const res = await app.request('/api/exchange', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Content-Length': '99999' },
        body: '{}',
      });
      expect(res.status).toBe(413);
    });
  });
});
