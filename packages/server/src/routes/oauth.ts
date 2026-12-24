import { type AppEnv, ConsentRejection, oauthRoutes as sharedOauthRoutes } from '@mcp-commons/worker';
import type { Hono } from 'hono';
import * as z from 'zod/v4';

import type { Logger } from '../logger.ts';
import { NtfyClient } from '../ntfy/client.ts';
import { NtfyError, NtfyTransportError } from '../ntfy/errors.ts';
import type { Sealer } from '../oauth/sealer.ts';
import { codeSeal, type Credentials, refreshSeal } from '../oauth/types.ts';
import { ServerNotAllowedError, type ServerPolicy } from '../server-policy.ts';

export { CONSENT_PATH, OAUTH_PATHS } from '@mcp-commons/worker';

/** The consent form: the server, and an access token, or none for anonymous access to public topics. */
const consentFields = z.object({
  server: z.string().min(1),
  token: z.string().max(200).default(''),
});

type DecodedCode = z.output<typeof codeSeal>;
type DecodedRefresh = z.output<typeof refreshSeal>;

/**
 * A minimal, stateless OAuth 2.1 authorization server for MCP clients that cannot send a static header
 * (e.g. ChatGPT). The "login" is pasting an ntfy access token (or none, for public topics); everything issued is a
 * sealed blob that carries that token, so nothing is stored. See `oauth/sealer.ts`.
 */
export function oauthRoutes(deps: {
  sealer: Sealer;
  policy: ServerPolicy;
  fetch: typeof fetch;
  logger: Logger;
}): Hono<AppEnv> {
  const { sealer, policy, logger } = deps;

  return sharedOauthRoutes<Credentials, z.output<typeof consentFields>>({
    sealer,
    logger,
    requestContext: () => ({ defaultServer: policy.defaultUrl }),
    consentFields,
    async verifyConsent({ server: requestedServer, token: rawToken }) {
      const token = rawToken.trim();
      // Set once the server passes the policy, so a rejection by ntfy is logged with the server it came from.
      let server: string | undefined;
      try {
        server = policy.validate(requestedServer);
        const client = new NtfyClient({ baseUrl: server, token, fetch: deps.fetch, logger });
        // A token is checked by reading its account; without one, the server must at least answer.
        await (token ? client.account() : client.health());
      } catch (error) {
        const rejection = consentRejection(error, token !== '');
        // The policy and the client throw only the errors consentRejection knows.
        /* v8 ignore if */
        if (!rejection) throw error;
        throw new ConsentRejection(rejection.reason, rejection.message, { server });
      }
      return {
        grant: { token, server },
        logFields: { server, anonymous: token === '' },
      };
    },
    codeSeal,
    refreshSeal,
    buildCode: (grant, request) =>
      ({
        ...grant,
        clientId: request.client_id,
        redirectUri: request.redirect_uri,
        challenge: request.code_challenge,
      }) satisfies z.input<typeof codeSeal>,
    clientIdOf: (decoded) => (decoded as DecodedCode | DecodedRefresh).clientId,
    grantFromCode: (decoded) => {
      const { token, server } = decoded as DecodedCode;
      return { token, server };
    },
    grantFromRefresh: (decoded) => {
      const { token, server } = decoded as DecodedRefresh;
      return { token, server };
    },
  });
}

/** The reason logged and the message shown when a consent submission is sent back to the user. */
function consentRejection(
  error: unknown,
  withToken: boolean,
): { reason: string; message: string } | undefined {
  if (error instanceof ServerNotAllowedError) return { reason: 'server_not_allowed', message: error.message };
  if (error instanceof NtfyError)
    return withToken && (error.status === 401 || error.status === 403)
      ? { reason: 'ntfy_rejected', message: 'ntfy rejected this access token. Check it and the server.' }
      : { reason: 'ntfy_error', message: error.message };
  // Nothing else is thrown there.
  return error instanceof NtfyTransportError
    ? { reason: 'ntfy_unreachable', message: 'Could not reach that ntfy server.' }
    : /* v8 ignore next */ undefined;
}
