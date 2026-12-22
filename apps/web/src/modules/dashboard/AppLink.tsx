// A link to a path of the web app that the server gave (worklist entries): goes through the
// router, so the page does not reload; a click with a modifier key opens it the usual way.
import { useNavigate } from '@tanstack/react-router';
import type { ComponentProps, MouseEvent } from 'react';

export function AppLink({
  href,
  onClick,
  children,
  ...rest
}: ComponentProps<'a'> & { href: string }) {
  const navigate = useNavigate();
  const handle = (event: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(event);
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return;
    }
    event.preventDefault();
    void navigate({ to: href });
  };
  return (
    <a {...rest} href={href} onClick={handle}>
      {children}
    </a>
  );
}
