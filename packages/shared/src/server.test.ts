import { describe, expect, it } from 'vitest';

import { accountUrl, needsServerHeader, normalizeServer, serverLabel } from './server.ts';

describe('server helpers', () => {
  it('normalizes trailing slashes and whitespace', () => {
    expect(normalizeServer(' https://ntfy.example.com// ')).toBe('https://ntfy.example.com');
  });

  it('builds the account page URL', () => {
    expect(accountUrl('https://ntfy.sh/')).toBe('https://ntfy.sh/account');
  });

  it('labels a server by hostname, tolerating partial input', () => {
    expect(serverLabel('https://ntfy.example.com/x')).toBe('ntfy.example.com');
    expect(serverLabel('htt')).toBe('htt');
  });

  it.each([
    ['https://ntfy.sh', 'https://ntfy.sh/', false],
    ['https://ntfy.example.com', 'https://ntfy.sh', true],
    ['', 'https://ntfy.sh', false],
  ])('needsServerHeader(%j, %j) = %s', (server, def, want) => {
    expect(needsServerHeader(server, def)).toBe(want);
  });
});
