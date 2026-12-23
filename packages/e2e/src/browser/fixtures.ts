import { browserFixtures } from '@mcp-commons/e2e';

import { SERVER_URL } from '../mock/data.ts';
import { mockServers } from '../mock/ntfy.ts';

export const test = browserFixtures({
  name: 'ntfy-mcp',
  network: () => mockServers().network,
  env: { NTFY_URL: SERVER_URL, ALLOWED_NTFY_HOSTS: '*' },
});

export { expect } from '@mcp-commons/e2e';
