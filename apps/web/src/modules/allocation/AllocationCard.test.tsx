import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { AllocationCard } from './components/AllocationCard.tsx';
import {
  allocation,
  apiFailure,
  callsTo,
  company,
  ID,
  json,
  renderAllocation,
  type Routes,
} from './allocation-test-kit.tsx';

const base = (extra: Routes = {}): Routes => ({
  'GET allocation/allocations': json({ items: [allocation()] }),
  'GET allocation/period-locks': json({ items: [] }),
  'GET settings/company': json(company),
  'GET invoices/:id': json({ id: ID.invoice1 }),
  ...extra,
});

const card = (
  owner: Parameters<typeof AllocationCard>[0]['owner'],
  routes: Routes = base(),
  role: 'owner' | 'readonly' = 'owner',
  extra: Partial<Parameters<typeof AllocationCard>[0]> = {},
) =>
  renderAllocation(() => <AllocationCard owner={owner} {...extra} />, {
    path: '/probe',
    role,
    routes,
  });

describe('AllocationCard', () => {
  it('shows the payment on an invoice with a link back to the bank line', async () => {
    card({ invoiceId: ID.invoice1 });
    const link = await screen.findByRole('link', { name: /Bewegung vom 01.03.2027/ });
    expect(link).toHaveAttribute('href', `/allocation?tx=${ID.txInvoice}`);
    expect(screen.getByText('Zahlung')).toBeInTheDocument();
  });

  it('says so when nothing is allocated', async () => {
    card({ receiptId: ID.receipt1 }, base({ 'GET allocation/allocations': json({ items: [] }) }));
    expect(await screen.findByText('Noch keine Zahlung zugeordnet.')).toBeInTheDocument();
  });

  it('shows an error line when the allocations cannot be loaded', async () => {
    card(
      { invoiceId: ID.invoice1 },
      base({ 'GET allocation/allocations': apiFailure(500, 'INTERNAL_ERROR') }),
    );
    expect(
      await screen.findByText('Die Zuordnungen konnten nicht geladen werden.'),
    ).toBeInTheDocument();
  });

  it('releases an allocation after asking, with a counter-entry', async () => {
    const { calls } = card(
      { invoiceId: ID.invoice1 },
      base({
        'POST allocation/allocations/:id/reverse': json({
          allocations: [
            allocation({ id: ID.rule1, amountCents: -11_900, reversesAllocationId: ID.alloc1 }),
          ],
          transaction: { id: ID.txInvoice, openCents: 11_900, state: 'open' },
        }),
      }),
    );
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Zahlung lösen' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Zuordnung lösen?' });
    expect(callsTo(calls, 'POST', `/allocation/allocations/${ID.alloc1}/reverse`)).toHaveLength(0);
    await user.type(within(dialog).getByLabelText('Grund (optional)'), 'falsche Rechnung');
    await user.click(within(dialog).getByRole('button', { name: 'Lösen' }));
    await waitFor(() => {
      expect(callsTo(calls, 'POST', `/allocation/allocations/${ID.alloc1}/reverse`)).toHaveLength(
        1,
      );
    });
    expect(callsTo(calls, 'POST', `/allocation/allocations/${ID.alloc1}/reverse`)[0]?.body).toEqual(
      {
        reason: 'falsche Rechnung',
      },
    );
  });

  it('shows the year when the server refuses to release (R-ZUO-08)', async () => {
    card(
      { invoiceId: ID.invoice1 },
      base({
        'POST allocation/allocations/:id/reverse': apiFailure(409, 'ALLOCATION_PERIOD_LOCKED', {
          taxYear: 2027,
        }),
      }),
    );
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Zahlung lösen' }));
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Lösen' }));
    expect(await within(dialog).findByText('Das Jahr 2027 ist abgeschlossen.')).toBeInTheDocument();
  });

  it('switches releasing off in a locked year', async () => {
    card(
      { invoiceId: ID.invoice1 },
      base({
        'GET allocation/period-locks': json({
          items: [{ taxYear: 2027, lockedAt: '2028-01-20T08:00:00.000Z' }],
        }),
      }),
    );
    await screen.findByText('Zahlung');
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Zahlung lösen' })).toBeNull();
    });
  });

  it('shows a released allocation as released, without a button', async () => {
    card(
      { invoiceId: ID.invoice1 },
      base({
        'GET allocation/allocations': json({
          items: [allocation({ reversedByAllocationId: ID.rule1 })],
        }),
      }),
    );
    expect(await screen.findByText('Gelöst')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Zahlung lösen' })).toBeNull();
  });

  it('shows no buttons without the write permission', async () => {
    card({ invoiceId: ID.invoice1 }, base(), 'readonly');
    await screen.findByText('Zahlung');
    // The session decides the role; wait until the buttons are gone.
    await waitFor(() => {
      expect(
        within(screen.getByRole('region', { name: 'Zahlungen' })).queryByRole('button'),
      ).toBeNull();
    });
  });

  it('offers to write off a small rest and sends the reason (R-ZUO-04)', async () => {
    const { calls } = card(
      { invoiceId: ID.invoice1 },
      base({
        'POST allocation/allocations/close': json({
          allocations: [allocation({ kind: 'writeoff', transactionId: null })],
          transaction: null,
        }),
      }),
      'owner',
      { openCents: 9, number: 'RE-2027-001' },
    );
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Differenz ausbuchen' }));
    const dialog = await screen.findByRole('dialog', { name: 'Differenz ausbuchen' });
    await user.click(within(dialog).getByRole('button', { name: 'Ausbuchen' }));
    await waitFor(() => {
      expect(callsTo(calls, 'POST', '/allocation/allocations/close')).toHaveLength(1);
    });
    expect(callsTo(calls, 'POST', '/allocation/allocations/close')[0]?.body).toMatchObject({
      target: { type: 'invoice', id: ID.invoice1 },
      kind: 'writeoff',
      reason: 'Kleindifferenz',
    });
  });

  it('does not offer to write off a rest above the limit of the settings', async () => {
    card({ invoiceId: ID.invoice1 }, base(), 'owner', { openCents: 101, number: 'RE-2027-001' });
    await screen.findByText('Zahlung');
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Differenz ausbuchen' })).toBeNull();
    });
  });

  it('shows the error of the server when the write-off is refused', async () => {
    card(
      { invoiceId: ID.invoice1 },
      base({
        'POST allocation/allocations/close': apiFailure(422, 'ALLOCATION_WRITEOFF_LIMIT', {
          limitCents: 100,
          restCents: 3999,
        }),
      }),
      'owner',
      { openCents: 50, number: 'RE-2027-001' },
    );
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Differenz ausbuchen' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Ausbuchen' }));
    expect(
      await within(dialog).findByText(/Ausbuchen geht nur bis 1,00.€ – hier fehlen 39,99.€/),
    ).toBeInTheDocument();
  });

  it('shows the bank line card with a link into the workbench', async () => {
    card({ transactionId: ID.txInvoice });
    expect(await screen.findByRole('link', { name: /Rechnung/ })).toHaveAttribute(
      'href',
      `/invoices/${ID.invoice1}`,
    );
    expect(screen.getByRole('button', { name: 'Zuordnen' })).toBeInTheDocument();
  });
});
