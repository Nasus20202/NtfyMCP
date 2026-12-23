import { randomBytes } from 'node:crypto';

import { type RunningWorker, startWorker } from '@mcp-commons/e2e';
import { afterAll, beforeAll, beforeEach, inject } from 'vitest';

import { SCENARIO_SERVER } from '../ntfy/docker.ts';
import { ContainerNetwork } from '../ntfy/forward.ts';

/** The accounts `docker-compose.yaml` provisions. Both have the same password. */
export const USERS = {
  alice: { token: 'tk_dijdp3gkvco6udavh0ie8yu6z7e7o', password: 'alice-pass' },
  bob: { token: 'tk_oekv4fzegjwneyx9j82nd44m324ps', password: 'alice-pass' },
} as const;

export interface Scenario {
  worker: RunningWorker;
  network: ContainerNetwork;
  /** A fresh topic name with this prefix, so files sharing the container never see each other's messages. */
  topic(prefix: 'alice' | 'bob' | 'public'): string;
}

/** Starts the real Worker in front of the shared ntfy container for the enclosing `describe`. */
export function useScenario(env: Record<string, string> = {}): Scenario {
  const network = new ContainerNetwork(SCENARIO_SERVER, inject('ntfyPort'));
  const scenario = {
    network,
    topic: (prefix) => `${prefix}-${randomBytes(5).toString('hex')}`,
  } as Scenario;

  beforeAll(async () => {
    scenario.worker = await startWorker({
      bundleDir: inject('bundleDir'),
      name: 'ntfy-mcp',
      network,
      env: { NTFY_URL: SCENARIO_SERVER, ...env },
    });
  });
  afterAll(async () => {
    await scenario.worker.stop();
  });
  beforeEach(() => {
    network.reset();
  });
  return scenario;
}
