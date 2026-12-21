import { fetchConfig } from './api';
import type { Session } from './types/session';

export const session: Session = $state({
  mode: 'token',
  token: '',
  server: '',
  defaultServer: '',
  topic: '',
  oauth: false,
});

/** Fetch the server's default ntfy server and use it unless the user already picked one. */
export async function loadDefaultServer(): Promise<void> {
  const { ntfyUrl, oauth } = await fetchConfig();
  session.oauth = oauth;
  session.defaultServer = ntfyUrl;
  if (!session.server) session.server = ntfyUrl;
}
