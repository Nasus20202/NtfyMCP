import { request } from '@mcp-commons/web/lib/api.ts';
import type { ConfigResponse, ExchangeRequest, ExchangeResponse } from '@ntfy-mcp/shared';

export { fetchAuthorizeContext, fetchTools, submitConsent } from '@mcp-commons/web/lib/api.ts';

export const fetchConfig = () => request<ConfigResponse>('/api/config');

/** Asks the backend to create an access token on the ntfy server with the user's username and password. */
export async function createToken(body: ExchangeRequest): Promise<string> {
  const created = await request<ExchangeResponse>('/api/exchange', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return created.token;
}
