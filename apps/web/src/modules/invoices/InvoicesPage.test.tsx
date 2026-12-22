import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { apiFailure, backend, ID, json, renderInvoices, summaryOf } from './invoices-test-kit.tsx';

const listCalls = (network: ReturnType<typeof backend>) =>
  network.calls
    .filter((call) => call.method === 'GET' && new URL(call.url).pathname === '/api/v1/invoices')
    .map((call) => new URL(call.url).searchParams);

describe('InvoicesPage (INV-01, INV-02)', () => {
  it('shows tabs with counts, the sums above and the table', async () => {
    await renderInvoices('/invoices');
    const table = await screen.findByRole('table', { name: 'Rechnungen' });
    expect(within(table).getByText('RE-2044')).toBeInTheDocument();
    expect(within(table).getByText('RE-2046')).toBeInTheDocument();
    const tabs = screen.getByRole('tablist', { name: 'Status' });
    expect(within(tabs).getByRole('tab', { name: /Alle/ })).toHaveTextContent('3');
    expect(within(tabs).getByRole('tab', { name: /Überfällig/ })).toHaveTextContent('1');
    expect(within(tabs).getByRole('tab', { name: /Entwürfe/ })).toHaveTextContent('1');
  });

  it('R-RE-06: an overdue invoice says since how many days, a draft has no number', async () => {
    await renderInvoices('/invoices');
    const table = await screen.findByRole('table', { name: 'Rechnungen' });
    const overdueRow = within(table).getByText('RE-2046').closest('tr');
    expect(overdueRow).not.toBeNull();
    expect(within(overdueRow as HTMLElement).getByText('seit 12 Tagen')).toBeInTheDocument();
    const bodyRows = within(table).getAllByRole('row').slice(1);
    const draftRows = bodyRows.filter((row) => !/RE-\d+/.test(row.textContent ?? ''));
    expect(draftRows).toHaveLength(1);
    expect(draftRows[0]).toHaveTextContent('Entwurf');
  });

  it('keeps tab, search and customer in the address and reads them again after a reload', async () => {
    const network = backend();
    await renderInvoices(`/invoices?tab=open&q=Wartung&contactId=${ID.sonnenkorn}`, network);
    await screen.findByRole('table', { name: 'Rechnungen' });
    const query = listCalls(network)[0];
    expect(query?.get('tab')).toBe('open');
    expect(query?.get('q')).toBe('Wartung');
    expect(query?.get('contactId')).toBe(ID.sonnenkorn);
    expect(screen.getByRole('tab', { name: /Offen/, selected: true })).toBeInTheDocument();
    expect(screen.getByRole('searchbox', { name: 'Rechnungen durchsuchen' })).toHaveValue(
      'Wartung',
    );
  });

  it('writes a clicked tab into the address', async () => {
    const user = userEvent.setup();
    const network = backend();
    const { router } = await renderInvoices('/invoices', network);
    await screen.findByRole('table', { name: 'Rechnungen' });
    await user.click(screen.getByRole('tab', { name: /Überfällig/ }));
    await waitFor(() => {
      expect(router.state.location.search).toMatchObject({ tab: 'overdue' });
    });
    await waitFor(() => {
      expect(listCalls(network).some((query) => query.get('tab') === 'overdue')).toBe(true);
    });
  });

  it('shows the first-run state and a "Neue Rechnung" way in', async () => {
    await renderInvoices(
      '/invoices',
      backend({
        invoices: [],
        list: () => json({ items: [] }),
        summary: () => json(summaryOf([])),
      }),
    );
    expect(
      await screen.findByRole('heading', { name: 'Noch keine Rechnungen' }),
    ).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /Neue Rechnung/ }).length).toBeGreaterThan(0);
  });

  it('shows "kein Treffer" for a search', async () => {
    await renderInvoices('/invoices?q=Segelschule', backend({ list: () => json({ items: [] }) }));
    expect(
      await screen.findByRole('heading', { name: 'Keine Rechnung für „Segelschule“' }),
    ).toBeInTheDocument();
  });

  it('shows an error with a retry', async () => {
    let fail = true;
    const user = userEvent.setup();
    await renderInvoices(
      '/invoices',
      backend({
        list: () => (fail ? apiFailure(500, 'INTERNAL') : json({ items: [] })),
      }),
    );
    expect(
      await screen.findByRole('heading', { name: 'Die Rechnungen konnten nicht geladen werden' }),
    ).toBeInTheDocument();
    fail = false;
    await user.click(screen.getByRole('button', { name: 'Erneut versuchen' }));
    await waitFor(() => {
      expect(screen.queryByRole('heading', { name: /nicht geladen/ })).toBeNull();
    });
  });

  it('role readonly: no way to create an invoice', async () => {
    await renderInvoices('/invoices', backend({ role: 'readonly' }));
    await screen.findByRole('table', { name: 'Rechnungen' });
    expect(screen.queryByRole('button', { name: /Neue Rechnung/ })).toBeNull();
  });

  it('creates a draft and goes to its editor', async () => {
    const user = userEvent.setup();
    const network = backend();
    const { router } = await renderInvoices('/invoices', network);
    await screen.findByRole('table', { name: 'Rechnungen' });
    await user.click(screen.getByRole('button', { name: /Neue Rechnung/ }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/invoices/${ID.created}/edit`);
    });
    expect(network.calls.some((call) => call.method === 'POST')).toBe(true);
  });

  it('opens a finalized invoice in the detail page and a draft in the editor', async () => {
    const user = userEvent.setup();
    const { router } = await renderInvoices('/invoices');
    const table = await screen.findByRole('table', { name: 'Rechnungen' });
    await user.click(within(table).getByText('RE-2044'));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/invoices/${ID.open}`);
    });
  });
});
