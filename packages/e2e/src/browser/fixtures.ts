import { browserFixtures } from '@mcp-commons/e2e';

import { mockServers } from '../mock/ntfy.ts';

export const test = browserFixtures({
  name: 'ntfy-mcp',
  network: () => mockServers().network,
  env: { ALLOWED_NTFY_HOSTS: '*' },
});

export { expect } from '@mcp-commons/e2e';
