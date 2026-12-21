import { describe, expect, it } from 'vitest';

import { NTFY_SH, PUBLIC_SERVERS, publicServerHosts } from './public-servers.ts';
import { isTopic } from './topic.ts';

describe('public servers', () => {
  it('are bare hosts, which make topic endpoints', () => {
    for (const { host } of [NTFY_SH, ...PUBLIC_SERVERS]) {
      expect(new URL(`https://${host}`).host).toBe(host);
      expect(isTopic(host)).toBe(false);
    }
  });

  it('are listed for messages', () => {
    expect(publicServerHosts()).toBe('ntfy.tedomum.fr, ntfy.envs.net');
    expect(publicServerHosts(1)).toBe('ntfy.tedomum.fr');
  });
});
