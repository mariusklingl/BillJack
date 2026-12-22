// Turns the manifests of the modules into what the shell shows – for one role. Entries without
// permission are left out (the UI hides, the server decides).
import { roleAllows, type WorkspaceRole } from '@billjack/contracts';
import {
  NAV_SECTIONS,
  type ModuleCommand,
  type ModuleNavItem,
  type ModuleRoute,
  type Permission,
  type WebModule,
} from '../modules/kernel/public.ts';

export type Registry = {
  readonly routes: readonly ModuleRoute[];
  readonly navigation: readonly ModuleNavItem[];
  readonly commands: readonly ModuleCommand[];
};

function allowed(role: WorkspaceRole | null, permission: Permission | undefined): boolean {
  if (permission === undefined) return true;
  return role !== null && roleAllows(role, permission);
}

/** Every route of every module (the page itself checks the permission again). */
export function allRoutes(modules: readonly WebModule[]): readonly ModuleRoute[] {
  return modules.flatMap((module) => module.routes ?? []);
}

export function buildRegistry(modules: readonly WebModule[], role: WorkspaceRole | null): Registry {
  const navigation = modules
    .flatMap((module) => module.navigation ?? [])
    .filter((item) => allowed(role, item.permission))
    .map((item) => ({
      ...item,
      ...(item.children
        ? { children: item.children.filter((child) => allowed(role, child.permission)) }
        : {}),
    }))
    // Group by group (in the order of NAV_SECTIONS), then the module's sort key, then the name.
    .sort(
      (a, b) =>
        NAV_SECTIONS.indexOf(a.section) - NAV_SECTIONS.indexOf(b.section) ||
        a.order - b.order ||
        a.label.localeCompare(b.label, 'de'),
    );
  return {
    routes: allRoutes(modules).filter((route) => allowed(role, route.permission)),
    navigation,
    commands: modules
      .flatMap((module) => module.commands ?? [])
      .filter((command) => allowed(role, command.permission)),
  };
}

export { allowed as isAllowed };
