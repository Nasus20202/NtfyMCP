import { type AppEnv, mcpClientFrom, mcpMethodsFrom } from '@mcp-commons/worker';
import { topicFromPath } from '@ntfy-mcp/shared';
import { type Context, Hono } from 'hono';

import { authenticate, topicCaller } from '../http/auth.ts';
import { HttpError } from '../http/errors.ts';
import type { Logger } from '../logger.ts';
import type { Caller, McpEndpoint } from '../mcp.ts';
import type { Sealer } from '../oauth/sealer.ts';
import type { ServerPolicy } from '../server-policy.ts';
import { OAUTH_PATHS } from './oauth.ts';

/**
 * The MCP endpoints: `/mcp`, behind authentication (`sealer` is present when OAuth is enabled), and `/mcp/<topic>`
 * or `/mcp/<host>/<topic>`, bound to one topic and usable without an account.
 */
export function mcpRoutes(deps: {
  endpoint: McpEndpoint;
  policy: ServerPolicy;
  logger: Logger;
  sealer: Sealer | undefined;
}): Hono<AppEnv> {
  const { endpoint, policy, logger, sealer } = deps;

  const serve = async (c: Context<AppEnv>, caller: Caller) => {
    if (c.req.method === 'POST') {
      const body = await c.req.raw
        .clone()
        .json()
        .catch(() => undefined);
      const methods = mcpMethodsFrom(body);
      if (methods.length > 0) {
        logger.debug(`[mcp] ${methods.join(', ')}`, {
          ...c.get('client'),
          methods,
          bound: caller.topic !== undefined,
        });
      }
      const mcpClient = mcpClientFrom(body);
      if (mcpClient)
        logger.info('[mcp] client initialized', {
          ...c.get('client'),
          ...mcpClient,
          bound: caller.topic !== undefined,
        });
    }
    return endpoint.handle(c.req.raw, caller, { ...c.get('client') });
  };

  return new Hono<AppEnv>()
    .all('/mcp', async (c) => {
      const caller = await authenticate(c.req.raw.headers, {
        policy,
        sealer,
        resourceMetadataUrl: sealer
          ? `${new URL(c.req.url).origin}${OAUTH_PATHS.resourceMetadata}/mcp`
          : undefined,
      });
      return serve(c, caller);
    })
    .all('/mcp/*', async (c) => {
      const ref = topicFromPath(c.req.path, policy.defaultUrl);
      if (!ref) throw new HttpError(404, 'Not found: use /mcp, /mcp/<topic> or /mcp/<server host>/<topic>');
      return serve(c, topicCaller(c.req.raw.headers, ref, policy));
    });
}
