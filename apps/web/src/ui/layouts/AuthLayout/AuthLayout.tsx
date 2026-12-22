import { Slot } from 'radix-ui';
import { useId, type ComponentProps, type ReactNode } from 'react';
import { cn } from '../../lib/cn.ts';

// Page type for everything before the sign-in: a calm card in the middle, no navigation.
// Spec: components/AuthLayout (README, styles.css). Four props of its own; the form inside is
// built from FormField, Input, Checkbox, Banner and Button (`AuthForm` gives it the spacing).

export type AuthLayoutProps = Omit<ComponentProps<'div'>, 'title'> & {
  /** The heading of the card (`h1`): an activity – "Anmelden", not "Willkommen zurück". */
  title: string;
  /** One sentence under the title. */
  lead?: ReactNode;
  /** Foot of the card: the other way ("Zurück zur Anmeldung"), with a line above. */
  alt?: ReactNode;
  /** The word mark above the card; pass a link (`<a href="/">`), it gets the look. */
  brand?: ReactNode;
  /** A quiet line below the card (address of the instance). */
  meta?: ReactNode;
  children?: ReactNode;
};

/** The frame of sign-in, setup, password reset and invitation. One `main` landmark. */
export function AuthLayout({
  title,
  lead,
  alt,
  brand,
  meta,
  className,
  children,
  ...rest
}: AuthLayoutProps) {
  const titleId = useId();
  return (
    <div
      {...rest}
      className={cn(
        'flex min-h-screen flex-col items-center justify-center gap-6 bg-surface px-4 py-10 text-body text-default',
        className,
      )}
    >
      <Slot.Root className="rounded-badge text-section text-default no-underline">
        {brand ?? <span>BillJack</span>}
      </Slot.Root>
      <main
        aria-labelledby={titleId}
        className="flex w-full max-w-auth-card flex-col gap-5 rounded-panel border-hairline border-line bg-surface-raised p-8 max-narrow:p-4"
      >
        <div className="flex flex-col gap-1">
          <h1 id={titleId} className="text-section m-0">
            {title}
          </h1>
          {lead ? <p className="m-0 text-muted">{lead}</p> : null}
        </div>
        {children}
        {alt ? (
          <p className="text-meta m-0 border-t-hairline border-line pt-4 text-muted">{alt}</p>
        ) : null}
      </main>
      {meta ? (
        <p className="text-meta m-0 flex flex-wrap justify-center gap-x-3 gap-y-1 text-hint">
          {meta}
        </p>
      ) : null}
    </div>
  );
}

/** The form of a card: fields one under the other, main button in full width (`AuthSubmit`). */
export function AuthForm({ className, ...rest }: ComponentProps<'form'>) {
  return <form {...rest} className={cn('m-0 flex flex-col gap-4', className)} />;
}

/** A row with a left and a right part: "Angemeldet bleiben" · "Passwort vergessen?". */
export function AuthRow({ className, ...rest }: ComponentProps<'div'>) {
  return (
    <div
      {...rest}
      className={cn('flex flex-wrap items-center justify-between gap-x-4 gap-y-2', className)}
    />
  );
}

/** Class for the main button of a card: full width. */
export const authSubmitClass = 'w-full';

/** Class for the field of a six-digit code: large, tabular, centred. */
export const authCodeClass =
  '[&_input]:text-section [&_input]:text-center [&_input]:tabular-nums [&_input]:tracking-code';

/** Who invites into which workspace with which role (invitation page). */
export function AuthInvite({ className, ...rest }: ComponentProps<'div'>) {
  return (
    <div
      {...rest}
      className={cn(
        'm-0 flex flex-col gap-0.5 rounded-control bg-surface-tray px-4 py-3 text-body',
        className,
      )}
    />
  );
}
