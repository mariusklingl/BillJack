// The router (routes in code, no generated route file) and the providers of the app.
import type { QueryClient } from '@tanstack/react-query';

import {
  createRootRouteWithContext,
  createRoute,
  createRouter,
  lazyRouteComponent,
  Link,
  Outlet,
  redirect,
  RouterProvider,
} from '@tanstack/react-router';
import { useState, type ComponentType, type ReactNode } from 'react';

type Page = () => ReactNode;
import {
  ApiProvider,
  createApi,
  createClient,
  createQueryClient,
  SESSION_KEY,
  sessionQuery,
  type Api,
  type CurrentSession,
} from '../api/index.ts';
import { appText } from '../i18n/app.ts';
import { Button, Toaster, TooltipProvider } from '../ui/index.ts';
import { AppFrame } from './AppFrame.tsx';
import { authMemory } from './auth-memory.ts';
import { AuthPage, useDocumentTitle } from './flow.tsx';
import { webModules } from './module-list.ts';
import { allRoutes, isAllowed } from './registry.ts';
import { ReauthDialog, requestReauthentication } from './reauth.tsx';
import { currentPathForRedirect, safeRedirect } from './safe-redirect.ts';
import { useRole } from './session.ts';
import { AccountPage } from './pages/AccountPage.tsx';
import { CodePage, RecoveryPage } from './pages/CodePage.tsx';
import { InvitationPage } from './pages/InvitationPage.tsx';
import { ForgotPasswordPage, ResetPasswordPage } from './pages/PasswordPages.tsx';
import { SetupPage } from './pages/SetupPage.tsx';
import { SignInPage } from './pages/SignInPage.tsx';
import { StartPage } from './pages/StartPage.tsx';
import { TwoFactorPage } from './pages/TwoFactorPage.tsx';

type RouterContext = { queryClient: QueryClient; api: Api };

function NotFound() {
  return (
    <AuthPage title={appText('notFoundTitle')} lead={appText('notFoundText')}>
      <Button variant="primary" asChild>
        <Link to="/">{appText('toStart')}</Link>
      </Button>
    </AuthPage>
  );
}

function RouteError({ reset }: { reset: () => void }) {
  return (
    <AuthPage title={appText('loadFailedTitle')} lead={appText('loadFailedText')}>
      <Button variant="primary" onClick={reset}>
        {appText('retry')}
      </Button>
    </AuthPage>
  );
}

function authSearch(raw: Record<string, unknown>): { redirect?: string; reason?: 'expired' } {
  const out: { redirect?: string; reason?: 'expired' } = {};
  if (typeof raw['redirect'] === 'string') {
    const target = safeRedirect(raw['redirect']);
    if (target !== '/' || raw['redirect'] === '/') out.redirect = target;
  }
  if (raw['reason'] === 'expired') out.reason = 'expired';
  return out;
}

const rootRoute = createRootRouteWithContext<RouterContext>()({
  component: Outlet,
  notFoundComponent: NotFound,
  errorComponent: RouteError,
});

/** Sign-in steps: someone who is signed in already goes on to where they wanted to go. */
const signedOutOnly = async ({
  context,
  search,
}: {
  context: RouterContext;
  search: { redirect?: string };
}) => {
  const session = await context.queryClient.ensureQueryData(sessionQuery(context.api));
  // eslint-disable-next-line @typescript-eslint/only-throw-error -- TanStack Router's documented way to redirect
  if (session) throw redirect({ to: safeRedirect(search.redirect) });
};

function publicRoute(path: string, component: Page, guarded = false) {
  return createRoute({
    getParentRoute: () => rootRoute,
    path,
    component,
    validateSearch: authSearch,
    ...(guarded ? { beforeLoad: signedOutOnly } : {}),
  });
}

const signInRoute = publicRoute('/sign-in', SignInPage, true);
const codeRoute = publicRoute('/sign-in/code', CodePage);
const recoveryRoute = publicRoute('/sign-in/recovery', RecoveryPage);
const twoFactorRoute = publicRoute('/two-factor', TwoFactorPage);
const forgotRoute = publicRoute('/forgot-password', ForgotPasswordPage);
const resetRoute = publicRoute('/reset-password', ResetPasswordPage);
const invitationRoute = publicRoute('/invitation', InvitationPage);
const setupRoute = publicRoute('/setup', SetupPage);

