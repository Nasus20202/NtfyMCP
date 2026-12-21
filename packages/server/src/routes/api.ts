import type { ConfigResponse, ExchangeResponse, ToolInfo, ToolsResponse } from '@ntfy-mcp/shared';
import { TOKEN_LABEL } from '@ntfy-mcp/shared';
import { Hono } from 'hono';
import * as z from 'zod/v4';

import { limitBody } from '../http/body-limit.ts';
import type { AppEnv } from '../http/context.ts';
import type { Logger } from '../logger.ts';
import { createAccessToken } from '../ntfy/client.ts';
import type { ServerPolicy } from '../server-policy.ts';
import { toolCatalog } from '../tools/catalog.ts';

const MAX_EXCHANGE_BODY_BYTES = 4096;
const CACHE_SECONDS = 300;

const exchangeRequest = z.object({
  server: z.string().min(1).max(500),
  username: z.string().min(1).max(200),
  password: z.string().min(1).max(1000),
});

/** The JSON API behind the setup page. */
export function apiRoutes(deps: {
  policy: ServerPolicy;
  fetch: typeof fetch;
  logger: Logger;
  oauth: boolean;
}): Hono<AppEnv> {
  const { policy, logger } = deps;
  // Built on first use: converting every tool schema costs CPU that /mcp requests never need.
  let catalog: ToolInfo[] | undefined;

  return new Hono<AppEnv>()
    .get('/api/config', (c) => {
      c.header('Cache-Control', `public, max-age=${CACHE_SECONDS}`);
      return c.json<ConfigResponse>({ ntfyUrl: policy.defaultUrl, oauth: deps.oauth });
    })
    .get('/api/tools', (c) => {
      c.header('Cache-Control', `public, max-age=${CACHE_SECONDS}`);
      return c.json<ToolsResponse>({ tools: (catalog ??= toolCatalog()) });
    })
    .post('/api/exchange', limitBody(MAX_EXCHANGE_BODY_BYTES), async (c) => {
      // Trades a username and password for a new access token on the ntfy server, like the web app's "Create
      // access token". Only servers allowed by the policy are contacted; the password is neither stored nor logged.
      const body = exchangeRequest.parse(await c.req.json().catch(() => undefined));
      const server = policy.validate(body.server);
      const token = await createAccessToken(server, { ...body, label: TOKEN_LABEL }, deps.fetch);
      logger.info('access token created', { ...c.get('client'), server });

      c.header('Cache-Control', 'no-store');
      return c.json<ExchangeResponse>({ token });
    });
}
