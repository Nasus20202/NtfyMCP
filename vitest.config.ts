import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: ['packages/*'],
    // For the unit tests (`pnpm test:coverage`): the e2e suites run the bundled Worker in workerd, out of reach of
    // the coverage tool. Globs are relative to each package.
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: [
        '**/*.test.ts',
        '**/test-utils.ts',
        '**/app-test-utils.ts',
        // Entry points and browser state: the Worker's fetch handler, the page's mount, router and session.
        'src/worker.ts',
        'src/main.ts',
        '**/*.svelte.ts',
        '**/*.d.ts',
        // Types only.
        '**/types.ts',
        '**/types/*.ts',
        'src/api.ts',
      ],
      reporter: ['text', 'html'],
      thresholds: { statements: 100, branches: 100, functions: 100, lines: 100 },
    },
  },
});
