import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { ApiError } from '../api/index.ts';
import { FormField, Input } from '../ui/index.ts';
import { apiErrorNotice, formatWait } from './api-error-text.ts';
import { FormBanner } from './FormBanner.tsx';
import {
  changePasswordFormSchema,
  codeFormSchema,
  resetFormSchema,
  signInFormSchema,
} from './schemas.ts';
import { applyApiError, useApiForm } from './use-api-form.ts';
import type { ErrorNotice } from './api-error-text.ts';

function ResetForm({ failWith }: { failWith?: ApiError }) {
  const form = useApiForm(resetFormSchema, { newPassword: '', repeat: '' });
  const [notice, setNotice] = useState<ErrorNotice | null>(null);
  const { errors } = form.formState;
  return (
    <form
      onSubmit={(event) => {
        void form.handleSubmit(() => {
          setNotice(failWith ? applyApiError(form, failWith, ['newPassword', 'repeat']) : null);
        })(event);
      }}
    >
      <FormBanner notice={notice} />
      <FormField label="Neues Passwort" error={errors.newPassword?.message}>
        <Input type="password" autoComplete="new-password" {...form.register('newPassword')} />
      </FormField>
      <FormField label="Passwort wiederholen" error={errors.repeat?.message}>
        <Input type="password" autoComplete="new-password" {...form.register('repeat')} />
      </FormField>
      <button type="submit">Speichern</button>
    </form>
  );
}

describe('useApiForm', () => {
  it('says nothing while typing, checks the field on blur and the whole form on submit', async () => {
    const user = userEvent.setup();
    render(<ResetForm />);
    const password = screen.getByLabelText('Neues Passwort');
    await user.type(password, 'kurz');
    expect(screen.queryByText(/Zu kurz/)).not.toBeInTheDocument();
    await user.tab();
    expect(await screen.findByText(/Zu kurz: mindestens 12 Zeichen/)).toBeInTheDocument();
    expect(password).toHaveAttribute('aria-invalid', 'true');
    // After an error every change is checked again, so the message goes as soon as it fits.
    await user.type(password, ' und ein ganzer Satz');
    await waitFor(() => {
      expect(screen.queryByText(/Zu kurz/)).not.toBeInTheDocument();
    });
  });

  it('reports a mismatching repeat on the later field and focuses the first invalid field', async () => {
    const user = userEvent.setup();
    render(<ResetForm />);
    await user.type(screen.getByLabelText('Neues Passwort'), 'ein langer erfundener Satz');
    await user.type(screen.getByLabelText('Passwort wiederholen'), 'etwas anderes');
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    expect(await screen.findByText(/nicht gleich/)).toBeInTheDocument();
    expect(screen.getByLabelText('Passwort wiederholen')).toHaveFocus();
  });

  it('shows required fields only on submit', async () => {
    const user = userEvent.setup();
    render(<ResetForm />);
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    expect(await screen.findAllByText('Fülle dieses Feld aus.')).not.toHaveLength(0);
    expect(screen.getByLabelText('Neues Passwort')).toHaveFocus();
  });

  it('puts server field problems on the fields and other errors into the banner', async () => {
    const user = userEvent.setup();
    const validation = new ApiError({
      code: 'VALIDATION_FAILED',
      status: 400,
      issues: [{ path: 'newPassword', message: 'too short' }],
    });
    const { unmount } = render(<ResetForm failWith={validation} />);
    await user.type(screen.getByLabelText('Neues Passwort'), 'ein langer erfundener Satz');
    await user.type(screen.getByLabelText('Passwort wiederholen'), 'ein langer erfundener Satz');
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    expect(await screen.findByText('Prüfe diese Angabe.')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    unmount();

    render(<ResetForm failWith={new ApiError({ code: 'PASSWORD_REJECTED', status: 422 })} />);
    await user.type(screen.getByLabelText('Neues Passwort'), 'ein langer erfundener Satz');
    await user.type(screen.getByLabelText('Passwort wiederholen'), 'ein langer erfundener Satz');
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    const banner = await screen.findByRole('alert');
    expect(banner).toHaveTextContent('Dieses Passwort ist nicht erlaubt.');
    expect(banner).toHaveFocus();
  });
});

describe('apiErrorNotice', () => {
  it('reads the same for every sign-in failure: no hint whether the account exists', () => {
    const wrongPassword = apiErrorNotice(
      new ApiError({ code: 'INVALID_CREDENTIALS', status: 401 }),
    );
    expect(wrongPassword.title).toBe('E-Mail-Adresse oder Passwort stimmen nicht.');
    expect(JSON.stringify(wrongPassword)).not.toMatch(/Konto|existiert|unbekannt/i);
  });

  it('names the wait time of a brake in minutes and seconds', () => {
    const notice = apiErrorNotice(
      new ApiError({ code: 'RATE_LIMITED', status: 429, retryAfterSeconds: 292 }),
    );
    expect(notice.title).toBe('Zu viele Versuche – bitte warte 4:52 Minuten.');
    expect(
      apiErrorNotice(new ApiError({ code: 'RATE_LIMITED', status: 429, retryAfterSeconds: 30 }))
        .title,
    ).toBe('Zu viele Versuche – bitte warte 30 Sekunden.');
    expect(formatWait(292)).toBe('4:52');
    expect(formatWait(0)).toBe('0:00');
  });

  it('never shows the message of the server, but the request ID of an unknown failure', () => {
    const notice = apiErrorNotice(
      new ApiError({
        code: 'SOMETHING_NEW',
        status: 500,
        message: 'SELECT secret FROM x',
        requestId: 'req-7',
      }),
    );
    expect(JSON.stringify(notice)).not.toContain('SELECT');
    expect(notice.text).toContain('req-7');
    expect(apiErrorNotice(new ApiError({ code: 'NETWORK_ERROR', status: 0 })).title).toBe(
      'Keine Verbindung zum Server.',
    );
  });
});

describe('form schemas', () => {
  it('accepts a code typed with a space and hands on the six digits', () => {
    expect(codeFormSchema.parse({ code: '418 273' })).toEqual({ code: '418273' });
    expect(codeFormSchema.safeParse({ code: '4182' }).success).toBe(false);
  });

  it('uses the contract rule for passwords (12 characters)', () => {
    expect(
      resetFormSchema.safeParse({ newPassword: 'elf zeichen', repeat: 'elf zeichen' }).success,
    ).toBe(false);
    expect(
      changePasswordFormSchema.safeParse({
        currentPassword: 'a',
        newPassword: 'ein langer erfundener Satz',
        repeat: 'ein langer erfundener Satz',
      }).success,
    ).toBe(true);
  });

  it('checks the e-mail address of the sign-in', () => {
    expect(signInFormSchema.safeParse({ email: 'keine-adresse', password: 'x' }).success).toBe(
      false,
    );
  });
});
