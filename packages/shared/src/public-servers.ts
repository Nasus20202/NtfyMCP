/** An ntfy server anyone may use, and what it allows without an account. */
export interface PublicServer {
  host: string;
  /** Where it is hosted (by its IP address). */
  country: string;
  /** Messages a day without an account, counted per IP address. */
  dailyMessages: number;
  /** How long the server keeps messages for `poll_messages`. */
  cacheHours: number;
  /** Whether one can sign up, and so use access tokens and reserved topics. */
  accounts: boolean;
}

/** The default server, as measured from a Worker; its limits apply per IP address unless the plan is paid. */
export const NTFY_SH: PublicServer = {
  host: 'ntfy.sh',
  country: 'United States',
  dailyMessages: 250,
  cacheHours: 12,
  accounts: true,
};

/**
 * Public ntfy servers to use when ntfy.sh refuses messages. ntfy.sh counts anonymous and free accounts per IP
 * address, and a Worker shares Cloudflare's addresses with everyone else, so its daily quota is often spent before
 * our users get to it. These servers answered requests from the Worker in December 2026, with the limits they
 * report in `/v1/account`; others on ntfy's list did not (they were down, or refused Cloudflare's connections).
 * Their operators can read the messages.
 */
export const PUBLIC_SERVERS: readonly PublicServer[] = [
  { host: 'ntfy.tedomum.fr', country: 'France', dailyMessages: 17_280, cacheHours: 12, accounts: false },
  { host: 'ntfy.envs.net', country: 'Finland', dailyMessages: 17_280, cacheHours: 12, accounts: false },
  { host: 'ntfy.4d2.org', country: 'United States', dailyMessages: 17_280, cacheHours: 72, accounts: true },
  { host: 'notify.utilibre.org', country: 'Germany', dailyMessages: 100, cacheHours: 1, accounts: false },
];

/** The servers as a short list for messages: `ntfy.tedomum.fr, ntfy.envs.net`. */
export const publicServerHosts = (count = 2): string =>
  PUBLIC_SERVERS.slice(0, count)
    .map((s) => s.host)
    .join(', ');
