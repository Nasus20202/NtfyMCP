import { SERVER_HEADER } from '@ntfy-mcp/shared';

import { llmsTxtUrl, mcpEndpoint } from './constants';

/** The name the server gets in agents' MCP settings. */
const NAME = 'ntfy';

export interface ConnectionDetails {
  /** Absent for a topic endpoint, which needs none. */
  token?: string | undefined;
  /** Set only when the server differs from the default. */
  server?: string | undefined;
  /** The endpoint's path: `/mcp`, or a topic endpoint's. */
  path?: string | undefined;
}

/** Headers an agent must send with every request. */
export function connectionHeaders({ token, server }: ConnectionDetails): Record<string, string> {
  return {
    ...(token !== undefined && { Authorization: `Bearer ${token}` }),
    ...(server && { [SERVER_HEADER]: server }),
  };
}

const withHeaders = (details: ConnectionDetails) => {
  const headers = connectionHeaders(details);
  return Object.keys(headers).length > 0 ? { headers } : {};
};

/** Generic remote-MCP config accepted by most agents and IDEs (shape varies slightly by client). */
export function jsonConfig(details: ConnectionDetails): string {
  return JSON.stringify(
    { mcpServers: { [NAME]: { type: 'http', url: mcpEndpoint(details.path), ...withHeaders(details) } } },
    null,
    2,
  );
}

/**
 * A prompt the user pastes into their agent, which then sets the server up by following llms.txt. It never holds
 * the token: the agent asks for it in a temporary file, or the user signs in through OAuth. A topic endpoint needs
 * neither.
 */
export function agentPrompt({
  server,
  path,
}: { server?: string | undefined; path?: string | undefined } = {}): string {
  const topic = path !== undefined && path !== '/mcp';
  const lines = [
    'Set up the ntfy MCP server so you can send me push notifications and read my ntfy topics.',
    '',
    `1. Read the setup guide at ${llmsTxtUrl()} and follow it.`,
    `2. Add the MCP server ${mcpEndpoint(path)} to your MCP settings as "${NAME}" (remote, Streamable HTTP).`,
  ];
  if (topic) {
    lines.push('3. It is bound to one topic and needs no sign-in or headers.');
  } else {
    lines.push(
      '3. Sign me in. If your client supports OAuth, use it: I will paste my token on the sign-in page. Otherwise do not ask me to paste the token into the chat. Ask me to save my ntfy access token in a temporary file outside any git repository, and to tell you the file path. Never open or print that file yourself: pass it to commands with shell substitution, such as "$(cat PATH)", in the "Authorization: Bearer <token>" header, and delete the file when you are done.',
    );
    if (server) {
      lines.push(
        `   My ntfy server is ${server}, not the default: send it as the ${SERVER_HEADER} header, or enter it on the sign-in page.`,
      );
    }
  }
  lines.push(
    `4. Check the connection with ${topic ? 'get_server_info' : 'get_account'}, then send me a short test notification and tell me what you can do now.`,
    '',
    'Never write my token into a file that is committed to git.',
  );
  return lines.join('\n');
}

/** Claude Code: add the server, with its headers if any. */
export function claudeCodeCommand(details: ConnectionDetails): string {
  const headers = Object.entries(connectionHeaders(details)).map(([k, v]) => `  --header "${k}: ${v}"`);
  return [`claude mcp add --transport http ${NAME} ${mcpEndpoint(details.path)}`, ...headers].join(' \\\n');
}

/** A copyable config for one agent. */
export interface ConfigExample {
  title: string;
  code: string;
  /** Extra step after saving the config, e.g. how to sign in. */
  note?: string | undefined;
}

const tomlString = (value: string) => JSON.stringify(value);

const OPENCODE_SCHEMA = 'https://opencode.ai/config.json';

/** Name of the environment variable the Codex command reads the token from. */
const TOKEN_ENV_VAR = 'NTFY_MCP_TOKEN';

