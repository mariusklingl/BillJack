# ADR 0004 – UI library: own building blocks on Radix, Tailwind theme and `cva`

- Status: accepted

## Context

The design system describes ~60 components with plain CSS classes (`bj-…`). The web
app uses Tailwind v4 and React. Feature modules must build screens from one library and must not
drift from the design (colours, spacing, states, keyboard behaviour), and the repository will be
public, so the rules have to be enforced by tooling, not by memory.

## Decision

1. **One library in `apps/web/src/ui`**, imported only through the generated `ui/index.ts`
   (`pnpm --filter @billjack/web ui:index`). One folder per block: component, `index.ts`,
   test, `*.gallery.tsx`.
2. **Tailwind classes on the generated theme only.** `tokens.css` (generated from the design tokens) replaces Tailwind's defaults, so no off-theme value can be
   expressed. A lint plugin (`billjack-ui` in `packages/config`) rejects raw colours, arbitrary
   values, off-scale spacing, `!important`, `dark:` and inline styles (custom properties excepted).
   A missing value is marked `// THEME-GAP:` and reported, never guessed. Dark mode is a
   `data-theme` attribute switching the token values; components know nothing about it.
3. **Radix (`radix-ui`) for behaviour, own markup for the look.** Where the design demands native
   inputs (Checkbox, Radio, Switch, Input) the input is native and a drawn mark follows via
   `peer-*` variants. `class-variance-authority` holds the variants, `cn()` is clsx plus
   `tailwind-merge` configured with the theme's names.
4. **Composition over prop bags.** A block with more than eight props is split (Button →
   Button/IconButton/ToggleButton/ButtonSplit; FormField → FormField/FormFieldGroup/FormSection;
   Dialog → Dialog/DialogContent/DialogFooter/DialogSection; Popover; Menu). Every block takes
   `className` (placement only), native attributes and `ref` (React 19 ref prop).
5. **States are real states** (`:hover`, `:focus-visible`, `aria-*`, `data-state`). The gallery
   shows them statically through `data-force` and `ui/states.css`, which extends the `hover`,
   `active`, `focus-visible` and `focus-within` variants; no `is-hover` classes exist.
6. **Gallery and checks.** Each block has a gallery page (`/dev/ui/<name>`, dev only, absent from
   the production bundle). A Playwright run (`pnpm --filter @billjack/e2e test:visual`) takes a
   screenshot and runs axe (WCAG 2.1 AA) for every page in light and dark. Reference images are
   per platform (`-darwin`, `-linux`).
7. **No foreign requests.** Source Sans 3 is bundled (`@fontsource-variable`, OFL).

## Consequences

- Feature modules cannot style by hand; a design change is a token change.
- Radix behaviour (focus traps, roving focus, typeahead) is inherited, not rebuilt.
- Visual baselines must be renewed on each platform that runs the comparison.
- The lint plugin and the generated theme must be kept in step with the design tokens;
  the generated file is never edited by hand.
