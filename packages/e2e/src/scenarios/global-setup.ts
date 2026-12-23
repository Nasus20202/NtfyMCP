import type { TestProject } from 'vitest/node';

import { bundleWorker } from '@mcp-commons/e2e';
import { removeLeftovers, startNtfy } from '../ntfy/docker.ts';

declare module 'vitest' {
  export interface ProvidedContext {
    /** Directory with the bundled Worker (`worker.js`). */
    bundleDir: string;
    /** Loopback port of the ntfy container every scenario file shares. */
    ntfyPort: number;
  }
}

export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  await removeLeftovers();
  project.provide('bundleDir', bundleWorker());
  const ntfy = await startNtfy();
  project.provide('ntfyPort', ntfy.port);
  return () => ntfy.stop();
}
