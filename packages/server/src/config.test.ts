import { describe, expect, it } from 'vitest';

import { DEFAULT_NTFY_URL, loadConfig } from './config.ts';

describe('loadConfig', () => {
  it('applies defaults', () => {
    expect(loadConfig({})).toEqual({
      ntfyUrl: DEFAULT_NTFY_URL,
      allowedHosts: ['*'],
      allowInsecureServers: false,
      logLevel: 'info',
    });
  });

  it('parses and normalises values', () => {
    const config = loadConfig({
      NTFY_URL: 'https://ntfy.example.com',
      ALLOWED_NTFY_HOSTS: ' A.example.com, ,b.example.com ',
      LOG_LEVEL: 'debug',
      OAUTH_SECRET: 'x'.repeat(32),
    });
    expect(config.ntfyUrl).toBe('https://ntfy.example.com');
    expect(config.allowedHosts).toEqual(['a.example.com', 'b.example.com']);
    expect(config.logLevel).toBe('debug');
    expect(config.oauthSecret).toBe('x'.repeat(32));
  });

  it('treats an empty ALLOWED_NTFY_HOSTS as "default server only"', () => {
    expect(loadConfig({ ALLOWED_NTFY_HOSTS: '' }).allowedHosts).toEqual([]);
  });

  it('rejects invalid values with a readable error', () => {
    expect(() => loadConfig({ LOG_LEVEL: 'loud' })).toThrow(/Invalid configuration/);
    expect(() => loadConfig({ NTFY_URL: 'not a url' })).toThrow(/Invalid configuration/);
    expect(() => loadConfig({ OAUTH_SECRET: 'short' })).toThrow(/Invalid configuration/);
  });
});
