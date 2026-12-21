import { describe, expect, it } from 'vitest';

import { ServerNotAllowedError, ServerPolicy } from './server-policy.ts';
import { testConfig } from './test-utils.ts';

const policy = (overrides = {}) => new ServerPolicy(testConfig(overrides));

describe('ServerPolicy.validate', () => {
  it('normalises the default host to its origin', () => {
    expect(policy().validate('https://ntfy.example.com/')).toBe('https://ntfy.example.com');
  });

  it('matches hosts case-insensitively', () => {
    expect(policy().validate('https://NTFY.example.com')).toBe('https://ntfy.example.com');
  });

  it('refuses other hosts by default', () => {
    expect(() => policy().validate('https://other.example.org')).toThrow(ServerNotAllowedError);
  });

  it('honours an explicit allow-list, which replaces the default host', () => {
    const p = policy({ allowedHosts: ['a.example.org', 'b.example.org'] });
    expect(p.validate('https://b.example.org:8443')).toBe('https://b.example.org:8443');
    expect(() => p.validate('https://ntfy.example.com')).toThrow(ServerNotAllowedError);
  });

  it('allows any public https host with the wildcard', () => {
    expect(policy({ allowedHosts: ['*'] }).validate('https://anything.example.org')).toBe(
      'https://anything.example.org',
    );
  });

  it.each([
    ['http', 'http://anything.example.org', 'https'],
    ['IPv4 literal', 'https://10.0.0.1', 'public hostname'],
    ['IPv6 literal', 'https://[::1]', 'public hostname'],
    ['localhost', 'https://localhost', 'public hostname'],
    ['.local suffix', 'https://printer.local', 'public hostname'],
    ['single-label host', 'https://intranet', 'public hostname'],
    ['credentials', 'https://u:p@a.example.org', 'credentials'],
    ['query', 'https://a.example.org/?x=1', 'query'],
    ['fragment', 'https://a.example.org/#x', 'fragment'],
    ['a path, such as a topic URL', 'https://a.example.org/mytopic', 'just the address'],
    ['garbage', '::', 'Invalid'],
  ])('refuses %s even with the wildcard', (_name, url, reason) => {
    expect(() => policy({ allowedHosts: ['*'] }).validate(url)).toThrow(reason);
  });

  it('allows local http in insecure mode (tests and development)', () => {
    const p = policy({ ntfyUrl: 'http://127.0.0.1:8080', allowInsecureServers: true });
    expect(p.validate('http://127.0.0.1:8080/')).toBe('http://127.0.0.1:8080');
  });
});

describe('ServerPolicy.resolve', () => {
  it('falls back to the normalised default', () => {
    expect(policy({ ntfyUrl: 'https://ntfy.example.com/' }).resolve(null)).toBe('https://ntfy.example.com');
    expect(policy().resolve('  ')).toBe('https://ntfy.example.com');
  });

  it('validates a requested server', () => {
    expect(policy().resolve('https://ntfy.example.com')).toBe('https://ntfy.example.com');
    expect(() => policy().resolve('https://evil.example.org')).toThrow(ServerNotAllowedError);
  });
});
