// Dunning in the browser: the worklist suggests, the person creates the letter
// with the amounts she enters (R-MAHN-01) and then sees the mail before sending; nothing is sent
// by itself. The levels are settings.
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import {
  backend,
  callsTo,
  candidate,
  ID,
  json,
  notice,
  renderDunning,
} from './dunning-test-kit.tsx';

describe('DunningPage', () => {
  it('lists overdue invoices with the suggested level and no automatic sending', async () => {
    const { network } = await renderDunning(
      '/dunning',
      backend({
        candidates: [
          candidate(),
          candidate({
            invoiceId: '01939c4e-0000-7000-8000-000000000b02',
            number: 'RE-1000',
            daysOverdue: 45,
            lastLevel: 1,
            lastNoticeDate: '2027-02-01',
            suggestedLevel: 3,
          }),
        ],
      }),
    );
    const table = await screen.findByRole('table', { name: 'Überfällige Rechnungen' });
    expect(within(table).getByText('RE-1001')).toBeInTheDocument();
    expect(within(table).getByText('9 Tage')).toBeInTheDocument();
    expect(await within(table).findByText('2. Mahnung')).toBeInTheDocument();
    expect(within(table).getAllByText('Zahlungserinnerung').length).toBeGreaterThan(0);
    expect(callsTo(network, 'POST', /dunning|delivery/)).toEqual([]);
  });

  it('R-MAHN-01: while the deadline of the last letter runs, the page says so instead of a level', async () => {
    await renderDunning(
      '/dunning',
      backend({
        candidates: [
          candidate({
            daysOverdue: 30,
            lastLevel: 1,
            lastNoticeDate: '2027-03-01',
            deadlineRunsUntil: '2027-03-12',
            suggestedLevel: null,
          }),
        ],
      }),
    );
    const table = await screen.findByRole('table', { name: 'Überfällige Rechnungen' });
    expect(within(table).getByText('Frist läuft bis 12.03.2027')).toBeInTheDocument();
  });

  it('creates the letter with the entered fee, then opens the send dialog', async () => {
    const user = userEvent.setup();
    const { network } = await renderDunning('/dunning');
    await screen.findByRole('table', { name: 'Überfällige Rechnungen' });
    await user.click(screen.getByRole('button', { name: 'Schreiben erstellen: RE-1001' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/BillJack rechnet nichts aus/)).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText('Gebühr'), '5');
    await user.tab();
    await user.click(within(dialog).getByRole('button', { name: /Erstellen/ }));
    await waitFor(() => {
      expect(callsTo(network, 'POST', /^\/api\/v1\/dunning\/notices$/)).toHaveLength(1);
    });
    const [call] = callsTo(network, 'POST', /^\/api\/v1\/dunning\/notices$/);
    expect(call?.body).toMatchObject({
      invoiceId: ID.invoice,
      level: 1,
      feeCents: 500,
      interestCents: 0,
    });
    // The send dialog shows the mail; nothing has been sent yet.
    expect(
      await screen.findByDisplayValue('Zahlungserinnerung zur Rechnung RE-1001'),
    ).toBeVisible();
    expect(callsTo(network, 'POST', /^\/api\/v1\/delivery/)).toEqual([]);
  });

  it('R-MAHN-01: for a business the flat fee of 40 € is offered and filled in on a click only', async () => {
    const user = userEvent.setup();
    const { network } = await renderDunning('/dunning');
    await screen.findByRole('table', { name: 'Überfällige Rechnungen' });
    await user.click(screen.getByRole('button', { name: 'Schreiben erstellen: RE-1001' }));
    const dialog = await screen.findByRole('dialog');
    const offer = await within(dialog).findByRole('button', {
      name: 'Pauschale 40,00\u00a0€ einsetzen',
    });
    expect(within(dialog).getByText(/§ 288 Abs. 5 BGB/)).toBeInTheDocument();
    expect(within(dialog).getByText(/Zu zahlen: 400,00/)).toBeInTheDocument();
    await user.click(offer);
    expect(within(dialog).getByText(/Zu zahlen: 440,00/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: /Erstellen/ }));
    await waitFor(() => {
      expect(callsTo(network, 'POST', /^\/api\/v1\/dunning\/notices$/)).toHaveLength(1);
    });
    expect(callsTo(network, 'POST', /^\/api\/v1\/dunning\/notices$/)[0]?.body).toMatchObject({
      feeCents: 4000,
    });
  });

  it('R-MAHN-01: for a customer who is no business no flat fee, a note says why', async () => {
    const user = userEvent.setup();
    await renderDunning('/dunning', backend({ customerIsBusiness: false }));
    await screen.findByRole('table', { name: 'Überfällige Rechnungen' });
    await user.click(screen.getByRole('button', { name: 'Schreiben erstellen: RE-1001' }));
    const dialog = await screen.findByRole('dialog');
    expect(
      await within(dialog).findByText(
        /Privatkunde: Die Verzugspauschale .* gilt nur gegenüber Unternehmen/,
      ),
    ).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: /Pauschale/ })).toBeNull();
  });

  it('shows the reason when the server refuses unknown placeholders', async () => {
    const user = userEvent.setup();
    await renderDunning(
      '/dunning',
      backend({
        create: () =>
          json(
            {
              error: {
                code: 'DUNNING_PLACEHOLDER_UNKNOWN',
                message: 'x',
                requestId: 'r',
                details: { unknown: ['offer.number'] },
              },
            },
            422,
          ),
      }),
    );
    await screen.findByRole('table', { name: 'Überfällige Rechnungen' });
    await user.click(screen.getByRole('button', { name: 'Schreiben erstellen: RE-1001' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: /Erstellen/ }));
    expect(await within(dialog).findByText('Unbekannte Platzhalter: offer.number')).toBeVisible();
  });

  it('read-only: no create button', async () => {
    await renderDunning('/dunning', backend({ role: 'readonly' }));
    await screen.findByRole('table', { name: 'Überfällige Rechnungen' });
    expect(screen.queryByRole('button', { name: /Schreiben erstellen/ })).not.toBeInTheDocument();
  });
});

