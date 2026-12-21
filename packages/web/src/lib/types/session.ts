// State shared by the page's steps.

/** How the agent will connect: with an account's access token, or to one topic without an account. */
export type AccessMode = 'token' | 'topic';

export interface Session {
  mode: AccessMode;
  /** The user's ntfy access token; kept in memory only. */
  token: string;
  /** The ntfy server the user wants to use; starts as the server's default. */
  server: string;
  /** The server's default (NTFY_URL), used to decide whether a server header is needed. */
  defaultServer: string;
  /** What the user typed for a topic endpoint: a topic name or a topic URL. */
  topic: string;
  /** Whether the server offers OAuth sign-in. */
  oauth: boolean;
}
