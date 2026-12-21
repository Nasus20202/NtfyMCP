import { defineConfig } from 'vitest/config';

// Scenarios against a real ntfy server in Docker; Docker must be running, so this is not part of `pnpm test`.
export default defineConfig({
  test: {
    name: 'e2e-scenarios',
    include: ['src/scenarios/**/*.scenario.test.ts'],
    globalSetup: ['src/scenarios/global-setup.ts'],
    testTimeout: 30_000,
    // Pulling the image the first time takes a while.
    hookTimeout: 300_000,
  },
});
