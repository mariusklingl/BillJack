import { describe, expect, it } from 'vitest';
import current from './index.ts?raw';
import { renderUiIndex } from './lib/ui-index.ts';

const indexFiles = import.meta.glob('./{primitives,patterns,layouts}/*/index.ts');

describe('ui/index.ts', () => {
  it('is up to date: run `pnpm --filter @billjack/web ui:index` after adding a building block', () => {
    const folders = Object.keys(indexFiles).map((path) =>
      path.replace(/^\.\//, '').replace(/\/index\.ts$/, ''),
    );
    expect(folders.length).toBeGreaterThan(0);
    expect(current).toBe(renderUiIndex(folders));
  });
});
