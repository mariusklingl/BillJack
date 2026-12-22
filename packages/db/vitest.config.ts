import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts', 'fixtures/**/*.test.ts'],
    // Integration tests start a container; give them room.
    hookTimeout: 120_000,
    testTimeout: 30_000,
  },
});
