import type { ErrorResponse } from '@ntfy-mcp/shared';

import { createApp } from './app.ts';
import { createLogger } from './logger.ts';
import { fakeNtfy, type RecordedCall, testConfig } from './test-utils.ts';

/** Helpers for tests that drive the whole app: its MCP endpoint over HTTP, against a fake ntfy server. */

export const MCP_HEADERS = {
  'Content-Type': 'application/json',
  Accept: 'application/json, text/event-stream',
};

export const USER_TOKEN = 'tk_usertokenusertokenusertoken1';

export interface RpcResponse {
  result?: {
    tools?: {
      name: string;
      inputSchema: { properties?: Record<string, unknown>; required?: string[] };
      annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean; idempotentHint?: boolean };
    }[];
    instructions?: string;
    content?: { text: string; type?: string }[];
    isError?: boolean;
  };
  error?: { message: string };
}

/** The app wired to a fake ntfy server that answers with `respond`, collecting its log lines. */
export function setup(respond: (call: RecordedCall) => unknown = () => ({}), config = testConfig()) {
  const ntfy = fakeNtfy(respond);
  const logs: string[] = [];
  const logger = createLogger('debug', (_l, line) => logs.push(line));
  const app = createApp(config, { fetch: ntfy.fetch, logger });
  return { app, ntfy, logs };
}

export interface RpcReply {
  status: number;
  headers: Headers;
  /** The JSON-RPC message, or the JSON error body for HTTP-level failures. */
  body: RpcResponse & Partial<ErrorResponse>;
}

/** The MCP endpoint answers either plain JSON or a single SSE `data:` event; read it fully either way. */
export async function readReply(res: Response): Promise<RpcReply> {
  const text = await res.text();
  const data = text.split('\n').find((line) => line.startsWith('data: '));
  return {
    status: res.status,
    headers: res.headers,
    body: JSON.parse(data ? data.slice(6) : text || '{}') as RpcReply['body'],
  };
}

export async function rpc(
  app: ReturnType<typeof createApp>,
  method: string,
  params?: unknown,
  headers: Record<string, string> = {},
  path = '/mcp',
): Promise<RpcReply> {
  const res = await app.request(path, {
    method: 'POST',
    headers: { ...MCP_HEADERS, Authorization: `Bearer ${USER_TOKEN}`, ...headers },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  return readReply(res);
}

export const callTool = (
  app: ReturnType<typeof createApp>,
  name: string,
  args: unknown = {},
  headers: Record<string, string> = {},
  path = '/mcp',
) => rpc(app, 'tools/call', { name, arguments: args }, headers, path);

/** The text of a tool result, parsed as JSON. */
export const resultJson = <T = Record<string, unknown>>(reply: RpcReply): T =>
  JSON.parse(reply.body.result?.content?.[0]?.text ?? 'null') as T;
