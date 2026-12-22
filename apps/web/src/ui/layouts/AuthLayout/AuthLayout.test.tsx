import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { Button } from '../../primitives/Button/index.ts';
import { FormField } from '../../primitives/FormField/index.ts';
import { Input } from '../../primitives/Input/index.ts';
import { AuthForm, AuthLayout, AuthRow } from './AuthLayout.tsx';

describe('AuthLayout', () => {
  it('has one main landmark named by the title (h1)', () => {
    render(
      <AuthLayout title="Anmelden" lead="Mit E-Mail und Passwort.">
        <p>Inhalt</p>
      </AuthLayout>,
    );
    expect(screen.getByRole('main', { name: 'Anmelden' })).toBeInTheDocument();
    expect(screen.getAllByRole('main')).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 1, name: 'Anmelden' })).toBeInTheDocument();
    expect(screen.getByText('Mit E-Mail und Passwort.')).toBeInTheDocument();
  });

  it('shows the given brand link and falls back to the word mark', () => {
    const { rerender } = render(<AuthLayout title="T" brand={<a href="/sign-in">BillJack</a>} />);
    expect(screen.getByRole('link', { name: 'BillJack' })).toHaveAttribute('href', '/sign-in');
    expect(screen.getByRole('link', { name: 'BillJack' })).toHaveClass('text-section');
    rerender(<AuthLayout title="T" />);
    expect(screen.getByText('BillJack')).toBeInTheDocument();
  });

  it('shows the alternative way in the foot and the quiet line below the card', () => {
    render(
      <AuthLayout
        title="Code eingeben"
        alt={<a href="/recovery">Wiederherstellungscode verwenden</a>}
        meta={<span>billjack.example</span>}
      />,
    );
    expect(screen.getByRole('link', { name: 'Wiederherstellungscode verwenden' })).toBeVisible();
    expect(screen.getByText('billjack.example')).toBeInTheDocument();
  });

  it('submits a form with Enter and keeps native attributes', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn((event: { preventDefault: () => void }) => {
      event.preventDefault();
    });
    render(
      <AuthLayout title="Anmelden">
        <AuthForm onSubmit={onSubmit} aria-label="Anmeldung">
          <FormField label="E-Mail-Adresse">
            <Input type="email" autoComplete="username" />
          </FormField>
          <AuthRow>
            <span>links</span>
            <span>rechts</span>
          </AuthRow>
          <Button type="submit" variant="primary">
            Anmelden
          </Button>
        </AuthForm>
      </AuthLayout>,
    );
    await user.type(screen.getByLabelText('E-Mail-Adresse'), 'a@b.example{Enter}');
    expect(onSubmit).toHaveBeenCalledOnce();
    expect(screen.getByRole('form', { name: 'Anmeldung' })).toBeInTheDocument();
  });

  it('passes ref and className to the outer element', () => {
    const ref = createRef<HTMLDivElement>();
    render(<AuthLayout ref={ref} title="T" className="min-h-0" data-testid="outer" />);
    expect(ref.current).toBe(screen.getByTestId('outer'));
    expect(ref.current).toHaveClass('min-h-0');
    expect(ref.current).not.toHaveClass('min-h-screen');
  });
});
