// The list "Eingang" in the browser (RCP-15): origin as plain text, hints of an
// e-invoice, skipped attachments with their reason, opening the draft and discarding after asking.
// Nothing here finalizes or allocates.
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { backend, callsTo, item, json, renderInbox } from './inbox-test-kit.tsx';

describe('InboxPage', () => {
  it('lists the attachments with their origin as text and the hints of the e-invoice', async () => {
    await renderInbox(
      backend({
        items: [
          item({
            fileName: 'xrechnung.xml',
            eInvoice: { syntax: 'cii', embedded: false },
            findings: ['sums_inconsistent'],
            message: {
              id: '0190a000-0000-7000-8000-000000006002',
              fromAddress: 'rechnung@druckerei.billjack.example',
              knownSender: false,
              subject: '<a href="https://boese.billjack.example">Jetzt zahlen</a>',
              sentAt: null,
              receivedAt: '2027-03-05T09:30:00.000Z',
              folder: 'Rechnungen',
            },
          }),
        ],
      }),
    );
    const table = await screen.findByRole('table', { name: 'Eingänge aus dem Postfach' });
    expect(within(table).getByText('xrechnung.xml')).toBeInTheDocument();
    expect(within(table).getByText('E-Rechnung (CII)')).toBeInTheDocument();
    expect(
      within(table).getByText(
        'Die Summen der E-Rechnung gehen nicht auf – trage die Beträge selbst ein.',
      ),
    ).toBeInTheDocument();
    // The subject is shown as text – the markup is not rendered and no link is followed.
    expect(
      within(table).getByText('<a href="https://boese.billjack.example">Jetzt zahlen</a>'),
    ).toBeInTheDocument();
    expect(within(table).queryByRole('link', { name: 'Jetzt zahlen' })).not.toBeInTheDocument();
    expect(within(table).getByText('Ordner Rechnungen')).toBeInTheDocument();
    expect(
      within(table).getByRole('link', { name: 'Entwurf zu xrechnung.xml bearbeiten' }),
    ).toHaveAttribute('href', expect.stringMatching(/^\/receipts\/0190a000-/u) as string);
    const original = within(table).getByRole('link', { name: 'Original xrechnung.xml öffnen' });
    expect(original).toHaveAttribute('rel', 'noopener noreferrer');
    expect(original.getAttribute('href')).toMatch(/^\/api\/v1\/inbox\/items\/[^/]+\/file$/u);
  });

  it('shows skipped attachments with their reason in their own tab', async () => {
    const user = userEvent.setup();
    await renderInbox(
      backend({
        items: [
          item({
            state: 'skipped',
            fileName: 'rechnung.pdf',
            skipReason: 'content_not_allowed',
            fileId: null,
            receiptId: null,
          }),
        ],
        counts: { open: 0, skipped: 1, done: 0 },
      }),
    );
    expect(await screen.findByText('Nichts zu prüfen')).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: /Nicht übernommen/ }));
    const table = await screen.findByRole('table', { name: 'Eingänge aus dem Postfach' });
    expect(within(table).getByText('Inhalt passt nicht zum Dateityp')).toBeInTheDocument();
    expect(within(table).queryByRole('link')).not.toBeInTheDocument();
  });

  it('discards an entry only after asking', async () => {
    const user = userEvent.setup();
    const entry = item({ fileName: 'beleg.pdf' });
    const { network } = await renderInbox(backend({ items: [entry] }));
    await user.click(await screen.findByRole('button', { name: 'beleg.pdf verwerfen' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText(/die E-Mail im Postfach bleibt unberührt/u)).toBeVisible();
    expect(callsTo(network, 'POST', /dismiss$/u)).toEqual([]);
    await user.click(within(dialog).getByRole('button', { name: /^Verwerfen/u }));
    await waitFor(() => {
      expect(
        callsTo(network, 'POST', new RegExp(`/inbox/items/${entry.id}/dismiss$`, 'u')),
      ).toHaveLength(1);
    });
    expect(await screen.findByText('Eingang verworfen')).toBeInTheDocument();
  });

  it('says so when the entry was done in the meantime', async () => {
    const user = userEvent.setup();
    await renderInbox(
      backend({
        items: [item({ fileName: 'beleg.pdf' })],
        dismiss: () =>
          json(
            {
              error: {
                code: 'INBOX_ITEM_STATE_CONFLICT',
                message: 'The item cannot be discarded in its state',
                requestId: 'req-1',
                details: { state: 'finalized' },
              },
            },
            409,
          ),
      }),
    );
    await user.click(await screen.findByRole('button', { name: 'beleg.pdf verwerfen' }));
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: /^Verwerfen/u }));
    expect(await screen.findByText('Der Eingang ist schon erledigt.')).toBeInTheDocument();
  });

  it('offers no discarding to a reader', async () => {
    await renderInbox(backend({ role: 'readonly', items: [item({ fileName: 'beleg.pdf' })] }));
    await screen.findByRole('table', { name: 'Eingänge aus dem Postfach' });
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'beleg.pdf verwerfen' })).not.toBeInTheDocument();
    });
    expect(screen.queryByRole('link', { name: 'Postfach einstellen' })).not.toBeInTheDocument();
  });

  it('shows a load error with "Erneut versuchen"', async () => {
    await renderInbox(backend({ fail: true }));
    expect(await screen.findByRole('button', { name: 'Erneut versuchen' })).toBeInTheDocument();
  });

  it('warns about other bank details until somebody confirms having checked them', async () => {
    const network = backend({
      items: [
        item({
          fileName: 'xrechnung.xml',
          eInvoice: { syntax: 'cii', embedded: false },
          bankCheck: { payeeIban: 'DE12500105170000000042', confirmedAt: null },
        }),
      ],
    });
    await renderInbox(network);
    const table = await screen.findByRole('table', { name: 'Eingänge aus dem Postfach' });
    expect(
      within(table).getByText(
        'Diese Rechnung nennt eine andere Bankverbindung als bisher. Prüfe sie über einen zweiten Weg, bevor du zahlst.',
      ),
    ).toBeInTheDocument();
    expect(within(table).getByText('Genannte IBAN: DE12500105170000000042')).toBeInTheDocument();
    expect(
      screen.getByText('1 Rechnung nennt eine andere Bankverbindung als bisher'),
    ).toBeInTheDocument();

    await userEvent.click(
      within(table).getByRole('button', {
        name: 'Bankverbindung zu xrechnung.xml als geprüft bestätigen',
      }),
    );
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText(/DE12500105170000000042/u)).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Bankverbindung geprüft' }));
    await waitFor(() => {
      expect(callsTo(network, 'POST', /\/confirm-bank-details$/u)).toHaveLength(1);
    });
    expect(await screen.findByText('Bankverbindung als geprüft vermerkt')).toBeInTheDocument();
  });

  it('says whether the sender is a contact and why the AI did not read on its own', async () => {
    await renderInbox(
      backend({
        items: [
          item({
            fileName: 'fremd.pdf',
            aiReading: 'unknown_sender',
            message: {
              id: '0190a000-0000-7000-8000-000000006003',
              fromAddress: 'rechnung@fremd.billjack.example',
              knownSender: false,
              subject: null,
              sentAt: null,
              receivedAt: '2027-03-05T09:30:00.000Z',
              folder: 'INBOX',
            },
          }),
          item({ fileName: 'bekannt.pdf', aiReading: 'share_used' }),
        ],
      }),
    );
    const table = await screen.findByRole('table', { name: 'Eingänge aus dem Postfach' });
    expect(within(table).getByText('Absender ist kein Kontakt')).toBeInTheDocument();
    expect(within(table).getByText('Absender ist ein Kontakt')).toBeInTheDocument();
    expect(within(table).getByText(/Absender ist kein Kontakt\. Im Entwurf/u)).toBeInTheDocument();
    expect(
      within(table).getByText(/Der Anteil für den Eingang ist aufgebraucht/u),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'Der Anteil des KI-Limits für den Eingang ist für diesen Monat aufgebraucht',
      ),
    ).toBeInTheDocument();
    // No warning about bank details and nothing to confirm.
    expect(screen.queryByRole('button', { name: /Bankverbindung/u })).not.toBeInTheDocument();
  });
});
