import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import {
  backend,
  ID,
  lenz,
  renderContacts,
  sonnenkorn,
  apiFailure,
  json,
} from './contacts-test-kit.tsx';

describe('ContactDetailPage', () => {
  it('shows head, master data and the empty areas for documents and timeline', async () => {
    await renderContacts(`/contacts/${ID.sonnenkorn}`);
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Bäckerei Sonnenkorn' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Kunde')).toBeInTheDocument();
    expect(screen.getByText(/Nr\. K-1001/)).toBeInTheDocument();
    const data = screen.getByText('Marktgasse 3').closest('dl');
    expect(data).not.toBeNull();
    const list = within(data as HTMLElement);
    expect(list.getByText('24103 Kiel')).toBeInTheDocument();
    expect(list.getByText('Rechnungsadresse')).toBeInTheDocument();
    expect(list.getByText('rechnung@sonnenkorn.billjack.example')).toBeInTheDocument();
    expect(list.getByText('30 Tage')).toBeInTheDocument();
    expect(list.getByText('DE89 3704 0044 0532 0130 00')).toBeInTheDocument();
    expect(list.getByText('Steuernummer')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Dokumente' })).toBeInTheDocument();
    expect(screen.getByText('Noch keine Dokumente')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Zeitleiste' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Kontakte' })).toHaveAttribute('href', '/contacts');
  });

  it('links a person to their organization and shows the greeting', async () => {
    await renderContacts(`/contacts/${ID.lenz}`);
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Tobias Lenz' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Bäckerei Sonnenkorn' })).toHaveAttribute(
      'href',
      `/contacts/${ID.sonnenkorn}`,
    );
    expect(screen.getByText('„Guten Tag Herr Lenz“')).toBeInTheDocument();
    expect(screen.getByText('ohne Nummer', { exact: false })).toBeInTheDocument();
    expect(screen.getByText('Standard des Unternehmens')).toBeInTheDocument();
  });

  it('says so when the contact does not exist', async () => {
    await renderContacts('/contacts/01939c4e-0000-7000-8000-0000000000aa');
    expect(await screen.findByText('Kontakt nicht gefunden')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Zu den Kontakten' })).toBeInTheDocument();
  });

  it('archives only after a confirmation and shows the archived state', async () => {
    const user = userEvent.setup();
    const archived = { ...sonnenkorn, archivedAt: '2027-03-05T10:00:00.000Z' };
    const network = backend({
      write: (call, path) =>
        call.method === 'POST' && path.endsWith('/archive')
          ? json(archived)
          : apiFailure(500, 'INTERNAL'),
    });
    await renderContacts(`/contacts/${ID.sonnenkorn}`, network);
    await user.click(await screen.findByRole('button', { name: 'Archivieren' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent('Bäckerei Sonnenkorn archivieren?');
    expect(network.calls.some((call) => call.method === 'POST')).toBe(false);
    await user.click(within(dialog).getByRole('button', { name: 'Archivieren' }));
    await waitFor(() => {
      expect(
        network.calls.some((call) => call.method === 'POST' && call.url.endsWith('/archive')),
      ).toBe(true);
    });
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).toBeNull();
    });
  });

  it('keeps the dialog open and says so when archiving fails', async () => {
    const user = userEvent.setup();
    await renderContacts(
      `/contacts/${ID.sonnenkorn}`,
      backend({ write: () => apiFailure(500, 'INTERNAL') }),
    );
    await user.click(await screen.findByRole('button', { name: 'Archivieren' }));
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Archivieren' }));
    expect(await within(dialog).findByText(/Das hat nicht geklappt/)).toBeInTheDocument();
  });

  it('restores an archived contact', async () => {
    const user = userEvent.setup();
    const archived = { ...sonnenkorn, archivedAt: '2027-03-05T10:00:00.000Z' };
    const network = backend({
      contacts: [archived],
      write: (call) => (call.url.endsWith('/unarchive') ? json(sonnenkorn) : apiFailure(500, 'X')),
    });
    await renderContacts(`/contacts/${ID.sonnenkorn}`, network);
    expect(await screen.findByText('Dieser Kontakt ist archiviert.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Wiederherstellen' }));
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Wiederherstellen' }));
    await waitFor(() => {
      expect(network.calls.some((call) => call.url.endsWith('/unarchive'))).toBe(true);
    });
  });

  it('hides edit and archive for a read-only member', async () => {
    await renderContacts(`/contacts/${ID.lenz}`, backend({ role: 'readonly' }));
    await screen.findByRole('heading', { level: 1, name: 'Tobias Lenz' });
    expect(screen.queryByRole('button', { name: 'Bearbeiten' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Archivieren' })).toBeNull();
  });

  it('opens the edit sheet filled with the contact and sends the whole record on save', async () => {
    const user = userEvent.setup();
    const network = backend({
      write: (call) =>
        call.method === 'PATCH'
          ? json({ ...sonnenkorn, paymentTermDays: 14 })
          : apiFailure(500, 'X'),
    });
    await renderContacts(`/contacts/${ID.sonnenkorn}`, network);
    await user.click(await screen.findByRole('button', { name: 'Bearbeiten' }));
    const sheet = await screen.findByRole('dialog', { name: 'Kontakt bearbeiten' });
    expect(within(sheet).getByRole('textbox', { name: 'Name' })).toHaveValue('Bäckerei Sonnenkorn');
    const term = within(sheet).getByLabelText('Zahlungsziel');
    await user.clear(term);
    await user.type(term, '14');
    await user.click(within(sheet).getByRole('button', { name: /Speichern/ }));
    await waitFor(() => {
      expect(network.calls.some((call) => call.method === 'PATCH')).toBe(true);
    });
    const patch = network.calls.find((call) => call.method === 'PATCH');
    expect(patch?.url).toContain(`/contacts/${ID.sonnenkorn}`);
    expect(patch?.body).toMatchObject({
      kind: 'organization',
      organizationName: 'Bäckerei Sonnenkorn',
      paymentTermDays: 14,
      number: 'K-1001',
      addresses: [{ street: 'Marktgasse 3', zip: '24103', city: 'Kiel', isBilling: true }],
      channels: [
        { kind: 'email', value: 'rechnung@sonnenkorn.billjack.example', isBillingEmail: true },
        { kind: 'phone', value: '0431 555 01 23', isBillingEmail: false },
      ],
      bankAccounts: [{ iban: 'DE89370400440532013000', holder: 'Bäckerei Sonnenkorn' }],
      customFields: { Steuernummer: '12/345/67890' },
    });
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
  });

  it('shows the greeting for a person (Du)', async () => {
    const network = backend({
      contacts: [{ ...lenz, formOfAddress: 'informal' }],
    });
    await renderContacts(`/contacts/${ID.lenz}`, network);
    expect(await screen.findByText('„Hallo Tobias“')).toBeInTheDocument();
  });
});
