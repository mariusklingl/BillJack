// Module registry (docs/architecture.md §4): modules contribute routes, event handlers and jobs
// through their manifest; `app.ts` and `worker.ts` know nothing else about them.
//
// "Default: forbidden" (docs/security.md §4) is enforced while the app is built: every
// route must start with exactly one `access()` declaration, otherwise building throws and the
// process does not start – an undeclared route can never be reached.
import type { Hono } from 'hono';
import type { MergePath, MergeSchemaPath, RouterRoute, Schema } from 'hono/types';
import type {
  AppEnv,
  EventHandler,
  JobDefinition,
  ExportSource,
  ModuleManifest,
  RouteAccess,
  SecretHolder,
  WorkItemSource,
} from '../contract.ts';
import { accessDeclarations } from '../http/access.ts';
import { inputDeclarations, type InputDeclaration } from '../http/validate.ts';
import { kernelMiddleware, type API_BASE_PATH } from '../http/pipeline.ts';

type ApiBasePath = typeof API_BASE_PATH;

/** URL segments the kernel keeps for itself (session, sign-in, administration – 0.2b). */
const RESERVED_NAMES = new Set([
  'health',
  'session',
  'setup',
  'auth',
  'instance',
  'invitations',
  'workspace',
  'audit',
  'files',
  'jobs',
]);
const MODULE_NAME = /^[a-z][a-z0-9-]{0,39}$/;

/** A manifest that keeps the literal name and the route types for the typed client. */
export interface DefinedModule<
  Name extends string = string,
  Routes extends Hono<AppEnv, Schema, string> = Hono<AppEnv, Schema, string>,
> extends ModuleManifest {
  readonly name: Name;
  readonly routes?: Routes;
}

/** Declares a module. Use it in `<module>/module.ts` and list the result in `modules/index.ts`. */
export function defineModule<
  const Name extends string,
  Routes extends Hono<AppEnv, Schema, string> = Hono<AppEnv, Schema, string>,
>(manifest: DefinedModule<Name, Routes>): DefinedModule<Name, Routes> {
  if (!MODULE_NAME.test(manifest.name)) {
    throw new Error(`Invalid module name "${manifest.name}": lower case, digits and "-"`);
  }
  if (RESERVED_NAMES.has(manifest.name)) {
    throw new Error(`Module name "${manifest.name}" is reserved for the kernel`);
  }
  return Object.freeze({ ...manifest });
}

/**
 * Declares a source of worklist entries (PLT-05); list it in `workItems` of the module manifest.
 * `permission` defaults to `read`, `label` to the key.
 */
export function defineWorkItems(
  source: Pick<WorkItemSource, 'key' | 'load'> &
    Partial<Pick<WorkItemSource, 'label' | 'permission'>>,
): WorkItemSource {
  if (!/^[a-z][a-z0-9-]*\.[a-z][a-z0-9_]*$/.test(source.key)) {
    throw new Error(`Invalid work item source "${source.key}": <module>.<purpose>`);
  }
  return Object.freeze({
    key: source.key,
    label: source.label ?? source.key,
    permission: source.permission ?? 'read',
    load: source.load,
  });
}

/** The worklist sources of all modules; a key used twice fails the start-up. */
export function workItemSources(modules: readonly ModuleManifest[]): WorkItemSource[] {
  const sources = modules.flatMap((module) => [...(module.workItems ?? [])]);
  const keys = new Set<string>();
  for (const source of sources) {
    if (keys.has(source.key))
      throw new Error(`Work item source "${source.key}" is registered twice`);
    keys.add(source.key);
  }
  return sources;
}

const EXPORT_NAME = /^[a-z][a-z0-9_]*$/;

/**
 * Declares what a module hands to the export; list it in `exportSources` of the module manifest.
 * `key` is the module's name.
 */
export function defineExportSource(source: ExportSource): ExportSource {
  if (!/^[a-z][a-z0-9-]*$/.test(source.key)) {
    throw new Error(`Invalid export source "${source.key}": the module's name`);
  }
  for (const table of source.tables) {
    if (!EXPORT_NAME.test(table.name)) {
      throw new Error(`Invalid export table name "${table.name}" in "${source.key}"`);
    }
  }
  return Object.freeze({ ...source, tables: Object.freeze([...source.tables]) });
}

/** The export sources of all modules; a source or a table name used twice fails the start-up. */
export function exportSourcesOf(modules: readonly ModuleManifest[]): ExportSource[] {
  const sources = modules.flatMap((module) => [...(module.exportSources ?? [])]);
  const keys = new Set<string>();
  const tables = new Set<string>();
  for (const source of sources) {
    if (keys.has(source.key)) throw new Error(`Export source "${source.key}" is registered twice`);
    keys.add(source.key);
    for (const table of source.tables) {
      if (tables.has(table.name)) {
        throw new Error(`Export table "${table.name}" is registered twice`);
      }
      tables.add(table.name);
    }
  }
  return sources;
}

/** The sealed secrets of all modules (`reseal`); a name or a column used twice fails. */
export function secretHoldersOf(modules: readonly ModuleManifest[]): SecretHolder[] {
  const holders = modules.flatMap((module) => [...(module.secrets ?? [])]);
  const names = new Set<string>();
  const columns = new Set<string>();
  for (const holder of holders) {
    const column = `${holder.columns.table}.${holder.columns.ciphertext}`;
    if (names.has(holder.name))
      throw new Error(`Secret holder "${holder.name}" is registered twice`);
    if (columns.has(column)) throw new Error(`Sealed column "${column}" is registered twice`);
    names.add(holder.name);
    columns.add(column);
  }
  return holders;
}

