import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  agentPrompt,
  claudeCodeCommand,
  codexCommand,
  codexConfig,
  connectionHeaders,
  headerExamples,
  jsonConfig,
  oauthExamples,
  opencodeConfig,
  topicExamples,
} from './snippets';

beforeEach(() => vi.stubGlobal('location', { origin: 'https://mcp.example' }));

describe('connectionHeaders', () => {
  it('sends only Authorization for the default server', () => {
    expect(connectionHeaders({ token: 't' })).toEqual({ Authorization: 'Bearer t' });
  });

  it('adds the server header for a custom server', () => {
    expect(connectionHeaders({ token: 't', server: 'https://ntfy.example.com' })).toEqual({
      Authorization: 'Bearer t',
      'X-Ntfy-URL': 'https://ntfy.example.com',
    });
  });

  it('sends nothing without a token', () => {
    expect(connectionHeaders({})).toEqual({});
  });
});

describe('snippets', () => {
  it('renders a generic JSON config', () => {
    const cfg = JSON.parse(jsonConfig({ token: 't', server: 'https://n.example' })) as {
      mcpServers: Record<string, unknown>;
    };
    expect(cfg.mcpServers.ntfy).toEqual({
      type: 'http',
      url: 'https://mcp.example/mcp',
      headers: { Authorization: 'Bearer t', 'X-Ntfy-URL': 'https://n.example' },
    });
  });

  it('renders a Claude Code command with one --header per header', () => {
    const cmd = claudeCodeCommand({ token: 't', server: 'https://n.example' });
    expect(cmd).toContain('claude mcp add --transport http ntfy https://mcp.example/mcp');
    expect(cmd.match(/--header/g)).toHaveLength(2);
  });

  it('renders OpenCode and Codex configs with the headers', () => {
    const details = { token: 't', server: 'https://n.example' };
    expect(JSON.parse(opencodeConfig(details))).toMatchObject({
      mcp: {
        ntfy: {
          type: 'remote',
          url: 'https://mcp.example/mcp',
          headers: { Authorization: 'Bearer t', 'X-Ntfy-URL': 'https://n.example' },
        },
      },
    });
    expect(codexConfig(details)).toBe(
      '[mcp_servers.ntfy]\nurl = "https://mcp.example/mcp"\n' +
        'http_headers = { "Authorization" = "Bearer t", "X-Ntfy-URL" = "https://n.example" }',
    );
  });

  it('lists the same agents for headers and OAuth, and OAuth examples carry no credentials', () => {
    const titles = (list: { title: string }[]) => list.map((e) => e.title);
    expect(titles(oauthExamples())).toEqual(titles(headerExamples({ token: 't' })));
    expect(oauthExamples().every((e) => !/Bearer|token-env|headers/i.test(e.code))).toBe(true);
  });

  it('reads the Codex token from an environment variable', () => {
    const cmd = codexCommand({ token: 't' });
    expect(cmd).toContain('export NTFY_MCP_TOKEN=t');
    expect(cmd).toContain(
      'codex mcp add ntfy --url https://mcp.example/mcp --bearer-token-env-var NTFY_MCP_TOKEN',
    );
  });

  it('warns that commands cannot set a custom server, only when one is chosen', () => {
    const note = (server?: string) =>
      headerExamples({ token: 't', server }).find((e) => e.title === 'Codex: command')?.note;
    expect(note()).toBeUndefined();
    expect(note('https://n.example')).toMatch(/custom server/);
  });

  it('points topic examples at the topic endpoint, with no headers at all', () => {
    const examples = topicExamples('/mcp/alerts');
    for (const example of examples) {
      expect(example.code).toContain('https://mcp.example/mcp/alerts');
      expect(example.code).not.toMatch(/header|Bearer|token/i);
    }
    expect(codexConfig({ path: '/mcp/alerts' })).toBe(
      '[mcp_servers.ntfy]\nurl = "https://mcp.example/mcp/alerts"',
    );
  });
});

describe('agentPrompt', () => {
  it('points the agent at llms.txt and at the endpoint', () => {
    const prompt = agentPrompt();
    expect(prompt).toContain('https://mcp.example/llms.txt');
    expect(prompt).toContain('https://mcp.example/mcp ');
    expect(prompt).not.toMatch(/X-Ntfy-URL/);
    expect(prompt).toContain('get_account');
  });

  it('names the server only when it differs from the default', () => {
    expect(agentPrompt({ server: 'https://n.example' })).toContain('My ntfy server is https://n.example');
    expect(agentPrompt({ server: 'https://n.example' })).toContain('X-Ntfy-URL');
  });

  it('keeps the token out of the chat: it goes through a temporary file', () => {
    const prompt = agentPrompt();
    expect(prompt).toMatch(/temporary file/);
    expect(prompt).toMatch(/do not ask me to paste the token into the chat/);
    expect(prompt).toMatch(/\$\(cat PATH\)/);
  });

  it('needs no sign-in for a topic endpoint', () => {
    const prompt = agentPrompt({ path: '/mcp/alerts' });
    expect(prompt).toContain('https://mcp.example/mcp/alerts');
    expect(prompt).toContain('needs no sign-in');
    expect(prompt).not.toMatch(/temporary file/);
    expect(prompt).toContain('get_server_info');
  });

  it('treats /mcp as the account endpoint', () => {
    expect(agentPrompt({ path: '/mcp' })).toMatch(/temporary file/);
  });
});