/** Codex's config.toml; static headers go in an inline table. */
export function codexConfig(details: ConnectionDetails): string {
  const headers = Object.entries(connectionHeaders(details))
    .map(([k, v]) => `${tomlString(k)} = ${tomlString(v)}`)
    .join(', ');
  const lines = [`[mcp_servers.${NAME}]`, `url = ${tomlString(mcpEndpoint(details.path))}`];
  if (headers) lines.push(`http_headers = { ${headers} }`);
  return lines.join('\n');
}

/** Codex command; with a token, it reads it from an environment variable (it cannot set other headers). */
export function codexCommand(details: ConnectionDetails): string {
  const add = `codex mcp add ${NAME} --url ${mcpEndpoint(details.path)}`;
  if (details.token === undefined) return add;
  return `export ${TOKEN_ENV_VAR}=${details.token}\n${add} --bearer-token-env-var ${TOKEN_ENV_VAR}`;
}

/** OpenCode's opencode.json: a remote server, with static headers if any. */
export function opencodeConfig(details: ConnectionDetails): string {
  return JSON.stringify(
    {
      $schema: OPENCODE_SCHEMA,
      mcp: {
        [NAME]: { type: 'remote', url: mcpEndpoint(details.path), enabled: true, ...withHeaders(details) },
      },
    },
    null,
    2,
  );
}

const CUSTOM_SERVER_NOTE =
  'This command cannot set the ntfy server header; use the file for a custom server.';

/** Examples for sending the token as a header: generic, then a file and a command per agent. */
export function headerExamples(details: ConnectionDetails): ConfigExample[] {
  return [
    { title: 'Generic MCP config (JSON)', code: jsonConfig(details) },
    { title: 'Claude Code: file (.mcp.json)', code: jsonConfig(details) },
    { title: 'Claude Code: command', code: claudeCodeCommand(details) },
    { title: 'OpenCode: file (opencode.json)', code: opencodeConfig(details) },
    {
      title: 'OpenCode: command',
      code: 'opencode mcp add',
      note: 'Interactive, and it cannot set headers: choose “Remote”, enter the URL, then add the headers in the file above.',
    },
    { title: 'Codex: file (~/.codex/config.toml)', code: codexConfig(details) },
    {
      title: 'Codex: command',
      code: codexCommand(details),
      note: details.server ? CUSTOM_SERVER_NOTE : undefined,
    },
  ];
}

/** Examples for a topic endpoint: just the URL, nothing secret but the topic in it. */
export function topicExamples(path: string): ConfigExample[] {
  const details = { path };
  return [
    { title: 'Generic MCP config (JSON)', code: jsonConfig(details) },
    { title: 'Claude Code: command', code: claudeCodeCommand(details) },
    { title: 'OpenCode: file (opencode.json)', code: opencodeConfig(details) },
    { title: 'Codex: command', code: codexCommand(details) },
  ];
}

/** Examples for OAuth sign-in: no credentials, the client runs the flow itself. */
export function oauthExamples(): ConfigExample[] {
  const url = mcpEndpoint();
  return [
    { title: 'Generic MCP config (JSON)', code: jsonConfig({}) },
    { title: 'Claude Code: file (.mcp.json)', code: jsonConfig({}) },
    {
      title: 'Claude Code: command',
      code: claudeCodeCommand({}),
      note: 'Then run /mcp in Claude Code and choose “Authenticate”.',
    },
    {
      title: 'OpenCode: file (opencode.json)',
      code: JSON.stringify({ $schema: OPENCODE_SCHEMA, mcp: { [NAME]: { type: 'remote', url } } }, null, 2),
    },
    { title: 'OpenCode: command', code: `opencode mcp auth ${NAME}`, note: 'Run it after saving the file.' },
    { title: 'Codex: file (~/.codex/config.toml)', code: codexConfig({}) },
    {
      title: 'Codex: command',
      code: codexCommand({}),
      note: `Codex detects OAuth and opens the sign-in. Later, run codex mcp login ${NAME} to sign in again.`,
    },
  ];
}
