// The web manifest of a module: what it adds to the shell. A module has a `module.ts` next to
// its code that exports `defineModule({...})` as a named constant; `src/app/module-list.ts` lists it. The
// shell builds routes, navigation and palette commands from it – and hides what the role does
// not allow. Hiding is convenience only: the API decides (docs/security.md).
import type { Permission } from '@billjack/contracts';
import type { ComponentType } from 'react';
import type { IconComponent } from '../../ui/index.ts';

export type { Permission };

/** A page of the module. `path` is absolute (`/invoices/new`), without trailing slash. */
export type ModuleRoute = {
  readonly path: string;
  readonly component: ComponentType;
  /** Document title ("Rechnungen"); the shell appends the product name. */
  readonly title: string;
  /** Without it every signed-in member may open the page. */
  readonly permission?: Permission;
};

/**
 * The groups of the navigation, in the order the sidebar shows them. `overview` has no heading
 * (start page and work list); a module places its entry in the group its page belongs to.
 */
export const NAV_SECTIONS = [
  'overview',
  'sales',
  'documents',
  'taxes',
  'masterData',
  'manage',
] as const;
export type NavSection = (typeof NAV_SECTIONS)[number];

export type ModuleNavItem = {
  readonly id: string;
  readonly label: string;
  readonly icon: IconComponent;
  readonly href: string;
  /** Path prefix that marks the entry as current when it is not `href`. */
  readonly match?: string;
  /** Sort key inside the section (ascending). */
  readonly order: number;
  readonly section: NavSection;
  readonly permission?: Permission;
  readonly children?: readonly Omit<ModuleNavItem, 'children' | 'section' | 'icon'>[];
};

export type CommandContext = {
  /** Go to an own path. */
  readonly navigate: (href: string) => void;
};

export type ModuleCommand = {
  readonly id: string;
  readonly title: string;
  readonly group: 'actions' | 'goTo';
  readonly icon: IconComponent;
  /** Display only, e.g. `"N"`; the module registers the key itself. */
  readonly shortcut?: string | readonly string[];
  /** Extra search words. */
  readonly keywords?: readonly string[];
  readonly permission?: Permission;
  readonly run: (context: CommandContext) => void;
};

export type WebModule = {
  readonly id: string;
  readonly routes?: readonly ModuleRoute[];
  readonly navigation?: readonly ModuleNavItem[];
  readonly commands?: readonly ModuleCommand[];
};

/** Identity helper: checks the shape and keeps the literal types. */
export function defineModule<const M extends WebModule>(manifest: M): M {
  return manifest;
}
