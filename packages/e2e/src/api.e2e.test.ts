import { McpClient } from '@mcp-commons/e2e';
import type { ConfigResponse, ErrorResponse, ExchangeResponse, ToolsResponse } from '@ntfy-mcp/shared';
import { describe, expect, it } from 'vitest';

import { ALICE, OTHER_SERVER_URL, SERVER_URL } from './mock/data.ts';
import { useWorld } from './world.ts';

describe('the setup page API', () => {
  const world = useWorld({ ALLOWED_NTFY_HOSTS: '' }, { clearLogs: true });
  const exchange = (body: unknown) =>
    world.worker.fetch('/api/exchange', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });

  it('GET /api/config names the default server and reports OAuth as off', async () => {
    const res = await world.worker.fetch('/api/config');
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toContain('max-age');
    expect((await res.json()) as ConfigResponse).toEqual({ ntfyUrl: SERVER_URL, oauth: false });
  });

  it('GET /api/tools lists the same tools as the MCP endpoint, without needing a token', async () => {
    const res = await world.worker.fetch('/api/tools');
    const { tools } = (await res.json()) as ToolsResponse;
    const mcp = await McpClient.bearer(world.worker, ALICE.token).listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(mcp.map((t) => t.name).sort());
    for (const tool of tools) {
      const listed = mcp.find((t) => t.name === tool.name);
      expect(listed?.annotations?.readOnlyHint, tool.name).toBe(tool.readOnly);
      expect(listed?.annotations?.destructiveHint, tool.name).toBe(tool.destructive);
    }
    expect(world.ntfy.requests).toHaveLength(0);
  });

  describe('POST /api/exchange', () => {
    it('creates a token with a username and password, which then works on /mcp', async () => {
      const res = await exchange({ server: SERVER_URL, username: 'alice', password: ALICE.password });
      expect(res.status).toBe(200);
      expect(res.headers.get('Cache-Control')).toBe('no-store');
      const { token } = (await res.json()) as ExchangeResponse;
      expect(token).toMatch(/^tk_alice/);
      expect(world.ntfy.requests[0]?.body).toEqual({ label: 'ntfy MCP', expires: 0 });

      expect(await McpClient.bearer(world.worker, token).json('get_account')).toMatchObject({
        username: 'alice',
      });
    });

    it('passes on ntfy’s refusal of a wrong password as a bad gateway with the reason', async () => {
      const res = await exchange({ server: SERVER_URL, username: 'alice', password: 'wrong' });
      expect(res.status).toBe(502);
      expect(((await res.json()) as ErrorResponse).error).toContain('unauthorized');
    });

    it('reports an unreachable server as a bad gateway', async () => {
      world.ntfy.down = true;
      expect((await exchange({ server: SERVER_URL, username: 'a', password: 'b' })).status).toBe(502);
    });

    it('never contacts a server the policy does not allow', async () => {
      for (const server of [OTHER_SERVER_URL, 'https://evil.example.org', 'http://ntfy.example.com']) {
        expect((await exchange({ server, username: 'a', password: 'b' })).status, server).toBe(400);
      }
      expect(world.network.servers.flatMap((s) => s.requests)).toHaveLength(0);
    });

    it('never logs the password or the new token', async () => {
      const res = await exchange({ server: SERVER_URL, username: 'alice', password: ALICE.password });
      const { token } = (await res.json()) as ExchangeResponse;
      const raw = await world.worker.rawLogs();
      expect(raw).toContain('access token created');
      expect(raw).not.toContain(ALICE.password);
      expect(raw).not.toContain(token);
    });

    it('rejects malformed and oversized bodies without contacting ntfy', async () => {
      for (const body of [
        'nope',
        { server: SERVER_URL },
        { server: SERVER_URL, username: 'a', password: '' },
      ]) {
        expect((await exchange(body)).status).toBe(400);
      }
      expect(
        (await exchange({ server: SERVER_URL, username: 'a', password: 'x'.repeat(10_000) })).status,
      ).toBe(413);
      expect(world.ntfy.requests).toHaveLength(0);
    });
  });

  it('answers unknown API paths with a JSON 404, and does not expose the exchange through GET', async () => {
    const res = await world.worker.fetch('/api/nope');
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'Not found' });
    expect((await world.worker.fetch('/api/exchange')).status).toBe(404);
  });
});
