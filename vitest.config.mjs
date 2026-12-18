import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // The build also compiles the test files into lib/. Only the sources in src/ should run.
    include: ['src/**/*.test.ts'],
    setupFiles: ['src/test-support/setup.ts'],
    mockReset: true,
    unstubEnvs: true,
  },
});
