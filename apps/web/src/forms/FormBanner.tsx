import { useEffect, useRef } from 'react';
import { Banner } from '../ui/index.ts';
import type { ErrorNotice } from './api-error-text.ts';

/**
 * The error of a form as an inline Banner above its fields. It announces itself (role alert) and
 * takes the focus when it appears, so keyboard users land on it (AuthLayout, "Fehler").
 */
export function FormBanner({ notice }: { notice: ErrorNotice | null | undefined }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (notice) ref.current?.focus();
  }, [notice]);
  if (!notice) return null;
  return (
    <Banner ref={ref} tabIndex={-1} variant="inline" tone="critical" title={notice.title}>
      {notice.text}
    </Banner>
  );
}
