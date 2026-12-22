import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    // Every integration test file starts its own PostgreSQL container and migrates it. Give
    // that room, and keep the number of containers started at once small: with one worker per
    // core the machine is so busy that tests run into their time limit.
    hookTimeout: 120_000,
    testTimeout: 30_000,
    maxWorkers: 4,
  },
});
