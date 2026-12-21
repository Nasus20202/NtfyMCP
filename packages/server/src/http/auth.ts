import { SERVER_HEADER, TOKEN_HEADER, type TopicRef } from '@ntfy-mcp/shared';

import type { Caller } from '../mcp.ts';
import { Sealer } from '../oauth/sealer.ts';
import { accessSeal, SealKind } from '../oauth/types.ts';
import type { ServerPolicy } from '../server-policy.ts';
import { HttpError } from './errors.ts';

const BEARER = /^bearer\s+(.+)$/i;

/** Extracts the credential from `Authorization: Bearer …`, falling back to `X-Ntfy-Token`. */
export function tokenFrom(headers: Headers): string {
  const bearer = BEARER.exec(headers.get('Authorization') ?? '')?.[1];
  return (bearer ?? headers.get(TOKEN_HEADER) ?? '').trim();
}

export interface AuthOptions {
  policy: ServerPolicy;
  /** Present when OAuth is enabled: lets callers present an access token instead of a raw ntfy token. */
  sealer?: Sealer | undefined;
  /** Where clients can discover how to sign in (RFC 9728); advertised on 401 when OAuth is enabled. */
  resourceMetadataUrl?: string | undefined;
}

/**
 * Resolves who is calling `/mcp` and which server they want. The credential is either a raw ntfy access token
 * (server from the server header) or an OAuth access token issued by this server (server fixed inside it, and
 * possibly anonymous). Throws HttpError when it is missing or unusable.
 */
export async function authenticate(headers: Headers, options: AuthOptions): Promise<Caller> {
  const { policy, sealer } = options;
  const credential = tokenFrom(headers);
  if (!credential)
    throw unauthorized(
      options,
      'Missing ntfy access token: send "Authorization: Bearer <token>", or use /mcp/<topic> without an account',
    );

  if (sealer && Sealer.isSealed(credential)) {
    const grant = await sealer.open(SealKind.Access, credential, accessSeal);
    if (!grant) throw unauthorized(options, 'The access token is invalid or expired', 'invalid_token');
    return { token: grant.token, server: policy.validate(grant.server) };
  }
  return { token: credential, server: policy.resolve(headers.get(SERVER_HEADER)) };
}

/**
 * The caller of a topic endpoint (`/mcp/<topic>`), which needs no account. A raw ntfy token, if sent, is used, for
 * topics that need one; OAuth tokens are for `/mcp` only, since they carry a server of their own.
 */
export function topicCaller(headers: Headers, ref: TopicRef, policy: ServerPolicy): Caller {
  const credential = tokenFrom(headers);
  if (Sealer.isSealed(credential))
    throw new HttpError(
      400,
      'OAuth access tokens are for /mcp; a topic endpoint takes an ntfy token or none',
    );
  return { token: credential, server: policy.validate(ref.server), topic: ref.topic };
}

function unauthorized(options: AuthOptions, message: string, error?: string): HttpError {
  const params = [
    'realm="ntfy-mcp"',
    ...(options.resourceMetadataUrl ? [`resource_metadata="${options.resourceMetadataUrl}"`] : []),
    ...(error ? [`error="${error}"`] : []),
  ];
  return new HttpError(401, message, { 'WWW-Authenticate': `Bearer ${params.join(', ')}` });
}
