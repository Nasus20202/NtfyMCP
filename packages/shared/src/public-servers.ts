/** A community-run ntfy server, from ntfy's own list (docs.ntfy.sh/integrations), checked to accept the Worker. */
export interface PublicServer {
  host: string;
  /** Where it is hosted (by its IP address). */
  country: string;
  /** What sets it apart, for the setup page. */
  note: string;
}

/**
 * Public ntfy servers to use when ntfy.sh refuses messages. ntfy.sh counts anonymous and free accounts per IP
 * address, and a Worker shares Cloudflare's addresses with everyone else, so its daily quota is often spent before
 * our users get to it. These servers answered requests from the Worker in December 2026; others on ntfy's list did
 * not (they were down, or refused Cloudflare's connections). Their operators can read the messages.
 */
export const PUBLIC_SERVERS: readonly PublicServer[] = [
  { host: 'ntfy.tedomum.fr', country: 'France', note: 'anonymous topics, high limits' },
  { host: 'ntfy.envs.net', country: 'Finland', note: 'anonymous topics, high limits' },
  { host: 'ntfy.4d2.org', country: 'United States', note: 'accounts and reserved topics; 72 h cache' },
  { host: 'notify.utilibre.org', country: 'Germany', note: 'anonymous topics, 100 messages a day' },
];

/** The servers as a short list for messages: `ntfy.tedomum.fr, ntfy.envs.net`. */
export const publicServerHosts = (count = 2): string =>
  PUBLIC_SERVERS.slice(0, count)
    .map((s) => s.host)
    .join(', ');
