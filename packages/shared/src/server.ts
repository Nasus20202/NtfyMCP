const TRAILING_SLASHES = /\/+$/;

export const normalizeServer = (server: string): string => server.trim().replace(TRAILING_SLASHES, '');

/** The ntfy web app's account page, where access tokens are created. */
export const accountUrl = (server: string): string => `${normalizeServer(server)}/account`;

/** Hostname for display, or the input itself if it is not a URL (yet). */
export function serverLabel(server: string): string {
  try {
    return new URL(server).hostname;
  } catch {
    return server;
  }
}

/** Whether requests need an explicit server header, i.e. the chosen server differs from the default. */
export const needsServerHeader = (server: string, defaultServer: string): boolean =>
  normalizeServer(server) !== '' && normalizeServer(server) !== normalizeServer(defaultServer);
