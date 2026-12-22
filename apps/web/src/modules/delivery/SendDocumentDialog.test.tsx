import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import {
  apiFailure,
  compose,
  ENTITY,
  json,
  message,
  renderWithDelivery,
  type Routes,
} from './delivery-test-kit.tsx';
import { SendDocumentDialog } from './SendDocumentDialog.tsx';

function Harness({ onSent }: { onSent?: () => void }) {
  const [open, setOpen] = useState(true);
  return (
    <>
      <p>{open ? 'offen' : 'geschlossen'}</p>
      <SendDocumentDialog entity={ENTITY} open={open} onOpenChange={setOpen} onSent={onSent} />
    </>
  );
}

const open = (
  routes: Routes,
  role: 'owner' | 'member' | 'readonly' = 'owner',
  onSent?: () => void,
) => renderWithDelivery(<Harness onSent={onSent} />, { role, routes });

const dialog = () => screen.findByRole('dialog', { name: 'Per E-Mail senden' });

describe('SendDocumentDialog (R-RE-10)', () => {
  it('previews sender, recipient, filled-in template and the attachment before sending', async () => {
    open({ 'GET /compose': json(compose()) });
    const view = within(await dialog());
    expect(await view.findByLabelText(/^An/)).toHaveValue('buchhaltung@holzwerk.example');
    expect(view.getByLabelText(/^Bcc/)).toHaveValue('hallo@billjack.example');
    expect(view.getByLabelText(/^Betreff/)).toHaveValue('Rechnung RE-1001 von Nordlicht Webstudio');
    expect(view.getByLabelText<HTMLTextAreaElement>(/^Text/).value).toContain('255,00 €');
    expect(view.getByText('Nordlicht Webstudio <hallo@billjack.example>')).toBeInTheDocument();
    expect(view.getByText('Rechnung_RE-1001.pdf · 82 KB')).toBeInTheDocument();
  });

  it('sends what the dialog shows and closes; the mail is queued', async () => {
    const onSent = vi.fn();
    const { calls } = open(
      {
        'GET /compose': json(compose()),
        'POST /messages': json(message({ status: 'queued', sentAt: null, attempts: 0 }), 202),
      },
      'member',
      onSent,
    );
    const view = within(await dialog());
    const subject = await view.findByLabelText(/^Betreff/);
    await userEvent.clear(subject);
    await userEvent.type(subject, 'Rechnung zur Website-Pflege');
    await userEvent.type(view.getByLabelText(/^Cc/), 'kopie@holzwerk.example');
    await userEvent.click(view.getByRole('button', { name: /^Senden/ }));
    await waitFor(() => {
      expect(onSent).toHaveBeenCalledTimes(1);
    });
    expect(screen.getByText('geschlossen')).toBeInTheDocument();
    expect(await screen.findByText('E-Mail wird gesendet')).toBeInTheDocument();
    const sent = calls.find((call) => call.method === 'POST');
    expect(sent?.body).toEqual({
      entity: ENTITY,
      to: ['buchhaltung@holzwerk.example'],
      cc: ['kopie@holzwerk.example'],
      bcc: ['hallo@billjack.example'],
      subject: 'Rechnung zur Website-Pflege',
      body: compose().body,
    });
  });

  it('checks the addresses before sending', async () => {
    const { calls } = open({ 'GET /compose': json(compose({ to: [] })) });
    const view = within(await dialog());
    expect(await view.findByText(/keine Rechnungs-E-Mail hinterlegt/)).toBeInTheDocument();
    await userEvent.click(view.getByRole('button', { name: /^Senden/ }));
    expect(await view.findByText('Gib mindestens eine Adresse ein.')).toBeInTheDocument();
    await userEvent.type(view.getByLabelText(/^An/), 'keine-adresse');
    await userEvent.click(view.getByRole('button', { name: /^Senden/ }));
    expect(
      await view.findByText('Das ist keine gültige E-Mail-Adresse: keine-adresse'),
    ).toBeInTheDocument();
    expect(calls.some((call) => call.method === 'POST')).toBe(false);
  });

  it('says why it cannot send and leads an owner to the mailbox settings', async () => {
    const { router } = open({
      'GET /compose': json(compose({ blockers: ['no_account'], from: null })),
    });
    const view = within(await dialog());
    expect(await view.findByText('Es ist noch kein Postfach eingerichtet.')).toBeInTheDocument();
    expect(view.queryByRole('button', { name: /^Senden/ })).not.toBeInTheDocument();
    await userEvent.click(await view.findByRole('button', { name: 'Postfach einrichten' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/settings/mail');
    });
  });

  it('a member is told who sets up the mailbox', async () => {
    open({ 'GET /compose': json(compose({ blockers: ['account_not_verified'] })) }, 'member');
    const view = within(await dialog());
    expect(await view.findByText('Das Postfach ist noch nicht getestet.')).toBeInTheDocument();
    expect(view.getByText(/richtet ein, wer den Arbeitsbereich verwaltet/)).toBeInTheDocument();
    expect(view.queryByRole('button', { name: 'Postfach einrichten' })).not.toBeInTheDocument();
  });

  it('shows a refusal of the server in German and stays open', async () => {
    open({
      'GET /compose': json(compose()),
      'POST /messages': apiFailure(409, 'MAIL_ACCOUNT_NOT_VERIFIED'),
    });
    const view = within(await dialog());
    await view.findByLabelText(/^Betreff/);
    await userEvent.click(view.getByRole('button', { name: /^Senden/ }));
    expect(
      await view.findByText('Das Postfach ist nicht getestet. Teste es in den Einstellungen.'),
    ).toBeInTheDocument();
    expect(screen.getByText('offen')).toBeInTheDocument();
  });

  it('shows a load error with "Erneut versuchen"', async () => {
    let attempt = 0;
    open({
      'GET /compose': () => {
        attempt += 1;
        return attempt === 1 ? apiFailure(500, 'INTERNAL') : json(compose());
      },
    });
    const view = within(await dialog());
    await userEvent.click(await view.findByRole('button', { name: 'Erneut versuchen' }));
    expect(await view.findByLabelText(/^Betreff/)).toBeInTheDocument();
  });
});
