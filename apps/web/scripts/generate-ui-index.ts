// Writes apps/web/src/ui/index.ts from the building-block folders (ui/README.md).
// Usage: pnpm --filter @billjack/web ui:index
import { existsSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderUiIndex, UI_LEVELS } from '../src/ui/lib/ui-index.ts';

const uiRoot = join(import.meta.dirname, '..', 'src', 'ui');

const folders = UI_LEVELS.flatMap((level) => {
  const levelDir = join(uiRoot, level);
  if (!existsSync(levelDir)) return [];
  return readdirSync(levelDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(levelDir, entry.name, 'index.ts')))
    .map((entry) => `${level}/${entry.name}`);
});

writeFileSync(join(uiRoot, 'index.ts'), renderUiIndex(folders));
console.info(`ui/index.ts written: ${String(folders.length)} building blocks.`);
