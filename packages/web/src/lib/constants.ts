/** Characters shown instead of the token while it is hidden. */
export const MASK = '•'.repeat(24);

export const TOKEN_PLACEHOLDER = '<your token>';

/** URL of an MCP endpoint of this deployment: `/mcp`, or a topic endpoint's path. */
export const mcpEndpoint = (path = '/mcp'): string => `${location.origin}${path}`;

/** The setup guide written for AI agents, served by this deployment. */
export const llmsTxtUrl = (): string => `${location.origin}/llms.txt`;

/** Where the source lives, linked from the page footer. */
export const REPO_URL = 'https://github.com/Nasus20202/NtfyMCP';
