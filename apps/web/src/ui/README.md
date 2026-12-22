# `apps/web/src/ui` – the component library

Feature modules build screens only from here: `import { Button, FormField } from '…/ui'`.

```
tokens.css      generated theme (generated, do not edit)
base.css        global base styles
states.css      static hover/focus for the gallery (variants extended, no helper classes)
motion.css      keyframes and animate-* utilities
utilities.css   a few layout utilities written with tokens only
lib/            cn(), field frame, list surface, search folding, …
i18n/de.ts      German texts that several blocks share (close, themes, …)
primitives/<Name>/   Name.tsx · Name.test.tsx · Name.gallery.tsx · Name.messages.ts · index.ts
gallery/        gallery shell (route /dev/ui, dev only)
index.ts        GENERATED – run `pnpm --filter @billjack/web ui:index`
```

## Rules (enforced by lint)

Theme classes only: no hex/rgb, no arbitrary values, spacing from the scale, no `!important`,
no `dark:`, no `style` except `--custom` properties. A missing value is `// THEME-GAP: …`.
Feature modules use no native `<button>`/`<input>`.

## Texts

The texts of one block live next to it in `<Name>.messages.ts` (spelled like the block:
`SuggestionCard.messages.ts`), written with `defineMessages`/`createTranslator` and read only by that
block. `i18n/de.ts` holds only texts that several blocks share. No German text in the JSX of a block.

## Links

The library does not know the router. A block that links (`PageHeaderCrumbs`, `Button`) takes the
link per `asChild`: the app passes its router `Link`, the block adds the look and the label.

## Add a block

1. Read the design of the block (its specification and preview).
2. Build `Name.tsx` (texts in `Name.messages.ts`) with `cva`; one element takes `className` (placement), native props, `ref`.
3. Write `Name.test.tsx`: role and name, keyboard only, disabled/loading, ref/className passthrough.
4. Write `Name.gallery.tsx` (`defineGallery`), show every variant and state (`forced('hover')`).
5. `pnpm --filter @billjack/web ui:index`, then `pnpm lint typecheck test`.
6. Compare with the design, renew baselines:
   `pnpm --filter @billjack/e2e test:visual:update` (needs `pnpm --filter @billjack/web dev` or
   reuses a running dev server). Check the new images before committing them.

Baselines are per platform (`*-darwin.png`, `*-linux.png`); renew them on the platform that fails.
