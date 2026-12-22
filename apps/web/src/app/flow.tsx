// Pieces every page without shell uses: title, brand, lock countdown, finishing a sign-in.
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { sessionQuery, useApi, type Api } from '../api/index.ts';
import { appText } from '../i18n/app.ts';
import { AuthLayout, type AuthLayoutProps } from '../ui/index.ts';
import { safeRedirect } from './safe-redirect.ts';

/** The search parameters the sign-in steps carry: where to go afterwards, why the page is shown. */
export function useAuthSearch(): { redirect: string | undefined; reason: string | undefined } {
  const raw: unknown = useSearch({ strict: false });
  const read = (key: string): string | undefined => {
    if (typeof raw !== 'object' || raw === null) return undefined;
    const value = (raw as Record<string, unknown>)[key];
    return typeof value === 'string' ? value : undefined;
  };
  return { redirect: read('redirect'), reason: read('reason') };
}

export function useDocumentTitle(title: string): void {
  useEffect(() => {
    document.title = title === appText('product') ? title : `${title} · ${appText('product')}`;
  }, [title]);
}

/** The card for every page without shell: brand link, instance line, document title. */
export function AuthPage({
  title,
  meta = appText('instanceMeta'),
  ...rest
}: Omit<AuthLayoutProps, 'brand' | 'meta'> & { meta?: ReactNode }) {
  useDocumentTitle(title);
  // The first field gets the focus when the card appears (on the code step: ready to type).
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current
      ?.querySelector<HTMLElement>('main input:not([disabled]):not([type=checkbox])')
      ?.focus();
  }, []);
  return (
    <AuthLayout
      ref={ref}
      title={title}
      meta={meta}
      brand={<Link to="/">{appText('product')}</Link>}
      {...rest}
    />
  );
}

/**
 * Loads the session fresh (a cached `null` from before the sign-in must not win) and goes where
 * the person wanted to go. `redirect` is checked again here, it comes from the address bar.
 */
export async function finishSignIn(
  queryClient: QueryClient,
  api: Api,
  redirect: unknown,
): Promise<string> {
  await queryClient.fetchQuery({ ...sessionQuery(api), staleTime: 0 });
  return safeRedirect(redirect);
}

export function useFinishSignIn(): (redirect: unknown) => Promise<void> {
  const queryClient = useQueryClient();
  const api = useApi();
  const navigate = useNavigate();
  return async (redirect) => {
    const target = await finishSignIn(queryClient, api, redirect);
    await navigate({ to: target });
  };
}

/**
 * A wait after "too many attempts": counts down in whole seconds and says when it is over.
 * `lock(seconds)` starts it; `remaining` is 0 when nothing blocks.
 */
export function useLock(): { remaining: number; lock: (seconds: number) => void } {
  const [until, setUntil] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (until <= Date.now()) return;
    const timer = setInterval(() => {
      setNow(Date.now());
    }, 500);
    return () => {
      clearInterval(timer);
    };
  }, [until]);
  return {
    remaining: Math.max(0, Math.ceil((until - now) / 1000)),
    lock: (seconds) => {
      const start = Date.now();
      setNow(start);
      setUntil(start + Math.max(1, Math.ceil(seconds)) * 1000);
    },
  };
}
