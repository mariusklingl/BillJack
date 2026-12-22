import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { AllocationPage } from './AllocationPage.tsx';
import {
  allocation,
  apiFailure,
  callsTo,
  candidate,
  company,
  ID,
  invoice1,
  json,
  likelyFee,
  renderAllocation,
  summary,
  sureInvoice,
  txInvoice,
  workbenchRoutes,
  type Routes,
} from './allocation-test-kit.tsx';

const open = (
  routes: Routes = workbenchRoutes(),
  options: { path?: string; role?: 'owner' | 'readonly' } = {},
) =>
  renderAllocation(AllocationPage, {
    path: options.path ?? '/allocation',
    role: options.role ?? 'owner',
    routes,
  });

const result = (extra: object = {}) =>
  json({
    allocations: [allocation()],
    transaction: { id: ID.txInvoice, openCents: 0, state: 'allocated' },
    ...extra,
  });

describe('AllocationPage – states', () => {
  it('shows a loading state while the bank lines load', async () => {
    open(
      workbenchRoutes({ 'GET bank/transactions': () => new Promise<Response>(() => undefined) }),
    );
    expect(await screen.findByText('Bewegungen werden geladen')).toBeInTheDocument();
  });

  it('shows the error with a retry when the queue cannot be loaded', async () => {
    let failing = true;
    open(
      workbenchRoutes({
        'GET bank/transactions': () =>
          failing ? apiFailure(500, 'INTERNAL_ERROR') : json({ items: [] }),
        'GET bank/transactions/summary': json(summary(0, 0)),
      }),
    );
    expect(
      await screen.findByText('Die Bewegungen konnten nicht geladen werden'),
    ).toBeInTheDocument();
    failing = false;
    await userEvent.click(screen.getByRole('button', { name: 'Erneut versuchen' }));
    expect(await screen.findByText('Noch keine Bewegungen')).toBeInTheDocument();
  });

  it('says that everything is done when no line is open any more', async () => {
    open(
      workbenchRoutes({
        'GET bank/transactions': json({ items: [] }),
        'GET bank/transactions/summary': (call) =>
          json(
            new URL(call.url).searchParams.get('tab') === 'open' ? summary(0, 0) : summary(3, 0),
          ),
      }),
    );
    expect(await screen.findByText('Alle Bewegungen erledigt')).toBeInTheDocument();
    expect(await screen.findByText('Alles zugeordnet.')).toBeInTheDocument();
  });

  it('offers to reset the filters when a search finds nothing', async () => {
    open(workbenchRoutes({ 'GET bank/transactions': json({ items: [] }) }), {
      path: '/allocation?q=nichts',
    });
    expect(await screen.findByText('Keine Bewegungen gefunden')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Filter zurücksetzen' })).toBeInTheDocument();
  });
});

describe('AllocationPage – the queue and the panel', () => {
  it('groups the lines by how sure the suggestion is and computes the suggestions once', async () => {
    const { calls } = open();
    expect(await screen.findByText('Sichere Treffer')).toBeInTheDocument();
    expect(screen.getByText('Wahrscheinliche')).toBeInTheDocument();
    expect(screen.getByText('Ohne Vorschlag')).toBeInTheDocument();
    const table = screen.getByRole('table', { name: 'Bewegungen zum Zuordnen' });
    expect(await within(table).findByText('RE-2027-001')).toBeInTheDocument();
    expect(within(table).getByText('Direkt: Bankgebühren')).toBeInTheDocument();
    expect(callsTo(calls, 'POST', '/allocation/suggestions/refresh')).toHaveLength(1);
  });

  it('shows the best suggestion with its reasons and the consequence', async () => {
    open();
    expect((await screen.findAllByText('Rechnung RE-2027-001')).length).toBeGreaterThan(0);
    expect(
      await screen.findByText('Nummer im Verwendungszweck, gleicher Betrag.'),
    ).toBeInTheDocument();
    expect(screen.getByText(/Danach gilt RE-2027-001 als bezahlt am/)).toBeInTheDocument();
  });

  it('allocates the suggestion with the main action and sends its ID', async () => {
    const { calls } = open(workbenchRoutes({ 'POST allocation/allocations': () => result() }));
    await userEvent.click(await screen.findByRole('button', { name: 'Zuordnen' }));
    await waitFor(() => {
      expect(callsTo(calls, 'POST', '/allocation/allocations')).toHaveLength(1);
    });
    expect(callsTo(calls, 'POST', '/allocation/allocations')[0]?.body).toEqual({
      transactionId: ID.txInvoice,
      targets: [{ type: 'invoice', id: ID.invoice1, amountCents: 11_900 }],
      suggestionId: ID.sugInvoice,
      applyTenDayRule: true,
      note: null,
    });
    // The toast and the status tab both say "Zugeordnet".
    await waitFor(() => {
      expect(screen.getAllByText('Zugeordnet').length).toBeGreaterThan(1);
    });
  });

  it('says so when a line has no suggestion', async () => {
    open(workbenchRoutes(), { path: `/allocation?tx=${ID.txUnknown}` });
    expect((await screen.findAllByText('Kein Vorschlag')).length).toBeGreaterThan(0);
    expect(
      screen.getByRole('searchbox', { name: 'Rechnungen und Belege suchen' }),
    ).toBeInTheDocument();
  });

  it('shows several suggestions: the best as a card, the others below', async () => {
    const second = {
      ...sureInvoice,
      id: '01939c4e-0000-7000-8000-000000000d09',
      tier: 'likely' as const,
      confidence: 50,
      bulkConfirmable: false,
      proposal: {
        kind: 'match' as const,
        targets: [{ type: 'invoice' as const, id: ID.invoice2, amountCents: 5_000 }],
      },
    };
    open(
      workbenchRoutes({
        [`GET allocation/transactions/${ID.txInvoice}/suggestions`]: json({
          items: [second, sureInvoice],
        }),
        'GET allocation/candidates': json({
          items: [
            invoice1,
            candidate({
              id: ID.invoice2,
              number: 'RE-2027-002',
              openCents: 5_000,
              grossCents: 5_000,
            }),
          ],
        }),
      }),
    );
    expect((await screen.findAllByText('Rechnung RE-2027-001')).length).toBeGreaterThan(0);
    expect((await screen.findAllByText('Rechnung RE-2027-002')).length).toBeGreaterThan(0);
  });

  it('shows the error of the server when the suggestion is refused (R-ZUO-02)', async () => {
    open(
      workbenchRoutes({
        'POST allocation/allocations': apiFailure(409, 'ALLOCATION_EXCEEDS_TRANSACTION', {
          openCents: 11_900,
        }),
      }),
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Zuordnen' }));
    expect(
      await screen.findByText('Das ist mehr, als die Bewegung noch hält.'),
    ).toBeInTheDocument();
    expect(screen.getByText('Offen sind 119,00 €.')).toBeInTheDocument();
  });

  it('shows the year when the server says it is locked (R-ZUO-08)', async () => {
    open(
      workbenchRoutes({
        'POST allocation/allocations': apiFailure(409, 'ALLOCATION_PERIOD_LOCKED', {
          taxYear: 2027,
        }),
      }),
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Zuordnen' }));
    expect(await screen.findByText('Das Jahr 2027 ist abgeschlossen')).toBeInTheDocument();
  });
});

describe('AllocationPage – partial amounts and several documents', () => {
  it('refuses a partial amount above what the line holds without sending anything', async () => {
    const { calls } = open();
    const user = userEvent.setup();
    const search = await screen.findByRole('searchbox', { name: 'Rechnungen und Belege suchen' });
    expect(search).toBeInTheDocument();
    await user.click(await screen.findByRole('checkbox', { name: 'RE-2027-001 auswählen' }));
    await user.click(screen.getByRole('checkbox', { name: 'RE-2027-002 auswählen' }));
    await user.click(screen.getByRole('button', { name: 'Auswahl zuordnen' }));
    const dialog = await screen.findByRole('dialog');
    const second = within(dialog).getByLabelText('Betrag für RE-2027-002');
    await user.clear(second);
    await user.type(second, '50,00');
    await user.click(within(dialog).getByRole('button', { name: /Zuordnen/ }));
    expect(
      await within(dialog).findByText(/mehr als die Bewegung hält \(119,00 € offen\)/),
    ).toBeInTheDocument();
    expect(callsTo(calls, 'POST', '/allocation/allocations')).toHaveLength(0);
  });

  it('splits the line over two documents and sends both amounts', async () => {
    const { calls } = open(
      workbenchRoutes({
        'GET bank/transactions': json({
          items: [{ ...txInvoice, amountCents: 16_900, openCents: 16_900 }],
        }),
        'POST allocation/allocations': () => result(),
      }),
    );
    const user = userEvent.setup();
    await user.click(await screen.findByRole('checkbox', { name: 'RE-2027-001 auswählen' }));
    await user.click(screen.getByRole('checkbox', { name: 'RE-2027-002 auswählen' }));
    await user.click(screen.getByRole('button', { name: 'Auswahl zuordnen' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: /Zuordnen/ }));
    await waitFor(() => {
      expect(callsTo(calls, 'POST', '/allocation/allocations')).toHaveLength(1);
    });
    expect(callsTo(calls, 'POST', '/allocation/allocations')[0]?.body).toMatchObject({
      transactionId: ID.txInvoice,
      targets: [
        { type: 'invoice', id: ID.invoice1, amountCents: 11_900 },
        { type: 'invoice', id: ID.invoice2, amountCents: 5_000 },
      ],
    });
  });
});

describe('AllocationPage – a receipt in foreign currency (R-BEL-05)', () => {
  it('R-BEL-05: "vollständig bezahlt" books the EUR amount of the payment above the estimate', async () => {
    const usdReceipt = candidate({
      type: 'receipt',
      id: ID.receipt1,
      number: 'INV-2027-031',
      counterpartyName: 'Cloud Beispiel Inc.',
      grossCents: 9_200,
      openCents: 9_200,
      original: { amountCents: 10_000, currency: 'USD' },
    });
    const { calls } = open(
      workbenchRoutes({
        'GET bank/transactions': json({
          items: [{ ...txInvoice, amountCents: -9_347, openCents: 9_347 }],
        }),
        'GET allocation/candidates': json({ items: [usdReceipt] }),
        'POST allocation/allocations': () => result(),
      }),
    );
    const user = userEvent.setup();
    await user.click(await screen.findByRole('checkbox', { name: 'INV-2027-031 auswählen' }));
    await user.click(screen.getByRole('button', { name: 'Auswahl zuordnen' }));
    const dialog = await screen.findByRole('dialog');
    const amount = within(dialog).getByLabelText('Betrag für INV-2027-031');
    await user.clear(amount);
    await user.type(amount, '93,47');
    // Without the confirmation the estimate caps the amount.
    await user.click(within(dialog).getByRole('button', { name: /Zuordnen/ }));
    expect(callsTo(calls, 'POST', '/allocation/allocations')).toHaveLength(0);
    await user.click(
      within(dialog).getByRole('checkbox', { name: /Beleg ist damit vollständig bezahlt/ }),
    );
    await user.click(within(dialog).getByRole('button', { name: /Zuordnen/ }));
    await waitFor(() => {
      expect(callsTo(calls, 'POST', '/allocation/allocations')).toHaveLength(1);
    });
    expect(callsTo(calls, 'POST', '/allocation/allocations')[0]?.body).toMatchObject({
      targets: [{ type: 'receipt', id: ID.receipt1, amountCents: 9_347, paidInFull: true }],
    });
  });
});

describe('AllocationPage – writing off a difference (R-ZUO-04)', () => {
  const short = (limit: number) =>
    workbenchRoutes({
      'GET settings/company': json({ ...company, writeoffLimitCents: limit }),
      'GET bank/transactions': json({
        items: [{ ...txInvoice, amountCents: 11_891, openCents: 11_891 }],
      }),
      'POST allocation/allocations': () => result(),
      'POST allocation/allocations/close': () => result({ transaction: null }),
    });

  it('offers to write off 0,09 € with the limit of the settings and sends the reason', async () => {
    const { calls } = open(short(100));
    const user = userEvent.setup();
    await user.click(await screen.findByRole('checkbox', { name: 'RE-2027-001 auswählen' }));
    await user.click(screen.getByRole('button', { name: 'Auswahl zuordnen' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('checkbox', { name: /Restbetrag 0,09.€ ausbuchen/ }));
    const reason = within(dialog).getByLabelText('Grund für die Ausbuchung');
    await user.clear(reason);
    await user.type(reason, 'Bankgebühr');
    await user.click(within(dialog).getByRole('button', { name: 'Zuordnen und ausbuchen' }));
    await waitFor(() => {
      expect(callsTo(calls, 'POST', '/allocation/allocations/close')).toHaveLength(1);
    });
    expect(callsTo(calls, 'POST', '/allocation/allocations/close')[0]?.body).toMatchObject({
      target: { type: 'invoice', id: ID.invoice1 },
      kind: 'writeoff',
      reason: 'Bankgebühr',
    });
  });

  it('does not require a reason to be typed twice: an empty reason blocks the write-off', async () => {
    const { calls } = open(short(100));
    const user = userEvent.setup();
    await user.click(await screen.findByRole('checkbox', { name: 'RE-2027-001 auswählen' }));
    await user.click(screen.getByRole('button', { name: 'Auswahl zuordnen' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('checkbox', { name: /ausbuchen/ }));
    await user.clear(within(dialog).getByLabelText('Grund für die Ausbuchung'));
    await user.click(within(dialog).getByRole('button', { name: 'Zuordnen und ausbuchen' }));
    expect(
      await within(dialog).findByText('Nenne einen Grund für die Ausbuchung.'),
    ).toBeInTheDocument();
    expect(callsTo(calls, 'POST', '/allocation/allocations')).toHaveLength(0);
  });

  it('offers nothing when the limit is 0', async () => {
    open(short(0));
    const user = userEvent.setup();
    await user.click(await screen.findByRole('checkbox', { name: 'RE-2027-001 auswählen' }));
    await user.click(screen.getByRole('button', { name: 'Auswahl zuordnen' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByRole('checkbox', { name: /ausbuchen/ })).toBeNull();
  });

  it('offers a rest of 4,99 € with the limit 500, but not above the limit', async () => {
    open(
      workbenchRoutes({
        'GET settings/company': json({ ...company, writeoffLimitCents: 500 }),
        'GET bank/transactions': json({
          items: [{ ...txInvoice, amountCents: 11_401, openCents: 11_401 }],
        }),
      }),
    );
    const user = userEvent.setup();
    await user.click(await screen.findByRole('checkbox', { name: 'RE-2027-001 auswählen' }));
    await user.click(screen.getByRole('button', { name: 'Auswahl zuordnen' }));
    const dialog = await screen.findByRole('dialog');
    // 119,00 − 114,01 = 4,99 €: inside the limit of 5,00 €.
    expect(
      within(dialog).getByRole('checkbox', { name: /Restbetrag 4,99.€ ausbuchen/ }),
    ).toBeInTheDocument();
    const amount = within(dialog).getByLabelText('Betrag für RE-2027-001');
    await user.clear(amount);
    await user.type(amount, '113,99');
    await user.tab();
    // 5,01 € is above the limit.
    expect(within(dialog).queryByRole('checkbox', { name: /ausbuchen/ })).toBeNull();
  });
});

describe('AllocationPage – locked year and read-only role', () => {
  it('switches the actions off and says why when the year is locked (R-ZUO-08)', async () => {
    open(
      workbenchRoutes({
        'GET allocation/period-locks': json({
          items: [{ taxYear: 2027, lockedAt: '2028-01-20T08:00:00.000Z' }],
        }),
      }),
    );
    expect(await screen.findByText('Das Jahr 2027 ist abgeschlossen')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Zuordnen' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Direkt buchen/ })).toBeNull();
  });

  it('shows the line for reading only without the write permission', async () => {
    const { calls } = open(workbenchRoutes(), { role: 'readonly' });
    expect(await screen.findByText('Nur lesen')).toBeInTheDocument();
    expect(screen.getByText('Nur für Mitglieder mit Schreibrecht.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Zuordnen' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Ignorieren' })).toBeNull();
    expect(callsTo(calls, 'POST', '/allocation/suggestions/refresh')).toHaveLength(0);
  });
});

describe('AllocationPage – direct booking and rules', () => {
  it('books a direct suggestion on its category', async () => {
    const { calls } = open(
      workbenchRoutes({
        'POST allocation/allocations/direct': () =>
          result({ transaction: { id: ID.txFee, openCents: 0, state: 'allocated' } }),
      }),
      { path: `/allocation?tx=${ID.txFee}` },
    );
    await userEvent.click(await screen.findByRole('button', { name: /Übernehmen/ }));
    await waitFor(() => {
      expect(callsTo(calls, 'POST', '/allocation/allocations/direct')).toHaveLength(1);
    });
    expect(callsTo(calls, 'POST', '/allocation/allocations/direct')[0]?.body).toEqual({
      transactionId: ID.txFee,
      categoryId: ID.catFee,
      suggestionId: likelyFee.id,
      applyTenDayRule: false,
      note: null,
    });
  });

  it('offers only categories for direct booking that fit the direction of the money', async () => {
    open(workbenchRoutes(), { path: `/allocation?tx=${ID.txUnknown}` });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /Direkt buchen/ }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('combobox'));
    expect(await screen.findByRole('option', { name: /Sonstige Einnahme/ })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /Bankgebühren/ })).toBeNull();
    expect(screen.queryByRole('option', { name: /Software/ })).toBeNull();
    expect(screen.queryByRole('option', { name: /Privatentnahme/ })).toBeNull();
  });

  it('creates a rule from the current line', async () => {
    const { calls } = open(
      workbenchRoutes({
        'POST allocation/rules': () => json({ id: ID.rule1 }),
      }),
      { path: `/allocation?tx=${ID.txFee}` },
    );
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /Regel erstellen/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Regel anlegen' });
    expect(within(dialog).getByLabelText('Name der Regel')).toHaveValue('Musterbank AG');
    // The category is missing yet: the dialog says so and sends nothing.
    await user.click(within(dialog).getByRole('button', { name: 'Regel anlegen' }));
    expect(await within(dialog).findByText('Wähle eine Kategorie.')).toBeInTheDocument();
    expect(callsTo(calls, 'POST', '/allocation/rules')).toHaveLength(0);
  });
});

describe('AllocationPage – bulk confirmation (ALC-07)', () => {
  it('lists the sure matches and confirms them with their IDs', async () => {
    const { calls } = open(
      workbenchRoutes({
        'POST allocation/suggestions/confirm': () =>
          json({ allocations: [allocation({ suggestionId: ID.sugInvoice })], skipped: [] }),
      }),
    );
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /Bestätigen/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Sicheren Treffer bestätigen' });
    expect(within(dialog).getByText('RE-2027-001')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Zuordnung bestätigen' }));
    await waitFor(() => {
      expect(callsTo(calls, 'POST', '/allocation/suggestions/confirm')).toHaveLength(1);
    });
    expect(callsTo(calls, 'POST', '/allocation/suggestions/confirm')[0]?.body).toEqual({
      suggestionIds: [ID.sugInvoice],
    });
  });

  it('names the rows the server skipped', async () => {
    open(
      workbenchRoutes({
        'POST allocation/suggestions/confirm': json({
          allocations: [],
          skipped: [{ suggestionId: ID.sugInvoice, reason: 'document_changed' }],
        }),
      }),
    );
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /Bestätigen/ }));
    const dialog = await screen.findByRole('dialog');
    await user.click(await within(dialog).findByRole('button', { name: 'Zuordnung bestätigen' }));
    expect(await within(dialog).findByText(/Das Dokument hat sich geändert/)).toBeInTheDocument();
  });
});

describe('AllocationPage – keyboard', () => {
  it('works through the queue with the keys: ↓ next line, ↵ confirm, I ignore, / search', async () => {
    const { calls } = open(
      workbenchRoutes({
        'POST allocation/allocations/direct': () =>
          result({ transaction: { id: ID.txFee, openCents: 0, state: 'allocated' } }),
        'POST bank/transactions/:id/ignore': () =>
          json({ ...txInvoice, id: ID.txUnknown, state: 'ignored' }),
      }),
    );
    const user = userEvent.setup();
    // The first line is current: the sure invoice match.
    expect((await screen.findAllByText('Rechnung RE-2027-001')).length).toBeGreaterThan(0);

    // ↓ moves to the line with the direct suggestion; the panel shows it.
    await user.keyboard('{ArrowDown}');
    expect(await screen.findByRole('heading', { name: 'Musterbank AG' })).toBeInTheDocument();

    // ↵ confirms its suggestion.
    await user.keyboard('{Enter}');
    await waitFor(() => {
      expect(callsTo(calls, 'POST', '/allocation/allocations/direct')).toHaveLength(1);
    });
    expect(callsTo(calls, 'POST', '/allocation/allocations/direct')[0]?.body).toMatchObject({
      transactionId: ID.txFee,
      suggestionId: likelyFee.id,
    });

    // The next line has no suggestion; I asks why and then ignores it (R-EUR-05).
    expect(await screen.findByRole('heading', { name: 'Unbekannt GmbH' })).toBeInTheDocument();
    await user.keyboard('i');
    const ask = await screen.findByRole('alertdialog');
    expect(callsTo(calls, 'POST', `/bank/transactions/${ID.txUnknown}/ignore`)).toHaveLength(0);
    await user.click(within(ask).getByRole('radio', { name: 'Doppelte Buchung der Bank' }));
    await user.click(within(ask).getByRole('button', { name: 'Ignorieren' }));
    await waitFor(() => {
      expect(callsTo(calls, 'POST', `/bank/transactions/${ID.txUnknown}/ignore`)).toHaveLength(1);
    });
    expect(callsTo(calls, 'POST', `/bank/transactions/${ID.txUnknown}/ignore`)[0]?.body).toEqual({
      reason: 'bank_duplicate',
      note: null,
    });
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).toBeNull();
    });

    // / jumps into the search for documents.
    await user.keyboard('/');
    expect(screen.getByRole('searchbox', { name: 'Rechnungen und Belege suchen' })).toHaveFocus();
  });

  it('does not trigger shortcuts while typing in a field', async () => {
    const { calls } = open();
    const user = userEvent.setup();
    const field = await screen.findByRole('searchbox', { name: 'Bewegungen durchsuchen' });
    await user.click(field);
    await user.keyboard('idr');
    expect(field).toHaveValue('idr');
    expect(callsTo(calls, 'POST', `/bank/transactions/${ID.txInvoice}/ignore`)).toHaveLength(0);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
