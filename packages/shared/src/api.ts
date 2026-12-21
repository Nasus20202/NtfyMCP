// Request and response bodies of the HTTP API used by the web UI.

export interface ConfigResponse {
  /** The server's default ntfy server. */
  ntfyUrl: string;
  /** Whether the server offers OAuth sign-in, so clients need no header. */
  oauth: boolean;
}

export interface SchemaProperty {
  type?: string;
  description?: string;
  default?: unknown;
  enum?: unknown[];
}

/** The subset of JSON Schema the UI renders. */
export interface InputSchema {
  properties?: Record<string, SchemaProperty>;
  required?: string[];
}

export interface ToolInfo {
  name: string;
  description: string;
  /** Only reads from ntfy. */
  readOnly: boolean;
  /** Removes something (a notification) that cannot be brought back. */
  destructive: boolean;
  inputSchema: InputSchema;
}

export interface ToolsResponse {
  tools: ToolInfo[];
}

/** Trades a username and password for an access token, created on the ntfy server. */
export interface ExchangeRequest {
  server: string;
  username: string;
  password: string;
}

export interface ExchangeResponse {
  token: string;
}

export interface ErrorResponse {
  error: string;
}

/** What the OAuth consent screen shows for an authorization request. */
export interface AuthorizeContextResponse {
  /** Host the user will be sent back to; shown so they can see who is asking. */
  redirectHost: string;
  /** The server's default ntfy server, to prefill the server field. */
  defaultServer: string;
}

/** The answer to an accepted consent form: where to send the user, carrying the authorization code. */
export interface AuthorizeSubmitResponse {
  redirectUrl: string;
}
