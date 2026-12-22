import { defineConfig } from 'vitest/config';

// Some rules are checked against hundreds of generated cases. On a small CI runner such a test
// takes longer than Vitest's default of five seconds.
export default defineConfig({
  test: { testTimeout: 30_000 },
});
