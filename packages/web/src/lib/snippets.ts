import {
  agentPrompt as sharedAgentPrompt,
  claudeCodeCommand,
  codexCommand,
  type ConfigExample,
  jsonConfig,
  opencodeConfig,
  type SnippetConfig,
} from '@mcp-commons/web/lib/snippets.ts';
import { SERVER_HEADER } from '@ntfy-mcp/shared';

import { llmsTxtUrl, mcpEndpoint } from './constants';

/** What the setup page tells an agent to do, and the headers that carry the ntfy token and server. */
export const snippetConfig: SnippetConfig = {
  name: 'ntfy',
  authHeader: 'Authorization',
  apiHeader: SERVER_HEADER,
  credentialEnvVar: 'NTFY_MCP_TOKEN',
  purpose: 'ntfy MCP server so you can send me push notifications and read my ntfy topics',
  checkTool: 'get_account',
  credentialWord: 'token',
  apiWord: 'ntfy server',
  signInCredential: 'token',
};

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
  if (!topic) return sharedAgentPrompt(snippetConfig, { apiUrl: server, path });
  return [
    `Set up the ${snippetConfig.purpose}.`,
    '',
    `1. Read the setup guide at ${llmsTxtUrl()} and follow it.`,
    `2. Add the MCP server ${mcpEndpoint(path)} to your MCP settings as "${snippetConfig.name}" (remote, Streamable HTTP).`,
    '3. It is bound to one topic and needs no sign-in or headers.',
    '4. Check the connection with get_server_info, then send me a short test notification and tell me what you can do now.',
    '',
    'Never write my token into a file that is committed to git.',
  ].join('\n');
}

/** Examples for a topic endpoint: just the URL, nothing secret but the topic in it. */
export function topicExamples(path: string): ConfigExample[] {
  const details = { path };
  return [
    { title: 'Generic MCP config (JSON)', code: jsonConfig(snippetConfig, details) },
    { title: 'Claude Code: command', code: claudeCodeCommand(snippetConfig, details) },
    { title: 'OpenCode: file (opencode.json)', code: opencodeConfig(snippetConfig, details) },
    { title: 'Codex: command', code: codexCommand(snippetConfig, details) },
  ];
}
