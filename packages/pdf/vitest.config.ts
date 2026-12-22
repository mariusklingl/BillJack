import { defineConfig } from 'vitest/config';

// The first sheet of a test file loads the fonts and the renderer. On a small CI runner that
// alone takes longer than Vitest's default of five seconds per test.
export default defineConfig({
  test: { testTimeout: 30_000 },
});
