/** Header that selects the ntfy server per request. */
export const SERVER_HEADER = 'X-Ntfy-URL';

/** Alternative to `Authorization: Bearer <token>` for clients that cannot set that header. */
export const TOKEN_HEADER = 'X-Ntfy-Token';

/** The label of access tokens created by the username and password exchange, as shown in the ntfy web app. */
export const TOKEN_LABEL = 'ntfy MCP';

/** The MCP endpoint; `/mcp/<topic>` and `/mcp/<host>/<topic>` serve one topic without an account. */
export const MCP_PATH = '/mcp';
