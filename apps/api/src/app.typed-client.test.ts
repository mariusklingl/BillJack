// The registry keeps the types of every module route: a module added to the list appears in
// the typed client of apps/web without further wiring.
import { hc } from 'hono/client';
import { describe, expectTypeOf, it } from 'vitest';
import type { AppType } from './app.ts';
import type { composeApp } from './kernel/app-factory.ts';
import type { createProbeModule } from './kernel/testing/probe-module.ts';

type ProbeApp = ReturnType<
  typeof composeApp<readonly [ReturnType<typeof createProbeModule>['module']]>
>;

describe('typed client', () => {
  it('knows the kernel routes and every route of a registered module', () => {
    const client = hc<ProbeApp>('https://billjack.example');
    expectTypeOf(client.api.v1.health.$get).toBeFunction();
    expectTypeOf(client.api.v1.probe.items.$post).parameter(0).toHaveProperty('json');
    expectTypeOf(client.api.v1.probe.items[':id'].rename.$post).toBeFunction();
    expectTypeOf(client.api.v1.probe.me.$get).toBeFunction();
  });

  it('types the app of the real registry', () => {
    const client = hc<AppType>('https://billjack.example');
    expectTypeOf(client.api.v1.health.$get).toBeFunction();
    expectTypeOf(client.api.v1.auth['sign-in'].$post).parameter(0).toHaveProperty('json');
    expectTypeOf(client.api.v1.session.$get).toBeFunction();
    expectTypeOf(client.api.v1.workspace.members.$get).toBeFunction();
  });
});