describe('InvoiceDunningCard', () => {
  it('lists the letters with sent state and offers sending an unsent one', async () => {
    const user = userEvent.setup();
    await renderDunning(
      '/invoice-card',
      backend({
        notices: [
          notice(),
          notice({
            id: '01939c4e-0000-7000-8000-000000000d00',
            level: 1,
            noticeDate: '2027-02-20',
            sentAt: '2027-02-20T10:00:00.000Z',
          }),
        ],
      }),
    );
    const list = await screen.findByRole('list', { name: 'Schreiben zur Rechnung' });
    expect(within(list).getByText('gesendet am 20.02.2027')).toBeInTheDocument();
    expect(within(list).getByText('noch nicht gesendet')).toBeInTheDocument();
    await user.click(within(list).getByRole('button', { name: 'Senden: Zahlungserinnerung' }));
    expect(await screen.findByRole('dialog')).toBeVisible();
  });
});

describe('DunningSettingsPage', () => {
  it('shows the suggestions, keeps the days rising and saves all levels', async () => {
    const user = userEvent.setup();
    const { network } = await renderDunning('/settings/dunning');
    expect(await screen.findByText(/Vorschläge von BillJack/)).toBeInTheDocument();
    const days = screen.getAllByLabelText(/Tage nach Fälligkeit/);
    expect(days.map((input) => (input as HTMLInputElement).value)).toEqual(['7', '14', '28']);
    await user.clear(days[1] as HTMLElement);
    await user.type(days[1] as HTMLElement, '5');
    expect(screen.getByText('Die Tage müssen von Stufe zu Stufe steigen.')).toBeInTheDocument();
    await user.clear(days[1] as HTMLElement);
    await user.type(days[1] as HTMLElement, '21');
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() => {
      expect(callsTo(network, 'PUT', /^\/api\/v1\/dunning\/settings$/)).toHaveLength(1);
    });
    const [call] = callsTo(network, 'PUT', /^\/api\/v1\/dunning\/settings$/);
    const body = call?.body as { levels: { daysAfterDue: number }[] };
    expect(body.levels.map((level) => level.daysAfterDue)).toEqual([7, 21, 28]);
  });

  it('read-only for members without manage', async () => {
    await renderDunning('/settings/dunning', backend({ role: 'member' }));
    expect(await screen.findByText(/Nur Inhaberinnen und Admins/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Speichern' })).not.toBeInTheDocument();
  });
});