export interface DeclaredRoute {
  readonly method: string;
  readonly path: string;
  readonly access: RouteAccess;
}

interface RouteGroup {
  readonly method: string;
  readonly path: string;
  readonly handlers: readonly object[];
}

function groupRoutes(routes: readonly RouterRoute[]): RouteGroup[] {
  const groups = new Map<string, { method: string; path: string; handlers: object[] }>();
  for (const route of routes) {
    if (kernelMiddleware.has(route.handler)) continue;
    const id = `${route.method} ${route.path}`;
    let group = groups.get(id);
    if (!group) {
      group = { method: route.method, path: route.path, handlers: [] };
      groups.set(id, group);
    }
    group.handlers.push(route.handler);
  }
  return [...groups.values()];
}

/** Every route that does not start with exactly one `access()` – empty when all are declared. */
export function undeclaredRoutes(app: { readonly routes: readonly RouterRoute[] }): string[] {
  const problems: string[] = [];
  for (const group of groupRoutes(app.routes)) {
    const declared = group.handlers.filter((handler) => accessDeclarations.has(handler));
    const first = group.handlers[0];
    if (declared.length !== 1 || first === undefined || !accessDeclarations.has(first)) {
      problems.push(`${group.method} ${group.path}`);
    }
  }
  return problems;
}

/** Fails the start-up when a route has no (or no leading, or more than one) `access()`. */
export function assertAccessDeclared(
  owner: string,
  app: { readonly routes: readonly RouterRoute[] },
): void {
  const problems = undeclaredRoutes(app);
  if (problems.length > 0) {
    throw new Error(
      `${owner}: every route must start with exactly one access(…) – missing or misplaced on ${problems.join(', ')}`,
    );
  }
}

/** All routes with method, path and their declaration – input for the generated security tests. */
export function listRoutes(app: { readonly routes: readonly RouterRoute[] }): DeclaredRoute[] {
  const result: DeclaredRoute[] = [];
  for (const group of groupRoutes(app.routes)) {
    const first = group.handlers[0];
    const declaration = first === undefined ? undefined : accessDeclarations.get(first);
    if (declaration) result.push({ method: group.method, path: group.path, access: declaration });
  }
  return result;
}

export interface DescribedRoute extends DeclaredRoute {
  /** The inputs the route validates, in order (params, query, body). */
  readonly inputs: readonly InputDeclaration[];
}

/** Like `listRoutes`, with the validated inputs of every route. */
export function describeRoutes(app: { readonly routes: readonly RouterRoute[] }): DescribedRoute[] {
  const result: DescribedRoute[] = [];
  for (const group of groupRoutes(app.routes)) {
    const first = group.handlers[0];
    const declaration = first === undefined ? undefined : accessDeclarations.get(first);
    if (!declaration) continue;
    const inputs = group.handlers.flatMap((handler) => {
      const input = inputDeclarations.get(handler);
      return input ? [input] : [];
    });
    result.push({ method: group.method, path: group.path, access: declaration, inputs });
  }
  return result;
}

/** Route types of one module as the typed client sees them: `/api/v1/<name>/…`. */
type ModuleSchema<Module> =
  Module extends DefinedModule<infer Name, infer Routes>
    ? Routes extends Hono<AppEnv, infer RouteSchema extends Schema, string>
      ? MergeSchemaPath<RouteSchema, MergePath<ApiBasePath, `/${Name}`>>
      : never
    : never;

export type ModulesSchema<Modules extends readonly DefinedModule[]> = ModuleSchema<Modules[number]>;

/**
 * Mounts every module under `/api/v1/<name>` after checking its routes. The return type adds the
 * routes of all modules, so `AppType` and the typed client (`hono/client`) see them.
 */
export function mountModules<
  BaseSchema extends Schema,
  const Modules extends readonly DefinedModule[],
>(
  api: Hono<AppEnv, BaseSchema, ApiBasePath>,
  modules: Modules,
): Hono<AppEnv, BaseSchema | ModulesSchema<Modules>, ApiBasePath>;
export function mountModules(
  api: Hono<AppEnv, Schema, ApiBasePath>,
  modules: readonly DefinedModule[],
): Hono<AppEnv, Schema, ApiBasePath> {
  const names = new Set<string>();
  for (const module of modules) {
    if (names.has(module.name)) throw new Error(`Module "${module.name}" is registered twice`);
    names.add(module.name);
    if (!module.routes) continue;
    assertAccessDeclared(`Module "${module.name}"`, module.routes);
    api.route(`/${module.name}`, module.routes);
  }
  return api;
}

/** Event handlers of all modules. */
export function moduleHandlers(modules: readonly ModuleManifest[]): EventHandler[] {
  return modules.flatMap((module) => [...(module.handlers ?? [])]);
}

/** Jobs of all modules. */
export function moduleJobs(modules: readonly ModuleManifest[]): JobDefinition<unknown>[] {
  return modules.flatMap((module): JobDefinition<unknown>[] => [...(module.jobs ?? [])]);
}
