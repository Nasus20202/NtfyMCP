import { afterAll, beforeAll, beforeEach, inject } from 'vitest';

import { type RunningWorker, startWorker } from '@mcp-commons/e2e';

import { SERVER_URL } from './mock/data.ts';
import { type MockNetwork, type MockNtfy, mockServers } from './mock/ntfy.ts';

export interface World {
  worker: RunningWorker;
  network: MockNetwork;
  /** The Worker's default ntfy server. */
  ntfy: MockNtfy;
  /** A second, self-hosted server, which callers may select when the Worker allows it. */
  other: MockNtfy;
}

/**
 * Starts the real Worker with mock ntfy servers behind it for the tests of the enclosing `describe`, and resets the
 * mocks between tests (and, with `clearLogs`, the Worker's captured log lines). The returned object is filled in
 * once the Worker is up.
 */
export function useWorld(env: Record<string, string> = {}, options: { clearLogs?: boolean } = {}): World {
  const world = mockServers() as World;

  beforeAll(async () => {
    world.worker = await startWorker({
      bundleDir: inject('bundleDir'),
      name: 'ntfy-mcp',
      network: world.network,
      defaults: { NTFY_URL: SERVER_URL, ALLOWED_NTFY_HOSTS: '' },
      env,
    });
  });
  afterAll(async () => {
    await world.worker.stop();
  });
  beforeEach(async () => {
    world.network.reset();
    if (options.clearLogs) await world.worker.clearLogs();
  });
  return world;
}
