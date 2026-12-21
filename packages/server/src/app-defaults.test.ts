import { afterEach, describe, expect, it, vi } from 'vitest';

import { createApp } from './app.ts';
import { testConfig } from './test-utils.ts';

afterEach(() => vi.unstubAllGlobals());

describe('createApp defaults', () => {
  it('uses the global fetch and a silent logger when none are given', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ healthy: true }));
    vi.stubGlobal('fetch', fetchMock);
    const app = createApp(testConfig());
    const res = await app.request('/mcp', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: 'Bearer tk_x',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'get_server_info', arguments: {} },
      }),
    });
    expect(res.status).toBe(200);
    await res.text();
    expect(fetchMock).toHaveBeenCalled();
  });
});
