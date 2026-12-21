/** The mock ntfy servers' users, topics and permissions. */

export const SERVER_URL = 'https://ntfy.example.com';
/** A second, self-hosted ntfy server, which callers may select when the Worker allows it. */
export const OTHER_SERVER_URL = 'https://push.other.example.org';

export type Permission = 'rw' | 'ro' | 'wo';

export interface MockUser {
  username: string;
  password: string;
  /** The access token the user already has (as the web app's "Create access token" makes it). */
  token: string;
  tier?: { code: string; name: string };
  subscriptions: { base_url: string; topic: string; display_name: string | null }[];
  reservations: { topic: string; everyone: string }[];
}

export const ALICE: MockUser = {
  username: 'alice',
  password: 'alice-password',
  token: 'tk_alicealicealicealicealicealic',
  tier: { code: 'pro', name: 'Pro' },
  subscriptions: [
    { base_url: SERVER_URL, topic: 'alice-alerts', display_name: 'Alerts' },
    { base_url: SERVER_URL, topic: 'public-news', display_name: null },
  ],
  reservations: [{ topic: 'alice-alerts', everyone: 'deny-all' }],
};

export const BOB: MockUser = {
  username: 'bob',
  password: 'bob-password',
  token: 'tk_bobbobbobbobbobbobbobbobbobbob',
  subscriptions: [],
  reservations: [],
};

export const CAROL: MockUser = {
  username: 'carol',
  password: 'carol-password',
  token: 'tk_carolcarolcarolcarolcarolcar',
  subscriptions: [{ base_url: OTHER_SERVER_URL, topic: 'carol-home', display_name: 'Home' }],
  reservations: [],
};

/**
 * Who may do what on which topics, as ntfy's `auth-access` entries: the first matching rule wins, `*` as a user is
 * everyone (signed in or not), and a pattern may end in `*`. Anything that matches no rule is denied
 * (`auth-default-access: deny-all`), as on a locked-down self-hosted server.
 */
export const ACCESS: { user: string; topic: string; permission: Permission }[] = [
  { user: 'alice', topic: 'alice-*', permission: 'rw' },
  { user: 'bob', topic: 'bob-*', permission: 'rw' },
  { user: 'carol', topic: 'carol-*', permission: 'rw' },
  { user: '*', topic: 'public-*', permission: 'rw' },
  { user: '*', topic: 'readonly', permission: 'ro' },
  { user: '*', topic: 'writeonly', permission: 'wo' },
];

export const LIMITS = {
  basis: 'tier',
  messages: 5000,
  messages_expiry_duration: 43200,
  emails: 20,
  calls: 0,
  reservations: 3,
  attachment_total_size: 104857600,
  attachment_file_size: 15728640,
  attachment_expiry_duration: 10800,
  attachment_bandwidth: 524288000,
};

export const CONFIG = {
  base_url: '',
  app_root: '/app',
  enable_login: true,
  require_login: false,
  enable_signup: false,
  enable_payments: false,
  enable_calls: false,
  enable_emails: true,
  enable_reset_password: false,
  enable_reservations: true,
  enable_web_push: true,
  billing_contact: '',
  web_push_public_key: 'BEMjM0sNxh41x0a6Lz3YaqkJ7AUhZefxsOQgw',
  disallowed_topics: ['docs', 'static', 'file', 'app', 'account', 'settings', 'signup', 'login', 'v1'],
  config_hash: '8884467073321641',
};