/** Everything behind the sign-in. The server decides; this only saves the detour. */
const appRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: 'app',
  component: AppFrame,
  beforeLoad: async ({ context, location }) => {
    const session = await context.queryClient.ensureQueryData(sessionQuery(context.api));
    if (!session) {
      // eslint-disable-next-line @typescript-eslint/only-throw-error -- TanStack Router's documented way to redirect
      throw redirect({
        to: '/sign-in',
        search: { redirect: currentPathForRedirect(location) },
      });
    }
  },
});

const startRoute = createRoute({ getParentRoute: () => appRoute, path: '/', component: StartPage });
const accountRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/account',
  component: AccountPage,
});

function guardedPage(
  Page: ComponentType,
  title: string,
  permission: Parameters<typeof isAllowed>[1],
) {
  return function GuardedPage() {
    const role = useRole();
    useDocumentTitle(title);
    if (!isAllowed(role, permission)) {
      return (
        <div className="flex max-w-prose flex-col gap-2">
          <h1 className="text-page m-0">{appText('forbiddenTitle')}</h1>
          <p className="m-0 text-muted">{appText('forbiddenText')}</p>
        </div>
      );
    }
    return <Page />;
  };
}

const moduleRoutes = allRoutes(webModules).map((route) =>
  createRoute({
    getParentRoute: () => appRoute,
    path: route.path,
    component: guardedPage(route.component, route.title, route.permission),
  }),
);

/**
 * /dev/ui – the gallery of the UI library. Only in development: `import.meta.env.DEV` is a
 * constant in the production build, so the lazy imports below (and with them the gallery and
 * every `*.gallery.tsx`) are removed from the bundle.
 */
function devRoutes() {
  const shell = createRoute({
    getParentRoute: () => rootRoute,
    path: 'dev/ui',
    component: lazyRouteComponent(() => import('../ui/gallery/index.ts'), 'GalleryShell'),
  });
  const index = createRoute({
    getParentRoute: () => shell,
    path: '/',
    component: lazyRouteComponent(() => import('../ui/gallery/index.ts'), 'GalleryIndexPage'),
  });
  const entry = createRoute({
    getParentRoute: () => shell,
    path: '$slug',
    component: lazyRouteComponent(() => import('../ui/gallery/index.ts'), 'GalleryEntryPage'),
  });
  return [shell.addChildren([index, entry])];
}

const routeTree = rootRoute.addChildren([
  signInRoute,
  codeRoute,
  recoveryRoute,
  twoFactorRoute,
  forgotRoute,
  resetRoute,
  invitationRoute,
  setupRoute,
  appRoute.addChildren([startRoute, accountRoute, ...moduleRoutes]),
  ...(import.meta.env.DEV ? devRoutes() : []),
]);

function createRouterWith(context: RouterContext) {
  return createRouter({ routeTree, context, defaultPreload: 'intent' });
}

/** The session ended while the person was working: sign-in page with the reason, then back here. */
function handleExpired(queryClient: QueryClient, router: ReturnType<typeof createRouterWith>) {
  const had = queryClient.getQueryData<CurrentSession>(SESSION_KEY);
  if (!had) return;
  authMemory.clearAll();
  authMemory.rememberEmail(had.user.email);
  const target = currentPathForRedirect(router.state.location);
  queryClient.clear();
  queryClient.setQueryData(SESSION_KEY, null);
  void router.navigate({
    to: '/sign-in',
    search: target === '/' ? { reason: 'expired' } : { reason: 'expired', redirect: target },
  });
}

export function App() {
  const [{ queryClient, api, router }] = useState(() => {
    const queryClient = createQueryClient();
    const holder: { router?: ReturnType<typeof createRouterWith> } = {};
    const client = createClient({
      baseUrl: window.location.origin,
      hooks: {
        onUnauthenticated: () => {
          if (holder.router) handleExpired(queryClient, holder.router);
        },
        requestReauthentication,
      },
    });
    const api = createApi(client);
    const router = createRouterWith({ queryClient, api });
    holder.router = router;
    return { queryClient, api, router };
  });
  return (
    <ApiProvider api={api} queryClient={queryClient}>
      <TooltipProvider>
        <RouterProvider router={router} />
        <ReauthDialog />
        <Toaster />
      </TooltipProvider>
    </ApiProvider>
  );
}
