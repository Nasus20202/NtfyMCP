import { approveAuthorization as approve, authorizationUrl } from '@mcp-commons/e2e';

import { ALICE } from '../mock/data.ts';

export { authorizationUrl };

/** Plays the user: opens the authorization URL, pastes the ntfy access token on the consent page and allows access. */
export const approveAuthorization = (authorizeUrl: string): Promise<void> =>
  approve(authorizeUrl, { fieldLabel: 'Access token (optional)', credential: ALICE.token });
