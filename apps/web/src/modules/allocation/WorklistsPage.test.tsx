import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { WorklistsPage } from './WorklistsPage.tsx';
import {
  apiFailure,
  ID,
  json,
  renderAllocation,
  txUnknown,
  type Routes,
} from './allocation-test-kit.tsx';

const receipt = {
  id: ID.receipt1,
  status: 'open',
  isOverdue: false,
  direction: 'expense',
  number: 'ER-2027-004',
  contactId: null,
  counterpartyName: 'Büro Nordlicht',
  receiptDate: '2027-02-10',
  dueDate: '2027-03-10',
  grossCents: 4_760,
  openCents: 4_760,
  categoryName: null,
  itemCount: 1,
  hasFile: true,
  finalizedAt: '2027-02-11T08:00:00.000Z',
  createdAt: '2027-02-10T08:00:00.000Z',
};

const base = (extra: Routes = {}): Routes => ({
  'GET allocation/worklists/transactions': json({ items: [txUnknown] }),
  'GET allocation/worklists/receipts': json({ items: [receipt] }),
  ...extra,
});
const open = (routes: Routes = base(), path = '/allocation/lists') =>
  renderAllocation(WorklistsPage, { path, routes });

describe('WorklistsPage', () => {
  it('lists the payments without a receipt with a link into the workbench', async () => {
    open();
    expect(await screen.findByText('Unbekannt GmbH')).toBeInTheDocument();
    const link = screen.getByRole('link', { name: 'Unbekannt GmbH zuordnen' });
    expect(link).toHaveAttribute('href', `/allocation?tx=${ID.txUnknown}`);
  });

  it('switches to the receipts without a payment', async () => {
    open();
    await userEvent.click(await screen.findByRole('tab', { name: /Belege ohne Zahlung/ }));
    expect(await screen.findByText('ER-2027-004')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Beleg öffnen: ER-2027-004/ })).toBeInTheDocument();
  });

  it('shows the receipts list directly from the address', async () => {
    open(base(), '/allocation/lists?list=receipts');
    expect(await screen.findByText('ER-2027-004')).toBeInTheDocument();
  });

  it('shows the empty states', async () => {
    open(base({ 'GET allocation/worklists/transactions': json({ items: [] }) }));
    expect(await screen.findByText('Alle Zahlungen haben ein Gegenstück')).toBeInTheDocument();
  });

  it('shows an error with a retry', async () => {
    open(base({ 'GET allocation/worklists/transactions': apiFailure(500, 'INTERNAL_ERROR') }));
    expect(await screen.findByText('Die Liste konnte nicht geladen werden')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Erneut versuchen' })).toBeInTheDocument();
  });

  it('shows a loading state', async () => {
    open(
      base({
        'GET allocation/worklists/transactions': () => new Promise<Response>(() => undefined),
      }),
    );
    const table = await screen.findByRole('status');
    expect(within(table).getByText(/werden geladen/)).toBeInTheDocument();
  });

  it('asks for the period of the address', async () => {
    const { calls } = open(base(), '/allocation/lists?from=2027-01-01&to=2027-03-31');
    await screen.findByText('Unbekannt GmbH');
    const worklist = calls.find((call) => call.url.includes('worklists/transactions'));
    expect(new URL(worklist?.url ?? 'http://x').searchParams.get('from')).toBe('2027-01-01');
    expect(new URL(worklist?.url ?? 'http://x').searchParams.get('to')).toBe('2027-03-31');
  });
});
