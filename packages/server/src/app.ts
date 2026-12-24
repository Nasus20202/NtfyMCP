import type { AppEnv } from '@mcp-commons/worker';
import { Hono } from 'hono';

import type { AppConfig } from './config.ts';
import { clientInfo } from './http/client-info.ts';
import { errorHandler, jsonError } from './http/errors.ts';
import { requestLogger } from './http/request-logger.ts';
import { type Logger, silentLogger } from './logger.ts';
import { createMcpEndpoint } from './mcp.ts';
import { Sealer } from './oauth/sealer.ts';
import { apiRoutes } from './routes/api.ts';
import { mcpRoutes } from './routes/mcp.ts';
import { oauthRoutes } from './routes/oauth.ts';
import { ServerPolicy } from './server-policy.ts';

export interface AppDeps {
  /** Outbound HTTP; replaced in tests. */
  fetch?: typeof fetch;
  logger?: Logger;
}

/** Builds the HTTP app: the MCP endpoints under /mcp and the setup page's API under /api. */
export function createApp(config: AppConfig, deps: AppDeps = {}): Hono<AppEnv> {
  const logger = deps.logger ?? silentLogger;
  const fetchImpl = deps.fetch ?? fetch.bind(globalThis);
  const policy = new ServerPolicy(config);
  const sealer = config.oauthSecret ? new Sealer(config.oauthSecret) : undefined;

  const app = new Hono<AppEnv>()
    .use(clientInfo())
    .use(requestLogger(logger))
    .route(
      '/',
      mcpRoutes({ endpoint: createMcpEndpoint({ fetch: fetchImpl, logger }), policy, logger, sealer }),
    )
    .route('/', apiRoutes({ policy, fetch: fetchImpl, logger, oauth: sealer !== undefined }));
  if (sealer) app.route('/', oauthRoutes({ sealer, policy, fetch: fetchImpl, logger }));
  return app.notFound((c) => c.json(jsonError('Not found'), 404)).onError(errorHandler(logger));
}
